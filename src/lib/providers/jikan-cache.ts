import { evictLocalPrefix, idbCacheDelete, idbCacheScan, idbCacheSet } from "@/lib/idb-cache";
import type { Meta } from "@/lib/cinemeta";
import { registerEvictable } from "@/lib/maintenance";
import { recentFailures } from "@/lib/recent-failures";
import { createRequestScheduler } from "@/lib/request-scheduler";
import { safeFetch } from "@/lib/safe-fetch";

const ARM = "https://relations.yuna.moe/api/ids";

const ARM_KEY = "harbor.armcache";
// 30 days, and it must stay there. A warm armcache is what keeps a full page of
// per-card relations.yuna.moe lookups off every profile that is not brand new.
const ARM_TTL_MS = 30 * 24 * 60 * 60 * 1000;

const ARM_TIMEOUT_MS = 3500;
const ARM_CONCURRENCY = 8;

type ArmEntry = { kitsu?: number; anilist?: number; t: number };
type ArmCache = Record<string, ArmEntry>;

function readCache(): ArmCache {
  try {
    const saved = JSON.parse(localStorage.getItem(ARM_KEY) ?? "{}") as ArmCache;
    // Relations gain ids later on, so an entry without one is asked for again after a start.
    return Object.fromEntries(Object.entries(saved).filter(([, entry]) => entry?.kitsu));
  } catch {
    return {};
  }
}

function writeCache(cache: ArmCache) {
  try {
    localStorage.setItem(ARM_KEY, JSON.stringify(cache));
  } catch {
    /* ignore */
  }
}

const armMem: ArmCache = readCache();
const armRequests = createRequestScheduler({ concurrency: ARM_CONCURRENCY });
const armFailures = recentFailures();
let armFlushTimer = 0;

function armRemember(malId: number, entry: ArmEntry) {
  armMem[malId] = entry;
  window.clearTimeout(armFlushTimer);
  armFlushTimer = window.setTimeout(() => writeCache(armMem), 600);
}

async function armLookup(malId: number): Promise<ArmEntry | null> {
  const hit = armMem[malId];
  if (hit && Date.now() - hit.t < ARM_TTL_MS) return hit;
  if (armFailures.has(String(malId))) return null;
  return armRequests.schedule(String(malId), async () => {
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), ARM_TIMEOUT_MS);
    try {
      const r = await safeFetch(`${ARM}?source=myanimelist&id=${malId}`, { signal: ac.signal });
      if (!r.ok && r.status !== 404) throw new Error("relations unavailable");
      const j = r.ok ? await r.json() : null;
      const entry: ArmEntry = { kitsu: j?.kitsu, anilist: j?.anilist, t: Date.now() };
      armRemember(malId, entry);
      return entry;
    } catch {
      armFailures.add(String(malId));
      return null;
    } finally {
      clearTimeout(timer);
    }
  });
}

// All catalog pages share the request budget. A batch of rows can otherwise
// open eight requests per row and compete with visible artwork.
export async function armKitsuIds(malIds: number[]): Promise<Map<number, number>> {
  const out = new Map<number, number>();
  if (malIds.length === 0) return out;
  let at = 0;
  const worker = async () => {
    while (at < malIds.length) {
      const malId = malIds[at++];
      const arm = await armLookup(malId);
      if (arm?.kitsu) out.set(malId, arm.kitsu);
    }
  };
  const lanes = Math.min(ARM_CONCURRENCY, malIds.length);
  await Promise.all(Array.from({ length: lanes }, worker));
  return out;
}

export const JIKAN_CACHE_TTL = 6 * 60 * 60 * 1000;

type CatalogEntry = { metas: Meta[]; t: number };

const CATALOG_KEY = "harbor.jikancatalog2";
const CATALOG_MAX = 40;
const PERSIST_DESC_MAX = 500;

const catalog = new Map<string, CatalogEntry>();

// Derived from the key, never from a flag a caller has to remember to pass.
// Title searches used to share the 40 slots with the 20 row catalogs the anime
// page is built from, and one crawl of a few hundred searches evicted every one
// of them, so every row refetched on the next cold boot.
function isSearchKey(key: string): boolean {
  return /[?&]q=/.test(key);
}

evictLocalPrefix(CATALOG_KEY);

