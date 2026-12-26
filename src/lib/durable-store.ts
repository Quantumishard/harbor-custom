import { invoke } from "@tauri-apps/api/core";

// localStorage keys (and their `<key>.<profile>` or `<key>:<profile>` variants) also kept in user-data.json.
export const DURABLE_PREFIXES = [
  "harbor.watchevents.v1",
  // Playback history, the watchlist (not its Stremio aggregate cache) and the manual watched-mark stores.
  "harbor.playback-history.v1",
  "harbor.watchlist.v1",
  "harbor.manualwatched.v1",
  "harbor.manualunwatched.v1",
  "harbor.manualwatched.meta.v1",
  "harbor.manualwatched.dismissed.v1",
  "harbor.manualunwatched.at.v1",
  "harbor.manualunwatched.told.v1",
  "harbor.manualwatched.at.v1",
  "harbor.manualwatched.fromremote.v1",
  "harbor.manualwatched.unsent.v1",
  // Custom and manga lists, collections (harbor.collections.<profile> for separate profiles) and favorites.
  "harbor.customlists.v1",
  "harbor.mangalists.v1",
  "harbor.collections",
  "harbor.favorites.v1",
  "harbor.mangafav.v1",
  "harbor.charfavorites.v1",
  // Local Continue Watching, its dismissals, the local files removed from the library and episodes hidden from a show.
  "harbor.localcw.v1",
  "harbor.localcw.private.v1",
  "harbor.cw.dismissed.v1",
  "harbor.cw.dismissed.private.v1",
  "harbor.library.local.removed.v1",
  "harbor.hiddenepisodes.v1",
  // Films and titles marked watched, who in the house has watched what, and new episodes that were put away.
  "harbor.moviewatched.v1",
  "harbor.watchedFlag.v1",
  "harbor.watchedby.v1",
  "harbor.newEpisodes.dismissed",
  // Where each person has stopped (not harbor.resume, which the trackers fill again).
  "harbor.resume.v1",
  "harbor.resume.private.v1",
  // Your ratings (harbor.ratings.of.<profile>.<account>, before that harbor.ratings.v1 and harbor.ratings.<profile>)
  // and their import receipts.
  "harbor.ratings",
  // Manga reading position per title and the chapters marked read, one key per profile.
  "harbor.mangaread.v1",
  "harbor.mangaread.chapters.v1",
  // Bookmarks and annotations made in the manga and eBook readers (not eBook line positions or resume points).
  "harbor.mangabookmarks.v1",
  "harbor.ebook.bookmarks.v1",
  "harbor.ebook.annotations.v1",
  // The eBook library, and what only its record knows of manga pages on the disk. Sources of both stay local:
  // their address can hold a login.
  "harbor.ebook.library.v1",
  "harbor.ebook.favorites.v1",
  "harbor.ebook.read-later.v1",
  "harbor.ebook.tracking.v1",
  "harbor.ebook.local-details.v1",
  "harbor.manga.downloads.v1",
  "harbor.manga.downloads.meta.v1",
  "harbor.manga.downloads.dir.v1",
  // The queue, release reminders and favorite teams.
  "harbor.queue.v2",
  "harbor.reminders.v1",
  "harbor.sports.favourites.v1",
  // Saved games, keyed harbor.games.saved.v1:<profile>.
  "harbor.games.saved.v1",
  // Games library choices per profile: collections, Steam imports, pins and covers, custom games and notes.
  "harbor.games.collections.v1",
  "harbor.games.steam-imports.v1",
  "harbor.games.presentation.v1",
  "harbor.games.custom.v1",
  "harbor.games.notes.v1",
  "harbor.games.save-folders.v1",
  // Installed addons (manifests slimmed), the disabled set and the display order.
  "harbor.installed-addons",
  "harbor.addons.disabled",
  "harbor.addonOrder",
  // Live TV playlists (logins stay in secrets.json, except one that is part of the path), favorites, pinned
  // channels, guides chosen by hand and per-playlist group and country choices.
  "harbor.iptv.playlists.v1",
  "harbor.iptv.epgmap.v1",
  "harbor.iptv.favorites.v2",
  "harbor.iptv.pins.v1",
  "harbor.iptv.groupPrefs.v1",
  "harbor.iptv.countryPrefs.v1",
  // Sports reminders and streams attached to leagues or games.
  "harbor.sports.reminders.v1",
  "harbor.sports.sources.v1",
  // Discovery queue saves and blocks (not the snoozes), votes, and the taste learned from them.
  "harbor.feed-prefs.v2",
  "harbor.discover.v1",
  "harbor.feed.saved",
  "harbor.feed.blocked",
  // Layout and presets: rows of a page, pinned catalogs, detail sections, player layouts, stream badges, subtitle
  // presets, hover styles, music EQ.
  "harbor.pageRows",
  "harbor.pagecollrows.v1",
  "harbor.player.chrome.profiles.v1",
  "harbor.streamBadges.v1",
  "harbor.pinnedcatalogs.v1",
  "harbor.detailLayout",
  // Episode heatmap preferences apply to every series and must survive app restarts.
  "harbor.episodeHeatmap",
  "harbor.sub.presets.v1",
  "harbor.custom-hover.v1",
  "harbor.music.listening-profiles.v1",
  // Home-server connections (tokens stay in secrets.json), auto-download series and kids' quiz stars.
  "harbor.media-server.connections.v1",
  "harbor.auto-download.v1",
  "harbor.kids.learn.v1",
];

