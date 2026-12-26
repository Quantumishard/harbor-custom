import type { Meta } from "@/lib/cinemeta";
import { libraryGetOneStrict, type LibraryItem } from "@/lib/stremio";
import { cloudLibraryPut, sendOlder } from "@/lib/stremio-write-queue";
import { decodeWatchedEpisodes, encodeWatchedEpisodes } from "@/lib/stremio-watched";
import { withItemLock } from "@/lib/stremio-item-lock";
import { isMovieWatchedLocal } from "@/lib/movie-watched";
import { noteUnsent, type WaitingTitle } from "@/lib/stremio-unsent-marks";
import { detectAnimeForCw, isDetectedAnime } from "@/lib/anime-detect";
import { readActiveStremioAuthKey } from "@/lib/auth";
import {
  isNuvioProviderActive,
  primaryProfileId,
  stremioProfileId as activeProfileId,
} from "./active-profile-id";

const ANIME_ID = /^(kitsu|mal|anilist|anidb):/;

const FRESH_KEY_PREFIX = "harbor.stremio.freshwatched.v1.";
const LEGACY_FRESH_KEY = "harbor.stremio.freshwatched.v1";
const FRESH_CAP = 300;
const freshWatched = new Map<string, { watched: string | null; mtime: number }>();
/** The store that they were read from. Everybody has their own. */
let freshKey: string | null = null;

/** A write that takes long can be for somebody who is no longer there. */
const isInUse = (authKey: string) => authKey === readActiveStremioAuthKey();

function storeKey(): string {
  const id = activeProfileId();
  return id ? FRESH_KEY_PREFIX + id : LEGACY_FRESH_KEY;
}

function migrateLegacy(): void {
  try {
    const legacy = localStorage.getItem(LEGACY_FRESH_KEY);
    if (!legacy) return;
    const pid = primaryProfileId();
    if (!pid) return;
    const perKey = FRESH_KEY_PREFIX + pid;
    if (!localStorage.getItem(perKey)) localStorage.setItem(perKey, legacy);
    localStorage.removeItem(LEGACY_FRESH_KEY);
  } catch {
    /* noop */
  }
}

function loadFresh(): void {
  const key = storeKey();
  if (freshKey === key) return;
  migrateLegacy();
  freshKey = key;
  freshWatched.clear();
  try {
    const raw = JSON.parse(localStorage.getItem(key) ?? "null");
    if (raw && typeof raw === "object") {
      for (const [id, v] of Object.entries(
        raw as Record<string, { watched?: unknown; mtime?: unknown }>,
      )) {
        if (v && typeof v.mtime === "number") {
          freshWatched.set(id, {
            watched: typeof v.watched === "string" ? v.watched : null,
            mtime: v.mtime,
          });
        }
      }
    }
  } catch {}
}

function setFresh(authKey: string, id: string, watched: string, mtime: number): void {
  if (!isInUse(authKey)) return;
  loadFresh();
  freshWatched.set(id, { watched, mtime });
  try {
    if (freshWatched.size > FRESH_CAP) {
      const sorted = [...freshWatched.entries()].sort((a, b) => a[1].mtime - b[1].mtime);
      for (let i = 0; i < sorted.length - FRESH_CAP; i++) freshWatched.delete(sorted[i][0]);
    }
    localStorage.setItem(storeKey(), JSON.stringify(Object.fromEntries(freshWatched)));
  } catch {}
}

export function freshWatchedIds(): string[] {
  loadFresh();
  return [...freshWatched.keys()];
}

export function clearStremioFreshWatched(profileId: string): void {
  migrateLegacy();
  freshKey = null;
  localStorage.removeItem(FRESH_KEY_PREFIX + profileId);
}

type CinemetaVideo = NonNullable<Meta["videos"]>[number];

type FullState = {
  lastWatched: string;
  timeWatched: number;
  timeOffset: number;
  overallTimeWatched: number;
  timesWatched: number;
  flaggedWatched: number;
  duration: number;
  video_id: string | null;
  watched: string | null;
  lastVidReleased: string | null;
  noNotif: boolean;
};

function num(v: unknown, fallback: number): number {
  return typeof v === "number" && Number.isFinite(v) ? v : fallback;
}

function baseState(base: LibraryItem | null): FullState {
  const s = (base?.state ?? {}) as Record<string, unknown>;
  return {
    lastWatched: typeof s.lastWatched === "string" ? s.lastWatched : new Date().toISOString(),
    timeWatched: num(s.timeWatched, 0),
    timeOffset: num(s.timeOffset, 0),
    overallTimeWatched: num(s.overallTimeWatched, 0),
    timesWatched: num(s.timesWatched, 0),
    flaggedWatched: num(s.flaggedWatched, 0),
    duration: num(s.duration, 0),
    video_id: typeof s.video_id === "string" ? s.video_id : null,
    watched: typeof s.watched === "string" && s.watched.length > 0 ? s.watched : null,
    lastVidReleased: typeof s.lastVidReleased === "string" ? s.lastVidReleased : null,
    noNotif: s.noNotif === true,
  };
}

