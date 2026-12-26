// What may be evicted when the store is full. Prunable means the network or a recomputation can
// give it back; anything the user made or did stays, however big it is: playback history, last
// season, live-TV watch counts and manual EPG matches, Discover's learned affinity, uploaded
// stream badges and their rules, the legacy parental pin, the build rating, completed library
// repairs, webhook delivery history, addon velocity history, and OMDb's daily request
// budget. Open the module that
// owns a key before adding it here - backup.ts groups by prefix, so its sections mix real records
// with caches and cannot answer this on their own. Keys of a few KB are not worth the risk either
// way; this list is for what actually fills the store.
//
// Caches are split in two tiers. Cheap caches may be dropped at boot (per-key and aggregate size
// caps) because a refetch is short. Expensive mirrors (Simkl, the Nuvio manifest cache and the
// GitHub release list) are only spent under real pressure - the 32 KiB probe or a quota rescue -
// so a merely large boot does not cost the user those pulls.
//
// These are prefixes, and stop before any version stamp on purpose. Pinning a version means the
// live cache silently stops being prunable the day its owner bumps it, which is how seven of
// these were unreachable until now.
import {
  type DurableQuotaRescue,
  type DurableWriteResult,
  isDurableKey,
  isQuotaError,
  owedDurableKeys,
  syncDurableStore,
  writeWithQuotaRescue as runDurableWrite,
} from "@/lib/durable-store";

const CHEAP_PREFIXES = [
  // Only OMDb's rating and negative-result caches are rebuildable. The daily
  // request budget and key-validity state must survive recovery.
  "harbor.omdb.v",
  "harbor.omdb.misses",
  "harbor.iptv.hydration.v",
  "harbor.dead-streams.v",
  // harbor.nuvio.watched_items. and harbor.nuvio.watch_progress. are deliberately absent: their
  // eviction is unsafe until a failed cache write can no longer authorize Continue Watching
  // removal (nuvio-sync.ts) and profile transfer stops rereading the cache (nuvio-profiles.ts);
  // follow-up PR.
  "harbor.discover.events.v",
  "harbor.discover.awards.v",
  "harbor.discover.rows.v",
  "harbor.scroll.v",
  "harbor.webhook.lastTick",
  "harbor.anidbtvdbcache",
  "harbor.armcache",
  "harbor.armkitsucache",
  "harbor.armsrcmalcache",
  "harbor.extkitsucache",
  "harbor.jikancatalog",
  "harbor.imdb.tmdb.v",
  "harbor.tmdb.imdb.v",
  "harbor.tmdb.personName.v",
  "harbor.awards.wikidata.v",
  "harbor.graph.wikidata.",
  "harbor.anime_awards.metas.",
  "harbor.animefillercache.v",
  "harbor.malscorecache",
  "harbor.anime.recs_by_mal.v",
  "harbor.anime.toppicks.cache.",
  "harbor.anime.mal_id_by_franchise.v",
  "harbor.anime.art.v",
  "harbor.anime.hero.hosted.v",
  "harbor.anilist.collection.v",
  "harbor.shows.hero.pool.v",
  "harbor.heroPool.v",
  "harbor.mal.hero.v",
  "harbor.mdblist.cards",
  "harbor.manga.popular.v",
  "harbor.manga.cache.v",
  // Rebuildable manga discovery caches can be evicted, never user favorites or progress.
  "harbor.manga.catalog.v1",
  "harbor.manga.collections.v1",
  "harbor.manga.mangaupdates.v1",
  "harbor.manga.art.",
  "harbor.ebook.metadata.v",
  "harbor.ebook.nyt.v",
  "harbor.ebook.openlibrary.v",
  "harbor.sports.board.v",
  "harbor.tvdbo.",
  "harbor:logo-looks",
];

const EXPENSIVE_PREFIXES = ["harbor.nuvio.manifest_cache.v1.", "harbor.simkl.cache.v2."];
// Legacy unscoped names. Exact matching keeps a future `v20`/`v10` out of the cache list.
const EXPENSIVE_EXACT_KEYS = [
  "harbor.nuvio.manifest_cache.v1",
  "harbor.simkl.cache.v2",
  "harbor.github.releases.v2",
];
const CHEAP_EXACT_KEYS: string[] = [];

// Continue Watching frames go last, and only when a save would otherwise fail. snapshots.ts skips
// index entries whose frame is gone.
const FRAME_PREFIX = "harbor.snap.";
const FRAME_RECORDS = ["harbor.snap.index", "harbor.snap.retention"];