// Exact keys, not prefixes: the profile roster the per-profile keys belong to, the onboarding flags (not harbor.onboarding.bp)
// and the mark that everybody has their own hidden cards now, without which they would be handed out once more.
const DURABLE_KEYS = [
  "harbor.profiles.v1",
  "harbor.onboarding",
  "harbor.cw.dismissed.private-migrated.v1",
];

// Set once this WebView profile has been reconciled with user-data.json; without it the file's keys are restored.
const MARKER_KEY = "harbor.durable-store.v1";
// Stands in for the marker while a boot still owes keys, so that a storage that is emptied then is noticed, too.
const OWING_MARKER_KEY = "harbor.durable-store.owing.v1";
/** What this store keeps about itself in localStorage begins with this; no backup has it or takes it away. */
export const DURABLE_STORE_OWN = "harbor.durable-store.";
// Reserved metadata inside user-data.json (never localStorage, never durable): the durable keys a
// failed restore still owes, so the file wins only for them. A full localStorage cannot record
// this list, which is why it lives in the file.
const PENDING_RESTORE_KEY = "__harbor.pendingRestore.v1";
// Fallback copy of that list for when the metadata write itself fails; not durable.
const LOCAL_PENDING_KEY = "harbor.durable-store.pending.v1";
// The roster and onboarding flags are tiny, and losing the roster is what lets a replacement
// profile win, so they are restored before anything larger can spend the store's room.
const RESTORE_PRIORITY = ["harbor.profiles.v1", "harbor.onboarding"];
const WRITE_DELAY_MS = 300;
// Some durable keys change on every autosave tick, so scheduled writes are spaced out; pagehide still flushes at once.
const MIN_WRITE_INTERVAL_MS = 10_000;

let available = false;
let loaded = false;
// Set when the file or localStorage itself cannot be read: writing is disabled for the session so
// neither an unreadable file nor an unreadable store is overwritten.
let readBlocked = false;
// Durable file values a boot could not fit in localStorage. Every flush merges them back into the
// file with their names, so a fallback the app creates is never mistaken for the real value. A
// successful application write (or a removal) clears the entry immediately.
const owed = new Map<string, string>();
let timer: ReturnType<typeof setTimeout> | null = null;
let writeChain: Promise<FlushStatus> = Promise.resolve("unchanged");
let lastWriteAt = -Infinity;
/** What user-data.json holds: what a flush wrote last, before that what the boot has read. */
let lastContent: string | null = null;
let bootContent: string | null = null;
/** The marker that this localStorage carries as long as nobody empties it. */
let marker: string | null = null;
// Set when boot could not guarantee its data; main.tsx reports this through boot recovery.
let recoveryNeeded = false;

