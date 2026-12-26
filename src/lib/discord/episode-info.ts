import { lruGet, lruSet } from "@/lib/cache";
import { get as tmdbGet } from "@/lib/providers/tmdb/tmdb-client";
import { tmdbStillUrl } from "@/lib/providers/tmdb/tmdb-image-rungs";
import { simklRequest } from "@/lib/simkl/client";

/** What the Discord card's small badge shows for one link site. */
export type SiteEpisodeInfo = { rating?: number; year?: number; date?: string; still?: string };
export type EpisodeSiteInfo = Partial<Record<"imdb" | "simkl" | "tmdb", SiteEpisodeInfo>>;

const TTL_MS = 60 * 60_000;
const cache = new Map<string, { data: SiteEpisodeInfo; expiresAt: number }>();

function cached(key: string, load: () => Promise<SiteEpisodeInfo>): Promise<SiteEpisodeInfo> {
  const hit = lruGet(cache, key);
  if (hit && hit.expiresAt > Date.now()) return Promise.resolve(hit.data);
  return load()
    .catch(() => ({}))
    .then((data) => {
      lruSet(cache, key, { data, expiresAt: Date.now() + TTL_MS }, 300);
      return data;
    });
}

function yearOf(value: unknown): number | undefined {
  const match = typeof value === "string" ? /^(\d{4})/.exec(value) : null;
  const year = match ? Number(match[1]) : NaN;
  return Number.isFinite(year) && year > 1900 ? year : undefined;
}

function ratingOf(value: unknown): number | undefined {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 && n <= 10 ? n : undefined;
}

function dateOf(value: unknown): string | undefined {
  const match = typeof value === "string" ? /^(\d{4}-\d{2}-\d{2})/.exec(value) : null;
  return match ? match[1] : undefined;
}

/** TMDB episode score and air year. */
export function tmdbEpisodeSiteInfo(
  key: string,
  tmdbId: string | undefined,
  season: number,
  episode: number,
): Promise<SiteEpisodeInfo> {
  const numeric = tmdbId?.split(":").pop() ?? "";
  if (!key || !/^\d+$/.test(numeric)) return Promise.resolve({});
  const cacheKey = `tmdb|${numeric}|${season}|${episode}`;
  return cached(cacheKey, async () => {
    const data = await tmdbGet<{
      vote_average?: number;
      air_date?: string | null;
      still_path?: string | null;
    }>(key, `tv/${numeric}/season/${season}/episode/${episode}`);
    return {
      rating: ratingOf(data?.vote_average),
      year: yearOf(data?.air_date),
      date: dateOf(data?.air_date),
      still: tmdbStillUrl(data?.still_path ?? null) ?? undefined,
    };
  });
}

type SimklEpisodeRow = {
  season?: number;
  episode?: number;
  date?: string | null;
  first_aired?: string | null;
  ratings?: {
    simkl?: { rating?: number | null } | number | null;
    imdb?: { rating?: number | null } | number | null;
  };
};

const simklIds = new Map<string, number | null>();

async function simklShowId(imdbId: string): Promise<number | null> {
  const known = lruGet(simklIds, imdbId);
  if (known !== undefined) return known;
  const hits = await simklRequest<Array<{ ids?: { simkl?: number } }>>(
    `/search/id?imdb=${encodeURIComponent(imdbId)}`,
    { method: "GET", authed: false },
  );
  const id = (Array.isArray(hits) ? hits[0]?.ids?.simkl : null) ?? null;
  lruSet(simklIds, imdbId, id, 100);
  return id;
}

/** SIMKL episode score (SIMKL's own, else IMDb's) and air year. */
export function simklEpisodeSiteInfo(
  imdbId: string | undefined,
  season: number,
  episode: number,
): Promise<SiteEpisodeInfo> {
  if (!imdbId || !/^tt\d+$/.test(imdbId)) return Promise.resolve({});
  const cacheKey = `simkl|${imdbId}|${season}|${episode}`;
  return cached(cacheKey, async () => {
    const showId = await simklShowId(imdbId);
    if (!showId) return {};
    const list = await simklRequest<SimklEpisodeRow[]>(`/tv/episodes/${showId}`, {
      method: "GET",
      authed: false,
    });
    const row = Array.isArray(list)
      ? list.find((entry) => entry.season === season && entry.episode === episode)
      : undefined;
    if (!row) return {};
    const ratingValue =
      typeof row.ratings?.simkl === "number"
        ? row.ratings.simkl
        : typeof row.ratings?.imdb === "number"
          ? row.ratings.imdb
          : (row.ratings?.simkl?.rating ?? row.ratings?.imdb?.rating);
    const airDate = row.date ?? row.first_aired;
    return {
      rating: ratingOf(ratingValue),
      year: yearOf(airDate),
      date: dateOf(airDate),
    };
  });
}