// Fixed slots bound disk usage even if two windows update different pages.
// A slot carries its own query so an interrupted write can't pair a query
// with another row's results.
const slotPrefix = CATALOG_KEY + ":";
const slots = new Map<string, number>();
const saved = new WeakSet<CatalogEntry>();
let legacy = false;
let scheduled = false;
let changed = false;

function valid(entry: CatalogEntry | undefined): entry is CatalogEntry {
  return (
    !!entry &&
    Array.isArray(entry.metas) &&
    entry.metas.length > 0 &&
    Date.now() - entry.t < JIKAN_CACHE_TTL
  );
}

const restored = idbCacheScan(CATALOG_KEY, (id, record) => {
  if (id === CATALOG_KEY) {
    legacy = true;
    const rows = (record?.data ?? {}) as Record<string, CatalogEntry>;
    for (const [key, entry] of Object.entries(rows)) {
      if (!isSearchKey(key) && !catalog.has(key) && valid(entry)) catalog.set(key, entry);
    }
    return;
  }
  if (!id.startsWith(slotPrefix)) return;
  const slot = Number(id.slice(slotPrefix.length));
  if (!Number.isInteger(slot) || slot < 0 || slot >= CATALOG_MAX) return;
  const entry = record?.data as CatalogEntry & { key: string };
  if (!valid(entry) || typeof entry.key !== "string" || isSearchKey(entry.key)) return;
  const current = catalog.get(entry.key);
  if (current && current.t >= entry.t) return;
  catalog.set(entry.key, entry);
  slots.set(entry.key, slot);
  saved.add(entry);
})
  .catch(() => {})
  .then(() => {
    if (legacy) persistCatalog();
  });

function firstPage(key: string) {
  return !/[?&]page=(?!1(?:&|$))\d+/.test(key);
}

async function flushCatalog() {
  await restored;
  changed = false;
  // Keep the landing shelves warm even after paging through several lists.
  const rows = [...catalog]
    .filter(([key, entry]) => !isSearchKey(key) && valid(entry))
    .sort(([a, x], [b, y]) => Number(firstPage(b)) - Number(firstPage(a)) || y.t - x.t)
    .slice(0, CATALOG_MAX);
  const keep = new Set(rows.map(([key]) => key));
  for (const key of slots.keys()) if (!keep.has(key)) slots.delete(key);
  const used = new Set(slots.values());
  let free = 0;
  for (const [key, entry] of rows) {
    if (catalog.get(key) !== entry) continue;
    let slot = slots.get(key);
    if (slot !== undefined && saved.has(entry)) continue;
    if (slot === undefined) {
      while (used.has(free)) free++;
      slot = free++;
      slots.set(key, slot);
    }
    const metas = entry.metas.map((m) =>
      m.description && m.description.length > PERSIST_DESC_MAX
        ? { ...m, description: `${m.description.slice(0, PERSIST_DESC_MAX)}...` }
        : m,
    );
    // IndexedDB clones synchronously in put(). Wait for each transaction
    // before submitting another so a burst cannot consume a whole frame.
    const written = await idbCacheSet(slotPrefix + slot, {
      at: entry.t,
      data: { key, t: entry.t, metas },
    });
    if (!written) return;
    saved.add(entry);
  }
  if (legacy && !changed) {
    await idbCacheDelete(CATALOG_KEY);
    legacy = false;
  }
}

function persistCatalog() {
  changed = true;
  if (scheduled) return;
  scheduled = true;
  window.setTimeout(() => {
    void flushCatalog()
      .catch(() => {})
      .finally(() => {
        scheduled = false;
        if (changed) persistCatalog();
      });
  }, 1000);
}

export function catalogGet(key: string): Meta[] | null {
  const hit = catalog.get(key);
  if (hit && Date.now() - hit.t < JIKAN_CACHE_TTL) return hit.metas;
  return null;
}

// An empty result is never stored. catalogGet answers with the array itself and
// [] is truthy, so a single empty 200 used to short-circuit the network for six
// hours across cold boots, and a row that settles empty is dropped from the page
// rather than drawn empty. Refetching a genuinely empty row is the cheap side.
export function catalogSet(key: string, metas: Meta[]): void {
  if (metas.length === 0) return;
  catalog.set(key, { metas, t: Date.now() });
  if (!isSearchKey(key)) persistCatalog();
}

registerEvictable("jikan-catalog", (aggressive) => {
  if (aggressive) return catalog.clear();
  const now = Date.now();
  for (const [k, e] of catalog) if (now - e.t > JIKAN_CACHE_TTL) catalog.delete(k);
});