/** Why a flush did or did not write user-data.json. */
export type FlushStatus = "saved" | "unchanged" | "unavailable" | "failed";

function hasNativeStore(): boolean {
  try {
    return "__TAURI_INTERNALS__" in globalThis;
  } catch {
    return false;
  }
}

export function isDurableKey(key: string): boolean {
  return (
    DURABLE_KEYS.includes(key) ||
    DURABLE_PREFIXES.some((p) => key === p || key.startsWith(`${p}.`) || key.startsWith(`${p}:`))
  );
}

export function durableSnapshot(): Readonly<Record<string, string>> {
  const out: Record<string, string> = {};
  for (let i = 0; i < localStorage.length; i += 1) {
    const key = localStorage.key(i);
    if (!key || !isDurableKey(key)) continue;
    const value = localStorage.getItem(key);
    if (value != null) out[key] = value;
  }
  for (const [key, value] of owed) out[key] = value;
  return out;
}

export function readDurableItem(key: string): string | null {
  return owed.get(key) ?? localStorage.getItem(key);
}

/** The atomic file payload: live durable values, still-owed values and their names. */
function mergedContent(): string {
  const data: Record<string, unknown> = { ...durableSnapshot() };
  if (owed.size > 0) data[PENDING_RESTORE_KEY] = [...owed.keys()];
  return JSON.stringify(data);
}

/** The durable values of a user-data.json payload; anything else in it is left out. */
function durableValues(file: Record<string, unknown>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(file)) {
    if (isDurableKey(key) && typeof value === "string") out[key] = value;
  }
  return out;
}

/** Puts values of the file into localStorage. What does not fit is owed. */
function putBack(file: Record<string, string>, wins: (key: string) => boolean): void {
  for (const key of restoreOrder(file)) {
    if (!wins(key)) continue;
    try {
      writeWithQuotaRescue(key, file[key], "throw");
    } catch {
      // Never hydrate a fallback over this value later: every flush keeps writing the file's
      // copy with its name until the app writes the key itself or removes it.
      owed.set(key, file[key]);
    }
  }
  setMarker();
}

/** Marks this localStorage, so that a boot knows that it is in step, and a flush that it is still the same. */
function setMarker(): void {
  marker = null;
  if (localStorage.getItem(MARKER_KEY) == null && owed.size === 0) {
    try {
      // The marker means the file and this store are in step. A boot that still owes keys
      // leaves it unset so the next boot retries the restore.
      writeWithQuotaRescue(MARKER_KEY, "1", "throw");
    } catch (error) {
      console.warn("[durable-store] could not write the durable-store marker", error);
    }
  }
  if (localStorage.getItem(MARKER_KEY) != null) {
    marker = MARKER_KEY;
    localStorage.removeItem(OWING_MARKER_KEY);
    return;
  }
  try {
    localStorage.setItem(OWING_MARKER_KEY, "1");
    marker = OWING_MARKER_KEY;
  } catch {
    // No cache is spent on it. Without it only a storage that is emptied in this session goes unnoticed.
  }
}

/** Puts back what the storage has lost. The marker is gone when it was emptied while Harbor runs. */
function restoreEmptied(): void {
  if (marker == null || localStorage.getItem(marker) != null) return;
  const file = durableValues(JSON.parse(lastContent ?? bootContent ?? "{}"));
  putBack(file, (key) => localStorage.getItem(key) == null);
}