type PrunableTier = "cheap" | "expensive" | "frame";

/** Which recovery tier a key belongs to, or null when it must never be pruned. */
function tierOf(key: string): PrunableTier | null {
  if (isDurableKey(key)) return null;
  if (CHEAP_EXACT_KEYS.includes(key)) return "cheap";
  if (EXPENSIVE_EXACT_KEYS.includes(key)) return "expensive";
  if (CHEAP_PREFIXES.some((p) => key.startsWith(p))) return "cheap";
  if (EXPENSIVE_PREFIXES.some((p) => key.startsWith(p))) return "expensive";
  if (key.startsWith(FRAME_PREFIX) && !FRAME_RECORDS.includes(key)) return "frame";
  return null;
}

/** Whether the network or a recomputation gives it back. A saved frame of a film does not come back. */
export function isRebuildable(key: string): boolean {
  const tier = tierOf(key);
  return tier === "cheap" || tier === "expensive";
}

type PrunableEntry = {
  key: string;
  chars: number;
  tier: PrunableTier;
  /** Only cheap caches obey the per-key and aggregate size caps at boot. */
  sizeCapped: boolean;
};

type StorageInventory = {
  /** Every live key's key+value characters, not just prunable ones. */
  total: number;
  entries: Map<string, PrunableEntry>;
};

// One lazy inventory of live char usage plus the eviction tiers. A boot restore holds it for the
// whole loop; ordinary quota episodes rebuild it so unrelated localStorage writes cannot stale it.
let inventory: StorageInventory | null = null;
let inventoryHeld = false;

function buildInventory(): StorageInventory {
  const entries = new Map<string, PrunableEntry>();
  let total = 0;
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (!key) continue;
    const value = localStorage.getItem(key);
    if (value == null) continue;
    total += key.length + value.length;
    const tier = tierOf(key);
    if (tier) {
      entries.set(key, {
        key,
        chars: key.length + value.length,
        tier,
        sizeCapped: tier === "cheap",
      });
    }
  }
  return { total, entries };
}

function liveInventory(): StorageInventory {
  if (inventoryHeld && inventory) return inventory;
  return buildInventory();
}

function noteStorageWrite(key: string, value: string, previous: string | null): void {
  if (!inventoryHeld || !inventory) return;
  const before = previous == null ? 0 : key.length + previous.length;
  inventory.total += key.length + value.length - before;
  const tier = tierOf(key);
  if (tier) {
    inventory.entries.set(key, {
      key,
      chars: key.length + value.length,
      tier,
      sizeCapped: tier === "cheap",
    });
  } else {
    inventory.entries.delete(key);
  }
}

function noteStorageRemove(key: string, previous: string | null): void {
  if (!inventoryHeld || !inventory) return;
  const entry = inventory.entries.get(key);
  inventory.total -= entry?.chars ?? (previous == null ? 0 : key.length + previous.length);
  inventory.entries.delete(key);
}

/** Fresh scan for boot cleanup; the quota planner uses the held/lazy inventory instead. */
function prunableEntries(): PrunableEntry[] {
  return [...buildInventory().entries.values()]
    .filter((entry) => entry.tier !== "frame")
    .sort((a, b) => b.chars - a.chars);
}

const REDACTED_KEY_MAX = 40;
/** Addon URLs in cache keys can carry tokens, so log only a short stem and never the URL. */
function redactedKey(key: string): string {
  const stem = key.split(".").slice(0, 3).join(".");
  const cut = stem.search(/(?:https?|[?&])/i);
  const safe = cut >= 0 ? stem.slice(0, cut) : stem;
  return safe.length > REDACTED_KEY_MAX ? `${safe.slice(0, REDACTED_KEY_MAX)}…` : safe;
}

// Keys quota recovery dropped this session. A delayed cache writer must not undo the eviction.
const evicted = new Set<string>();

function pruneOne(key: string): number {
  try {
    const cur = localStorage.getItem(key);
    if (cur == null) return 0;
    const freed = cur.length + key.length;
    localStorage.removeItem(key);
    noteStorageRemove(key, cur);
    evicted.add(key);
    console.info(`[storage] pruned "${redactedKey(key)}" to free ${freed} chars`);
    return freed;
  } catch {
    return 0;
  }
}

/** True when quota recovery already evicted this exact key in this session. */
export function wasCacheEvicted(key: string): boolean {
  return evicted.has(key);
}

