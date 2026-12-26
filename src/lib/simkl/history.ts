import { activeProfileId } from "@/lib/active-profile-id";
import { getSession, subscribeSession } from "./session";
import { resolveForMeta } from "@/lib/tracker-resolve";
import { currentActivitiesAll } from "./activities/gate";
import { simklRequest } from "./client";
import { simklTargetIds } from "./ids";
import type { SimklIds, SimklTarget } from "./types";

const ANIME_ID = /^(kitsu|mal|anilist|anidb):/;

export type SimklHistoryItem = {
  id: number;
  watchedAt: string;
  type: "movie" | "episode";
  imdb?: string;
  tmdb?: number;
  title: string;
  year: number | null;
  showImdb?: string;
  showTmdb?: number;
  season?: number;
  number?: number;
};

type RawIds = { simkl?: number; imdb?: string; tmdb?: number | string };
type RawNode = { title?: string; year?: number | null; ids?: RawIds };
type RawEntry = { last_watched_at?: string; movie?: RawNode; show?: RawNode };
type RawAllItems = { movies?: RawEntry[]; shows?: RawEntry[]; anime?: RawEntry[] };

type HistoryAddResponse = {
  added?: { movies?: number; shows?: number; episodes?: number };
  not_found?: { movies?: unknown[]; shows?: unknown[]; anime?: unknown[]; episodes?: unknown[] };
};

// Simkl deduplicates history: re-adding something already watched is a silent
// no-op with zero added counts, and only items its resolver could not match are
// echoed in not_found. A matched item therefore satisfies the write whether it
// was newly added or already present — treating the no-op as failure would
// leave pending watches queued forever and replaying them would re-mark items
// the user removed from their history.
function historyWriteLanded(
  r: HistoryAddResponse | undefined,
  bucket: "movies" | "shows" | "anime",
): boolean {
  if (!r) return false;
  if (r.not_found?.[bucket]?.length) return false;
  // A show-bucket write can also single out episodes that failed to resolve.
  if (bucket !== "movies" && r.not_found?.episodes?.length) return false;
  return true;
}

function num(v: number | string | undefined): number | undefined {
  if (typeof v === "number") return v;
  if (typeof v === "string" && v.trim() !== "") {
    const n = Number(v);
    return Number.isFinite(n) ? n : undefined;
  }
  return undefined;
}

const HISTORY_TTL_MS = 25000;
type HistoryList = {
  at: number;
  marker: string | null;
  val: Promise<SimklHistoryItem[]>;
  failed?: boolean;
};
let historyCache: HistoryList | null = null;

export function invalidateHistoryCache(): void {
  historyCache = null;
}

subscribeSession(invalidateHistoryCache);

async function loadHistory(): Promise<SimklHistoryItem[]> {
  const all = await currentActivitiesAll();
  const hit = historyCache;
  if (hit) {
    if (all !== null && !hit.failed && all === hit.marker) return hit.val;
    if ((all === null || hit.failed) && Date.now() - hit.at < HISTORY_TTL_MS) return hit.val;
  }
  const owner = getSession();
  const val = pullHistory().catch((error) => {
    // Kept as failed: the marker only says that nothing changed since, not that the list came.
    next.failed = true;
    if (hit && getSession() === owner) return hit.val;
    throw error;
  });
  const next: HistoryList = { at: Date.now(), marker: all, val };
  historyCache = next;
  return val;
}

export async function fetchWatchedHistory(limit = 200): Promise<SimklHistoryItem[]> {
  return (await loadHistory()).slice(0, limit);
}

async function pullHistory(): Promise<SimklHistoryItem[]> {
  const data: RawAllItems =
    (await simklRequest<RawAllItems | undefined>("/sync/all-items/all/completed?extended=full")) ??
    {};
  const out: SimklHistoryItem[] = [];
  for (const e of data.movies ?? []) {
    const m = e.movie;
    if (!m) continue;
    out.push({
      id: m.ids?.simkl ?? 0,
      watchedAt: e.last_watched_at ?? "",
      type: "movie",
      title: m.title ?? "",
      year: m.year ?? null,
      imdb: m.ids?.imdb,
      tmdb: num(m.ids?.tmdb),
    });
  }
  for (const e of [...(data.shows ?? []), ...(data.anime ?? [])]) {
    const s = e.show;
    if (!s) continue;
    out.push({
      id: s.ids?.simkl ?? 0,
      watchedAt: e.last_watched_at ?? "",
      type: "episode",
      title: s.title ?? "",
      year: s.year ?? null,
      showImdb: s.ids?.imdb,
      showTmdb: num(s.ids?.tmdb),
    });
  }
  out.sort((a, b) => b.watchedAt.localeCompare(a.watchedAt));
  return out;
}