async function writeSnapshot(): Promise<FlushStatus> {
  if (!available || readBlocked) return "unavailable";
  let content: string;
  try {
    // The file may be all there is, so it gets no copy of a storage that lost its things.
    restoreEmptied();
    content = mergedContent();
  } catch {
    return "unavailable";
  }
  if (content === lastContent) return "unchanged";
  lastWriteAt = Date.now();
  try {
    await invoke("user_data_write", { content });
    lastContent = content;
    try {
      localStorage.removeItem(LOCAL_PENDING_KEY);
    } catch {
      // The file is authoritative again; a leftover local copy only adds names.
    }
    return "saved";
  } catch {
    // The file may still name keys whose debt this app already cleared. Retry once with the
    // current merge so the next boot sees the truth; only a second failure is reported.
    try {
      content = mergedContent();
      await invoke("user_data_write", { content });
      lastContent = content;
      try {
        localStorage.removeItem(LOCAL_PENDING_KEY);
      } catch {
        // The fresh file list is authoritative.
      }
      return "saved";
    } catch (error) {
      // Keep owed names recoverable without the file: a full localStorage can spend a cache for
      // this small list, and the next boot prefers those values over any fallback.
      if (owed.size > 0) {
        writeWithQuotaRescue(LOCAL_PENDING_KEY, JSON.stringify([...owed.keys()]), "result");
      }
      console.error("[durable-store] user_data_write failed", error);
      return "failed";
    }
  }
}

/** Writes the durable keys to user-data.json now; writes run one at a time. */
export function flushDurableStore(): Promise<FlushStatus> {
  if (timer != null) clearTimeout(timer);
  timer = null;
  if (!hasNativeStore()) return Promise.resolve("unavailable");
  writeChain = writeChain.then(writeSnapshot);
  return writeChain;
}

/** Schedules a write after durable keys changed in localStorage, including direct removals. */
export function syncDurableStore(): void {
  if (!available || readBlocked || !hasNativeStore() || timer != null) return;
  const delay = Math.max(WRITE_DELAY_MS, lastWriteAt + MIN_WRITE_INTERVAL_MS - Date.now());
  timer = setTimeout(() => {
    timer = null;
    void flushDurableStore();
  }, delay);
}

/** The eviction plan durableSetItem follows when a durable write hits the quota. */
export type DurableQuotaRescue = {
  /** Ordered keys that cover `deficit` more characters, cheapest tier first; empty when nothing can. */
  plan(deficit: number, failingKey: string): string[];
  /** Frees one key and says whether anything went. */
  prune(key: string): boolean;
  /** Live character usage from the rescue's inventory. */
  usage?(): number;
  /** Keeps the inventory and any queued critical retry current after a successful write. */
  noteWritten?(key: string, value: string, previous: string | null): void;
  /** Keeps the inventory current and drops queued critical retries for a removed key. */
  noteRemoved?(key: string, previous: string | null): void;
  /** Hold one inventory for a whole boot restore instead of one scan per failed key. */
  beginRestore?(): void;
  endRestore?(): void;
};

let quotaRescue: DurableQuotaRescue | null = null;

/** Registered by the entry once during boot, before any durable write; importing must not do it. */
export function setDurableQuotaRescue(rescue: DurableQuotaRescue | null): void {
  quotaRescue = rescue;
}

/** Realm-independent: an error from another realm fails `instanceof DOMException`. */
export function isQuotaError(error: unknown): boolean {
  try {
    const { name, code } = error as { name?: unknown; code?: unknown };
    return (
      name === "QuotaExceededError" ||
      name === "NS_ERROR_DOM_QUOTA_REACHED" ||
      code === 22 ||
      code === 1014
    );
  } catch {
    return false;
  }
}

export type DurableWriteResult = {
  ok: boolean;
  quota: boolean;
  /** True only when pruning a cache made the retry succeed. */
  recovered: boolean;
  errorName?: string;
};

/** "throw" throws every failure; "throw-non-quota" returns quota refusals; "result" never throws. */
export type DurableWriteMode = "throw" | "throw-non-quota" | "result";

function errorName(error: unknown): string {
  return error instanceof Error ? error.name : typeof error;
}

function failedWrite(mode: DurableWriteMode, error: unknown, quota: boolean): DurableWriteResult {
  if (mode === "throw" || (mode === "throw-non-quota" && !quota)) throw error;
  return {
    ok: false,
    quota,
    recovered: false,
    errorName: quota ? "QuotaExceededError" : errorName(error),
  };
}

// WebView2 accounts localStorage in UTF-16 code units: 10 MiB bytes = 5,242,880 characters.
const STORAGE_QUOTA_CHARS = 5_242_880;