/** Best-effort cache write that never evicts and never resurrects a key recovery just dropped. */
export function writeCacheBestEffort(key: string, value: string): boolean {
  if (evicted.has(key)) return false;
  const previous = localStorage.getItem(key);
  try {
    localStorage.setItem(key, value);
    noteStorageWrite(key, value, previous);
    return true;
  } catch {
    return false;
  }
}

export type StorageWriteResult = DurableWriteResult;

export function setItemWithRecovery(key: string, value: string): boolean {
  const result = runDurableWrite(key, value, "throw-non-quota", durableQuotaRescue);
  if (result.ok && isDurableKey(key)) syncDurableStore();
  return result.ok;
}

/** localStorage.setItem that lets caches make room first; throws when that is not enough. */
export function setItemOrThrow(key: string, value: string): void {
  if (!setItemWithRecovery(key, value))
    throw new DOMException("The storage is full", "QuotaExceededError");
}

/** Same write path as setItemWithRecovery, with a safe reason instead of an exception. */
export function setItemWithRecoveryDetailed(key: string, value: string): StorageWriteResult {
  const result = runDurableWrite(key, value, "result", durableQuotaRescue);
  if (result.ok && isDurableKey(key)) syncDurableStore();
  return result;
}

export function freeStorageSpace(): { freedBytes: number; pruned: string[] } {
  let freed = 0;
  const pruned: string[] = [];
  for (const { key } of prunableEntries()) {
    const n = pruneOne(key);
    if (n > 0) {
      freed += n;
      pruned.push(key);
    }
  }
  return { freedBytes: freed, pruned };
}

const pendingCritical = new Map<string, string>();

/**
 * Cheapest-tier-first rescue plan computed from the live inventory. Inside the first tier that can
 * cover the deficit, a single best-fit entry wins; otherwise its largest entries are taken and the
 * next tier continues. An empty plan means no combination covers the deficit, so every cache stays.
 */
function planRescue(deficit: number, failingKey: string): string[] {
  if (deficit <= 0) return [];
  const entries = [...liveInventory().entries.values()].filter((entry) => entry.key !== failingKey);
  const plan: string[] = [];
  let remaining = deficit;
  for (const tier of ["cheap", "expensive", "frame"] as const) {
    const pool = entries.filter((entry) => entry.tier === tier).sort((a, b) => b.chars - a.chars);
    if (pool.length === 0) continue;
    const single = pool
      .filter((entry) => entry.chars >= remaining)
      .sort((a, b) => a.chars - b.chars)[0];
    if (single) {
      plan.push(single.key);
      return plan;
    }
    for (const entry of pool) {
      plan.push(entry.key);
      remaining -= entry.chars;
      if (remaining <= 0) return plan;
    }
  }
  return [];
}

/** The eviction step durableSetItem runs when a durable write hits the quota. Each entry registers
 *  it with setDurableQuotaRescue at boot; importing this module must not register anything. */
export const durableQuotaRescue: DurableQuotaRescue = {
  plan: planRescue,
  prune: (key) => pruneOne(key) > 0,
  usage: () => liveInventory().total,
  beginRestore: () => {
    inventory = buildInventory();
    inventoryHeld = true;
  },
  endRestore: () => {
    inventory = null;
    inventoryHeld = false;
  },
  noteWritten: (key, value, previous) => {
    pendingCritical.delete(key);
    noteStorageWrite(key, value, previous);
  },
  noteRemoved: (key, previous) => {
    pendingCritical.delete(key);
    noteStorageRemove(key, previous);
  },
};

let flushBound = false;

function bindCriticalFlush(): void {
  if (flushBound || typeof window === "undefined") return;
  flushBound = true;
  const flush = () => {
    if (pendingCritical.size === 0) return;
    for (const [k, v] of pendingCritical) {
      if (setItemWithRecovery(k, v)) pendingCritical.delete(k);
    }
  };
  window.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") flush();
  });
  window.addEventListener("pagehide", flush);
}

export function persistCritical(key: string, value: string, replaceOwedRoster = false): boolean {
  // A generated primary profile must never settle an unrestored roster's debt.
  if (key === "harbor.profiles.v1" && !replaceOwedRoster && [...owedDurableKeys()].includes(key)) {
    return false;
  }
  bindCriticalFlush();
  const ok = setItemWithRecovery(key, value);
  if (ok) {
    pendingCritical.delete(key);
  } else {
    pendingCritical.set(key, value);
    console.error(`[storage] critical key "${key}" did not persist; will retry before close`);
  }
  return ok;
}

