import type { ExternalCwSource } from "@/lib/stremio";
import { setItemOrThrow } from "@/lib/storage-recovery";
import { cwProfileScope } from "./cw-profile";
import {
  isNuvioProviderActive as isNuvioMode,
  getNuvioActiveSlot,
  nuvioAccountId,
} from "./active-profile-id";

/** What the trackers bring. All profiles have the same ones. */
const KEY = "harbor.resume";
/** What those who use the same Stremio account have in common. */
const ACCOUNT_PREFIX = "harbor.resume.v1.";
const PRIVATE_PREFIX = "harbor.resume.private.v1.";

const nuvioOwner = () => nuvioAccountId() ?? "anon";

function effectiveOwner(ownerId?: string): string | undefined {
  if (ownerId && ownerId.startsWith("nuvio-")) return ownerId;
  if (isNuvioMode()) {
    return `nuvio-${getNuvioActiveSlot()}`;
  }
  return ownerId;
}

type Stores = { common: string; account: string; own: string; seen: string[] };

/**
 * Where the places of a profile are kept, by default of the open one. It sees the newest of all
 * three stores, but with "Continue watching" to itself (`cwPerProfile` in a shared Stremio
 * account) only its own. A Nuvio profile has a single store.
 */
function storesOf(ownerId?: string): Stores {
  const scope = cwProfileScope(effectiveOwner(ownerId));
  if (scope.profileId.startsWith("nuvio-")) {
    const own = `${PRIVATE_PREFIX}${nuvioOwner()}.${scope.profileId}`;
    return { common: own, account: own, own, seen: [own] };
  }
  if (!scope.profileId) return { common: KEY, account: KEY, own: KEY, seen: [KEY] };
  const account = ACCOUNT_PREFIX + scope.sharedId;
  const own = PRIVATE_PREFIX + scope.profileId;
  return { common: KEY, account, own, seen: scope.private ? [own] : [KEY, account, own] };
}

type Entry = { ms: number; t: number; s?: number; pct?: number; source?: ExternalCwSource };

function entryKey(id: string, season?: number, episode?: number): string {
  if (typeof season === "number" && typeof episode === "number") {
    return `${id}|s${season}e${episode}`;
  }
  return id;
}

const parsedResume = new Map<string, { raw: string | null; entries: Record<string, Entry> }>();

function readAll(key: string): Record<string, Entry> {
  try {
    const raw = localStorage.getItem(key);
    const cached = parsedResume.get(key);
    if (cached && cached.raw === raw) return cached.entries;
    const entries = raw ? (JSON.parse(raw) as Record<string, Entry>) : {};
    parsedResume.set(key, { raw, entries });
    return entries;
  } catch {
    return {};
  }
}

function writeAll(all: Record<string, Entry>, key: string, acknowledged = false): void {
  try {
    const raw = JSON.stringify(all);
    setItemOrThrow(key, raw);
    parsedResume.set(key, { raw, entries: all });
  } catch (error) {
    parsedResume.delete(key);
    if (acknowledged) throw error;
  } finally {
    // writeAll updates the cached source object in place. A previously
    // assembled shared+private view would otherwise retain its old winner
    // through later saves and even clears until an unrelated storage update.
    mergedResumeCache.clear();
  }
}

const mergedResumeCache = new Map<
  string,
  { sources: Record<string, Entry>[]; entries: Record<string, Entry> }
>();

function readAllMerged(ownerId?: string): Record<string, Entry> {
  const keys = storesOf(ownerId).seen;
  if (keys.length === 1) return readAll(keys[0]);
  const cacheKey = keys.join("|");
  const sources = keys.map((key) => readAll(key));
  const cached = mergedResumeCache.get(cacheKey);
  // readAll returns a new object whenever the stored raw value changes, so
  // reference equality is enough to know the merged view is still valid.
  if (
    cached &&
    cached.sources.length === sources.length &&
    cached.sources.every((source, index) => source === sources[index])
  )
    return cached.entries;
  const entries: Record<string, Entry> = { ...sources[0] };
  for (const source of sources.slice(1)) {
    for (const [key, entry] of Object.entries(source)) {
      const held = entries[key];
      // The `source` field rides on the winning entry, so an import cannot
      // borrow ownership from a newer local playback entry or vice versa.
      if (!held || entry.t > held.t) entries[key] = entry;
    }
  }
  mergedResumeCache.set(cacheKey, { sources, entries });
  return entries;
}