function storageUsage(): number {
  let total = 0;
  try {
    for (let i = 0; i < localStorage.length; i += 1) {
      const key = localStorage.key(i);
      if (!key) continue;
      const value = localStorage.getItem(key);
      if (value != null) total += key.length + value.length;
    }
  } catch {
    // A blocked store refuses the write already; the fallback total just stays 0.
  }
  return total;
}

/**
 * The one localStorage write engine. Storage recovery and the external-cache writers feed it the
 * same plan; quota refusals are answered only as far as the rescue says the deficit is coverable,
 * so a hopeless write leaves every cache intact.
 */
export function writeWithQuotaRescue(
  key: string,
  value: string,
  mode: DurableWriteMode = "throw",
  rescue: DurableQuotaRescue | null = quotaRescue,
): DurableWriteResult {
  let firstError: unknown;
  let hasFailed = false;
  let planned: string[] | null = null;
  let pruned = false;
  let previous: string | null = null;
  try {
    previous = localStorage.getItem(key);
  } catch {
    // A blocked store will refuse the setItem below; let that error decide.
  }
  // Replacing a key also frees what its old entry occupied; the inventory already counts that.
  const previousChars = previous == null ? 0 : key.length + previous.length;
  for (;;) {
    try {
      localStorage.setItem(key, value);
      owed.delete(key);
      try {
        rescue?.noteWritten?.(key, value, previous);
      } catch {
        // A stale inventory only makes the next deficit estimate conservative.
      }
      return { ok: true, quota: false, recovered: pruned };
    } catch (error) {
      if (!hasFailed) {
        hasFailed = true;
        firstError = error;
      }
      if (!isQuotaError(error)) return failedWrite(mode, error, false);
      if (!rescue) return failedWrite(mode, firstError, true);
      if (planned === null) {
        let usage = 0;
        try {
          usage = rescue.usage?.() ?? storageUsage();
        } catch {
          usage = storageUsage();
        }
        const growth = key.length + value.length - previousChars;
        // A refusal below the estimated limit means this platform has a smaller quota.
        // Bound that fallback by the write's net growth and try each candidate only once.
        const projected = usage + growth - STORAGE_QUOTA_CHARS;
        const deficit = projected > 0 ? projected : growth;
        if (deficit <= 0) return failedWrite(mode, firstError, true);
        let plan: string[] = [];
        try {
          plan = rescue.plan(deficit, key);
        } catch {
          // An unreadable plan is no plan; the store's first refusal stands.
        }
        planned = plan.filter((candidate) => candidate !== key);
      }
      let freed = false;
      while (!freed && planned.length > 0) freed = rescue.prune(planned.shift()!);
      // Out of candidates, the store's first refusal is the one reported; later ones are noise.
      if (!freed) return failedWrite(mode, firstError, true);
      pruned = true;
    }
  }
}

/** localStorage.setItem for a durable key; throws like setItem when storage refuses the value. */
export function durableSetItem(key: string, value: string): void {
  // A durable write is the user's data, so spend caches on it before failing. Without this the
  // raw QuotaExceededError surfaces in whatever dialog asked for the write, such as the
  // connect-home-server form, even though the store is full of caches it may evict.
  writeWithQuotaRescue(key, value, "throw");
  syncDurableStore();
}

/**
 * Removes a durable key, including one that only exists in user-data.json. The omission from the
 * next flush is the tombstone, so an owed value must not survive a deletion.
 */
export function durableRemoveItem(key: string): void {
  let previous: string | null = null;
  try {
    previous = localStorage.getItem(key);
  } catch {
    // removeItem below is the operation that has to succeed.
  }
  localStorage.removeItem(key);
  owed.delete(key);
  try {
    quotaRescue?.noteRemoved?.(key, previous);
  } catch {
    // A stale inventory only makes the next deficit estimate conservative.
  }
  syncDurableStore();
}

/** Removes everything whose name `goes` says yes to, also what only user-data.json has yet. */
export function removeNames(goes: (name: string) => boolean): void {
  const names = new Set<string>(owed.keys());
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const name = localStorage.key(i);
      if (name) names.add(name);
    }
  } catch {
    // What is owed can go all the same.
  }
  for (const name of names) {
    if (!goes(name)) continue;
    try {
      durableRemoveItem(name);
    } catch {
      // The other names still go.
    }
  }
}