const PROACTIVE_PER_KEY_THRESHOLD = 256 * 1024;
const PROACTIVE_TOTAL_THRESHOLD = 3.5 * 1024 * 1024;

const DEAD_CACHE_PREFIXES = ["harbor.picker-cache."];
const VERSIONED_CACHE_PREFIXES = ["harbor.awards.wikidata", "harbor.anime_awards.metas"];

const LRU_PREFIX_CAPS: Array<{ prefix: string; keep: number }> = [
  { prefix: "harbor.tvdbo.", keep: 24 },
];

function capLruPrefixes(): void {
  for (const { prefix, keep } of LRU_PREFIX_CAPS) {
    const found: Array<{ key: string; size: number }> = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k || !k.startsWith(prefix)) continue;
      const v = localStorage.getItem(k);
      if (v == null) continue;
      found.push({ key: k, size: v.length });
    }
    if (found.length <= keep) continue;
    found.sort((a, b) => b.size - a.size);
    for (const f of found.slice(keep)) pruneOne(f.key);
  }
}

function purgeDeadCaches(): void {
  const kill: string[] = [];
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (k && DEAD_CACHE_PREFIXES.some((p) => k.startsWith(p))) kill.push(k);
  }
  for (const k of kill) pruneOne(k);
}

function purgeOldCacheVersions(): void {
  for (const prefix of VERSIONED_CACHE_PREFIXES) {
    const re = new RegExp(`^${prefix.replace(/\./g, "\\.")}\\.v(\\d+)$`);
    const found: Array<{ key: string; v: number }> = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k) continue;
      const m = re.exec(k);
      if (m) found.push({ key: k, v: Number(m[1]) });
    }
    if (found.length < 2) continue;
    const max = Math.max(...found.map((f) => f.v));
    for (const f of found) if (f.v < max) pruneOne(f.key);
  }
}

const PROBE_KEY = "harbor.storage.probe";
/** Room for one more character proves nothing: the next boot write is a settings or profile
 *  blob, so ask for enough space to land one of those. */
const PROBE_CHARS = 32 * 1024;

/**
 * The size thresholds below only measure what is prunable, so a store filled mostly by
 * keys we never prune stays under them while every write already throws. Ask the store
 * itself instead.
 */
function storageRejectsWrites(): boolean {
  try {
    localStorage.setItem(PROBE_KEY, "x".repeat(PROBE_CHARS));
    localStorage.removeItem(PROBE_KEY);
    return false;
  } catch (e) {
    localStorage.removeItem(PROBE_KEY);
    return isQuotaError(e);
  }
}

/**
 * Boot only: the store cannot take a realistic write, so free until it can and stop there.
 * Cheap caches go first; expensive mirrors are spent only once the cheap tier is exhausted.
 */
function freeUntilWritable(entries: PrunableEntry[]): void {
  for (const tier of ["cheap", "expensive"] as const) {
    for (const entry of entries) {
      if (entry.tier !== tier) continue;
      pruneOne(entry.key);
      if (!storageRejectsWrites()) return;
    }
  }
}

export function proactiveStorageCleanup(): void {
  if (typeof localStorage === "undefined") return;
  // Runs before createRoot, so a storage that is blocked or corrupt rather than merely full
  // must not reject mount() - that leaves the boot splash up with nothing behind it.
  try {
    pruneUntilUsable();
  } catch (e) {
    console.warn("[storage] proactive cleanup skipped", e);
  }
}

function pruneUntilUsable(): void {
  purgeDeadCaches();
  purgeOldCacheVersions();
  capLruPrefixes();
  // One inventory for the whole boot restore: per-key pruning subtracts from the aggregate
  // instead of rescanning localStorage for the total.
  const entries = prunableEntries();
  let total = 0;
  for (const entry of entries) {
    if (!entry.sizeCapped) continue;
    total += entry.chars;
    if (entry.chars > PROACTIVE_PER_KEY_THRESHOLD && pruneOne(entry.key) > 0) {
      total -= entry.chars;
    }
  }
  if (total > PROACTIVE_TOTAL_THRESHOLD) {
    // Aggregate sweep: cheap caches only. Expensive mirrors wait for the probe below.
    let freed = 0;
    let count = 0;
    for (const entry of entries) {
      if (!entry.sizeCapped) continue;
      const n = pruneOne(entry.key);
      if (n > 0) {
        freed += n;
        count++;
      }
    }
    console.info(`[storage] proactive total cleanup: ${count} caches, ${freed} bytes`);
  }
  if (storageRejectsWrites()) freeUntilWritable(entries);
}