export function saveResumeMs(
  id: string,
  ms: number,
  season?: number,
  episode?: number,
  displaySeason?: number,
  pct?: number,
  source?: ExternalCwSource,
  ownerId?: string,
  atTimestamp?: number,
): void {
  if (!Number.isFinite(ms) || ms < 0) return;
  if (typeof season === "number" && typeof episode === "number") {
    if (season < 0 || episode < 1) return;
  }
  const s = typeof displaySeason === "number" && displaySeason >= 1 ? displaySeason : undefined;
  const p = pct !== undefined && Number.isFinite(pct) && pct >= 0 && pct <= 1 ? pct : undefined;
  const entry: Entry = {
    ms,
    t: atTimestamp && atTimestamp > 0 ? atTimestamp : Date.now(),
    ...(s !== undefined ? { s } : {}),
    ...(p !== undefined ? { pct: p } : {}),
    ...(source !== undefined ? { source } : {}),
  };
  const { common, account, own } = storesOf(ownerId);
  // Imported/cloud progress never establishes a profile's playback ownership.
  const targetKeys = source ? [common] : ownerId ? [account, own] : [account];
  for (const key of new Set(targetKeys)) {
    const all = readAll(key);
    all[entryKey(id, season, episode)] = entry;
    writeAll(all, key);
  }
}

/**
 * Takes over a place from an account unless a newer one is here. It keeps its own time: with
 * today's it would outrank whatever was decided since, such as "unwatched".
 */
export function adoptRemoteResume(
  id: string,
  ms: number,
  at: number,
  season?: number,
  episode?: number,
): boolean {
  const local = readResumeEntry(id, season, episode);
  if (local && !(at > local.t)) return false;
  const time = Number.isFinite(at) && at > 0 ? at : 1;
  saveResumeMs(id, ms, season, episode, undefined, undefined, undefined, undefined, time);
  return true;
}

/** What accounts and trackers say. `ownerId` is whose account was asked, if not the open one's. */
export function saveResumeBatch(
  entries: {
    id: string;
    ms: number;
    season?: number;
    episode?: number;
    t?: number;
    pct?: number;
    source?: ExternalCwSource;
  }[],
  ownerId?: string,
): void {
  if (entries.length === 0) return;
  const { common, account } = storesOf(ownerId);
  const changed = new Map<string, Record<string, Entry>>();
  const now = Date.now();
  for (const e of entries) {
    if (!Number.isFinite(e.ms) || e.ms < 0) continue;
    if (typeof e.season === "number" && typeof e.episode === "number") {
      if (e.season < 0 || e.episode < 1) continue;
    }
    const p =
      e.pct !== undefined && Number.isFinite(e.pct) && e.pct >= 0 && e.pct <= 1 ? e.pct : undefined;
    const key = e.source ? common : account;
    const all = changed.get(key) ?? readAll(key);
    all[entryKey(e.id, e.season, e.episode)] = {
      ms: e.ms,
      t: e.t ?? now,
      ...(p !== undefined ? { pct: p } : {}),
      ...(e.source !== undefined ? { source: e.source } : {}),
    };
    changed.set(key, all);
  }
  for (const [key, all] of changed) writeAll(all, key);
}

export function readResumeMs(
  id: string,
  season?: number,
  episode?: number,
  ownerId?: string,
): number {
  const all = readAllMerged(ownerId);
  return all[entryKey(id, season, episode)]?.ms ?? 0;
}

export function readResumeEntry(
  id: string,
  season?: number,
  episode?: number,
  ownerId?: string,
): { ms: number; t: number; s?: number; pct?: number; source?: ExternalCwSource } | null {
  const all = readAllMerged(ownerId);
  const e = all[entryKey(id, season, episode)];
  return e
    ? {
        ms: e.ms,
        t: e.t,
        ...(e.s !== undefined ? { s: e.s } : {}),
        ...(e.pct !== undefined ? { pct: e.pct } : {}),
        ...(e.source !== undefined ? { source: e.source } : {}),
      }
    : null;
}

/** Every place that the open profile sees, under its title or `title|s1e2`. */
export function resumeRawEntries(): Readonly<Record<string, Readonly<Entry>>> {
  return readAllMerged();
}

/** One synchronous episode scan reads its profile and storage snapshot once. */
export function createResumeReader(ownerId?: string) {
  const entries = { ...readAllMerged(ownerId) };
  return (id: string, season?: number, episode?: number): ReturnType<typeof readResumeEntry> => {
    const entry = entries[entryKey(id, season, episode)];
    return entry ? { ...entry } : null;
  };
}

export function readResumeSource(
  id: string,
  season?: number,
  episode?: number,
  ownerId?: string,
): ExternalCwSource | undefined {
  return readAllMerged(ownerId)[entryKey(id, season, episode)]?.source;
}

export function clearAllNuvioResume(): void {
  try {
    const toRemove: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key?.startsWith(PRIVATE_PREFIX) && key.includes(".nuvio-")) toRemove.push(key);
    }
    for (const k of toRemove) {
      localStorage.removeItem(k);
      parsedResume.delete(k);
    }
  } catch {
  } finally {
    mergedResumeCache.clear();
  }
}