async function postHistory(target: SimklTarget): Promise<boolean> {
  const watchedAt = new Date().toISOString();
  try {
    invalidateHistoryCache();
    if (target.kind === "movie") {
      const r = await simklRequest<HistoryAddResponse>("/sync/history", {
        method: "POST",
        body: { movies: [{ ids: target.ids, watched_at: watchedAt }] },
      });
      return historyWriteLanded(r, "movies");
    }
    if (target.kind === "episode") {
      const r = await simklRequest<HistoryAddResponse>("/sync/history", {
        method: "POST",
        body: {
          shows: [
            {
              ids: target.show.ids,
              use_tvdb_anime_seasons: true,
              seasons: [
                {
                  number: target.season,
                  episodes: [{ number: target.number, watched_at: watchedAt }],
                },
              ],
            },
          ],
        },
      });
      return historyWriteLanded(r, "shows");
    }
    const r = await simklRequest<HistoryAddResponse>("/sync/history", {
      method: "POST",
      body: { shows: [{ ids: simklTargetIds(target), watched_at: watchedAt }] },
    });
    return historyWriteLanded(r, "shows");
  } catch {
    return false;
  }
}

export async function addToHistory(target: SimklTarget, metaId?: string): Promise<boolean> {
  const profile = activeProfileId();
  const session = getSession();
  const owned = () => session != null && getSession() === session && activeProfileId() === profile;
  if (!owned()) return false;
  if (await postHistory(target)) return true;
  if (!owned() || !metaId || target.kind !== "episode" || ANIME_ID.test(metaId)) return false;
  const resolved = await resolveForMeta(metaId, target.season, target.number);
  if (!owned() || !resolved.ok) return false;
  return postHistory({
    kind: "episode",
    show: { ids: resolved.episode.showIds },
    season: resolved.episode.season,
    number: resolved.episode.number,
  });
}

export async function markEpisodesWatched(
  show: SimklIds,
  season: number,
  episodes: number[],
): Promise<boolean> {
  if (episodes.length === 0) return false;
  const watchedAt = new Date().toISOString();
  try {
    invalidateHistoryCache();
    const result = await simklRequest<HistoryAddResponse>("/sync/history", {
      method: "POST",
      body: {
        shows: [
          {
            ids: show,
            use_tvdb_anime_seasons: true,
            seasons: [
              {
                number: season,
                episodes: episodes.map((n) => ({ number: n, watched_at: watchedAt })),
              },
            ],
          },
        ],
      },
    });
    return historyWriteLanded(result, "shows");
  } catch {
    return false;
  }
}

/** Native anime ids take Simkl's anime envelope with entry-relative numbers and no season. */
export async function markAnimeEpisodesWatched(
  anime: SimklIds,
  episodes: number[],
): Promise<boolean> {
  if (episodes.length === 0) return false;
  const watchedAt = new Date().toISOString();
  try {
    invalidateHistoryCache();
    const result = await simklRequest<HistoryAddResponse>("/sync/history", {
      method: "POST",
      body: {
        anime: [
          { ids: anime, episodes: episodes.map((n) => ({ number: n, watched_at: watchedAt })) },
        ],
      },
    });
    return historyWriteLanded(result, "anime");
  } catch {
    return false;
  }
}

export async function unmarkAnimeEpisodesWatched(
  anime: SimklIds,
  episodes: number[],
): Promise<boolean> {
  if (episodes.length === 0) return false;
  try {
    invalidateHistoryCache();
    await simklRequest("/sync/history/remove", {
      method: "POST",
      body: { anime: [{ ids: anime, episodes: episodes.map((n) => ({ number: n })) }] },
    });
    return true;
  } catch {
    return false;
  }
}

export async function unmarkEpisodeWatched(
  show: SimklIds,
  season: number,
  episode: number,
): Promise<boolean> {
  return unmarkEpisodesWatched(show, season, [episode]);
}

export async function unmarkEpisodesWatched(
  show: SimklIds,
  season: number,
  episodes: number[],
): Promise<boolean> {
  if (episodes.length === 0) return false;
  try {
    invalidateHistoryCache();
    await simklRequest("/sync/history/remove", {
      method: "POST",
      body: {
        shows: [
          {
            ids: show,
            use_tvdb_anime_seasons: true,
            seasons: [{ number: season, episodes: episodes.map((n) => ({ number: n })) }],
          },
        ],
      },
    });
    return true;
  } catch {
    return false;
  }
}