/** `at`: when it was marked, for something that waited. */
async function putWithState(
  authKey: string,
  meta: Meta,
  canonicalId: string,
  patch: (
    base: LibraryItem | null,
    prev: FullState,
  ) => Partial<FullState> | Promise<Partial<FullState>>,
  at = Date.now(),
): Promise<boolean> {
  if (isNuvioProviderActive()) return true;
  return withItemLock(canonicalId, async () => {
    if (!(await sendOlder(authKey, canonicalId))) return false;
    let base: LibraryItem | null;
    try {
      base = await libraryGetOneStrict(authKey, canonicalId);
    } catch {
      return false;
    }
    const prev = baseState(base);
    const change = await patch(base, prev);
    // The account has it already. Writing it would move the title to the top on every device.
    if (Object.entries(change).every(([name, value]) => prev[name as keyof FullState] === value))
      return true;
    const now = new Date().toISOString();
    const before = Date.parse(base?.state?.lastWatched ?? "") || 0;
    const lastWatched = new Date(Math.max(at, before)).toISOString();
    const state: FullState = { ...prev, ...change, lastWatched };
    const name = (base?.name?.trim() || meta.name || "").trim();
    if (!name) return false;
    const baseRecord = base as unknown as Record<string, unknown> | null;
    const baseHints = (baseRecord?.behaviorHints ?? {}) as Record<string, unknown>;
    const posterShape = baseRecord?.posterShape;
    const item = {
      _id: canonicalId,
      type: base?.type ?? (meta.type === "series" ? "series" : "movie"),
      name,
      poster: meta.poster ?? base?.poster ?? null,
      posterShape:
        posterShape === "square" || posterShape === "landscape" || posterShape === "poster"
          ? posterShape
          : "poster",
      background: meta.background ?? base?.background,
      state,
      behaviorHints: {
        defaultVideoId: baseHints.defaultVideoId ?? null,
        featuredVideoId: baseHints.featuredVideoId ?? null,
        hasScheduledVideos: baseHints.hasScheduledVideos ?? false,
      },
      removed: base ? base.removed === true : false,
      // Recording watched state does not create an explicit bookmark.
      temp: base ? base.removed === true || base.temp === true : true,
      _ctime: base?._ctime ?? now,
      _mtime: now,
    };
    const ok = await cloudLibraryPut(authKey, item as unknown as LibraryItem, {
      ticksBefore: prev.watched,
    });
    if (ok && state.watched != null) setFresh(authKey, canonicalId, state.watched, Date.parse(now));
    return ok;
  });
}

const asWatched = (prev: FullState) => ({
  flaggedWatched: 1,
  timesWatched: Math.max(1, prev.timesWatched),
});
const asUnwatched = () => ({ flaggedWatched: 0, timesWatched: 0 });

/** Sends what a film was marked as while the account did not answer. */
export function sendWaitingMovie(
  authKey: string,
  { meta, cid, at, watched, elsewhereNow }: WaitingTitle,
): Promise<boolean> {
  const change = (_base: LibraryItem | null, prev: FullState) => {
    const changedSince = (elsewhereNow()?.at ?? 0) > at;
    // Another device has watched it since.
    if (!watched) return changedSince ? {} : asUnwatched();
    // Begun once more since, there or here, where the player takes the mark off.
    const isMarked = [meta.id, cid].every((id) => isMovieWatchedLocal(id));
    const playsAgain = prev.timeOffset > 0 && (changedSince || !isMarked);
    return playsAgain ? { timesWatched: asWatched(prev).timesWatched } : asWatched(prev);
  };
  return putWithState(authKey, meta, cid, change, at);
}

/** Resolves false when it did not get there: then it is sent again later. */
export function markMovieWatchedStremio(
  authKey: string,
  meta: Meta,
  canonicalId: string,
  watched: boolean,
): Promise<boolean> {
  if (isNuvioProviderActive()) return Promise.resolve(true);
  const { sent } = noteUnsent(authKey, meta, canonicalId, watched);
  return putWithState(authKey, meta, canonicalId, (_base, prev) =>
    watched ? asWatched(prev) : asUnwatched(),
  ).then((ok) => {
    if (ok) sent();
    return ok;
  });
}

/** Resolves `null` when the title is skipped on purpose, otherwise whether the write landed. */
export async function setEpisodesWatchedStremio(
  authKey: string,
  meta: Meta,
  canonicalId: string,
  videos: CinemetaVideo[] | undefined,
  localWatched: Set<string>,
  localUnwatched: Set<string>,
  /** For something that waited: when it was marked, and whether an episode still is taken back. */
  { at, counts }: { at?: number; counts?: (key: string) => boolean } = {},
): Promise<boolean | null> {
  if (isNuvioProviderActive()) return null;
  if (ANIME_ID.test(meta.id) || meta.type === "anime") return null;
  if (/^tt\d+$/.test(meta.id) && !isDetectedAnime(meta.id)) {
    await detectAnimeForCw([{ _id: meta.id, type: "series" }]);
  }
  if (isDetectedAnime(meta.id)) return null;
  const change = async (base: LibraryItem | null) => {
    const server = await decodeWatchedEpisodes(base?.state?.watched, videos, true);
    const merged = new Set(server);
    for (const k of localWatched) merged.add(k);
    for (const k of localUnwatched) if (!counts || counts(k)) merged.delete(k);
    const field = await encodeWatchedEpisodes(merged, videos);
    if (field == null) throw new Error("Episode watched state could not be encoded.");
    // Another client packs the same marks in another way.
    const same = field === (await encodeWatchedEpisodes(server, videos));
    return same ? {} : { watched: field };
  };
  return putWithState(authKey, meta, canonicalId, change, at);
}