/** For its owner a place goes from every store, for the open profile from all that it sees. */
function clearedStores(ownerId?: string): Set<string> {
  const { common, account, own, seen } = storesOf(ownerId);
  return new Set(ownerId ? [common, account, own] : seen);
}

export function clearResume(
  id: string,
  season?: number,
  episode?: number,
  ownerOrOptions?: string | { acknowledged?: boolean; ownerId?: string },
): void {
  const rawOwner = typeof ownerOrOptions === "string" ? ownerOrOptions : ownerOrOptions?.ownerId;
  const acknowledged = typeof ownerOrOptions === "object" && ownerOrOptions?.acknowledged === true;
  for (const key of clearedStores(rawOwner)) {
    const all = readAll(key);
    if (typeof season === "number" && typeof episode === "number") {
      delete all[entryKey(id, season, episode)];
    } else {
      delete all[id];
      const prefix = `${id}|`;
      for (const k of Object.keys(all)) {
        if (k.startsWith(prefix)) delete all[k];
      }
    }
    writeAll(all, key, acknowledged);
  }
}

/** Clear many cloud-resume rows with one write per storage key. */
export function clearResumeBatch(
  entries: Array<{ id: string; season?: number | null; episode?: number | null }>,
  ownerId?: string,
): void {
  if (entries.length === 0) return;
  for (const key of clearedStores(ownerId)) {
    const all = readAll(key);
    let touched = false;
    for (const { id, season, episode } of entries) {
      if (!id) continue;
      if (typeof season === "number" && typeof episode === "number") {
        const coordinate = entryKey(id, season, episode);
        if (!(coordinate in all)) continue;
        delete all[coordinate];
        touched = true;
        continue;
      }
      if (id in all) {
        delete all[id];
        touched = true;
      }
      const prefix = `${id}|`;
      for (const k of Object.keys(all)) {
        if (!k.startsWith(prefix)) continue;
        delete all[k];
        touched = true;
      }
    }
    if (touched) writeAll(all, key);
  }
}

export function lastPlayedEpisode(seriesId: string): {
  season: number;
  episode: number;
  ms: number;
  t: number;
  displaySeason?: number;
  pct?: number;
  source?: ExternalCwSource;
} | null {
  const all = readAllMerged();
  const prefix = `${seriesId}|s`;
  let best: {
    season: number;
    episode: number;
    ms: number;
    t: number;
    displaySeason?: number;
    pct?: number;
    source?: ExternalCwSource;
  } | null = null;
  for (const [key, value] of Object.entries(all)) {
    if (!key.startsWith(prefix)) continue;
    const m = key.match(/\|s(\d+)e(\d+)$/);
    if (!m) continue;
    const season = parseInt(m[1], 10);
    const episode = parseInt(m[2], 10);
    if (season < 1 || episode < 1) continue;
    if (!best || value.t > best.t) {
      best = {
        season,
        episode,
        ms: value.ms,
        t: value.t,
        displaySeason: value.s,
        pct: value.pct,
        source: value.source,
      };
    }
  }
  return best;
}

/**
 * Older versions kept the places of all accounts in the common store. They belong to whoever has
 * played the title last, which shows in everybody's own store. The rest goes to the first profile.
 */
function sortOldPlaces(): void {
  if (isNuvioMode()) return;
  try {
    const places = Object.entries(readAll(KEY));
    const old = places.filter(([, entry]) => !entry.source);
    const roster = old.length > 0 ? localStorage.getItem("harbor.profiles.v1") : null;
    const profiles: { id: string; isPrimary?: boolean }[] =
      JSON.parse(roster ?? "null")?.profiles ?? [];
    if (profiles.length === 0) return;
    const viewers = profiles.map(({ id, isPrimary }) => {
      const { account, own } = storesOf(id);
      return { account, played: readAll(own), isPrimary };
    });
    const first = viewers.find(({ isPrimary }) => isPrimary) ?? viewers[0];
    const accounts = new Map<string, Record<string, Entry>>();
    for (const [name, entry] of old) {
      const { account } = viewers.reduce(
        (last, one) => ((one.played[name]?.t ?? 0) > (last.played[name]?.t ?? 0) ? one : last),
        first,
      );
      const held = accounts.get(account) ?? { ...readAll(account) };
      if (!held[name] || entry.t > held[name].t) held[name] = entry;
      accounts.set(account, held);
    }
    for (const [account, held] of accounts) writeAll(held, account, true);
    const common = places.filter(([, entry]) => entry.source);
    writeAll(Object.fromEntries(common), KEY, true);
  } catch {
    // Without room for them they stay where all profiles see them, until the next start.
  }
}

sortOldPlaces();