/** Keys the file still owes: present in user-data.json, not yet hydrated into localStorage. */
export function owedDurableKeys(): IterableIterator<string> {
  return owed.keys();
}

/** Keys a previous boot still owes: the file's metadata and the localStorage fallback, unioned.
 *  Names without a string value in the file are stale and dropped. */
function pendingRestoreKeys(file: Record<string, unknown>): Set<string> {
  const pending = new Set<string>();
  const add = (name: unknown) => {
    if (typeof name === "string" && isDurableKey(name) && typeof file[name] === "string") {
      pending.add(name);
    }
  };
  const meta = file[PENDING_RESTORE_KEY];
  if (Array.isArray(meta)) for (const name of meta) add(name);
  try {
    const raw = localStorage.getItem(LOCAL_PENDING_KEY);
    const local: unknown = raw ? JSON.parse(raw) : null;
    if (Array.isArray(local)) for (const name of local) add(name);
  } catch {
    // A corrupt local copy is empty; the file's list still counts.
  }
  return pending;
}

/** Priority keys first, then the rest by ascending key+value length. */
function restoreOrder(file: Record<string, string>): string[] {
  const priority = RESTORE_PRIORITY.filter((key) => file[key] != null);
  const rest = Object.keys(file)
    .filter((key) => !RESTORE_PRIORITY.includes(key))
    .sort((a, b) => a.length + file[a].length - (b.length + file[b].length));
  return [...priority, ...rest];
}

/** True when boot left priority data owed or could not commit its first merge. */
export function durableRecoveryNeeded(): boolean {
  return recoveryNeeded;
}

/** Reconciles localStorage with user-data.json once at startup, before any reader runs. */
export async function loadDurableStore(): Promise<void> {
  if (loaded) return;
  loaded = true;
  if (!hasNativeStore()) return;
  let payload: string | null;
  try {
    payload = await invoke<string | null>("user_data_read");
    available = true;
  } catch (readError) {
    // IO failure: without the file there is nothing to verify, and an unreadable file must never
    // be overwritten from localStorage.
    readBlocked = true;
    recoveryNeeded = true;
    console.warn(
      "[durable-store] user-data.json could not be read; leaving it untouched",
      readError,
    );
    return;
  }
  let file: Record<string, unknown> = {};
  try {
    const parsed: unknown = payload ? JSON.parse(payload) : null;
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      file = parsed as Record<string, unknown>;
      bootContent = payload;
    }
  } catch (parseError) {
    // Corrupt payload, not an IO failure: localStorage is the complete copy, so treat the file
    // as empty and let the normal path below rewrite it from localStorage.
    console.warn(
      "[durable-store] user-data.json is corrupt; rewriting it from localStorage",
      parseError,
    );
  }
  const pending = pendingRestoreKeys(file);
  try {
    quotaRescue?.beginRestore?.();
    const hasMarker = localStorage.getItem(MARKER_KEY) != null;
    // A marker means the file is already in step: only debt it still names may win back.
    // Without a marker the file wins only for keys a failed restore still owes. Every other
    // key with a local value keeps it, so a stale file cannot roll a live store back.
    putBack(
      durableValues(file),
      (key) => pending.has(key) || (!hasMarker && localStorage.getItem(key) == null),
    );
    localStorage.removeItem(LOCAL_PENDING_KEY);
  } catch (error) {
    // Unreadable localStorage: writing would be guesswork, so block it for the session.
    readBlocked = true;
    recoveryNeeded = true;
    console.warn("[durable-store] localStorage is unreadable; writing is disabled", error);
    return;
  } finally {
    quotaRescue?.endRestore?.();
  }
  const flushStatus = await flushDurableStore();
  if (flushStatus === "failed" || RESTORE_PRIORITY.some((key) => owed.has(key))) {
    recoveryNeeded = true;
  }
  window.addEventListener("pagehide", () => void flushDurableStore());
}
