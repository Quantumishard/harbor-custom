import { addonOnlyMetadata } from "@/lib/metadata-policy";
import { lruSet } from "@/lib/cache";
import { registerEvictable } from "@/lib/maintenance";
import { HARBOR_API_BASE } from "@/lib/config/endpoints";
import { recentFailures } from "@/lib/recent-failures";
import { safeFetch } from "@/lib/safe-fetch";
import { fetchCsmAdvisory } from "@/lib/providers/csm";

const BASE = `${HARBOR_API_BASE}/api/imdb`;
const SELF_HOSTED_RATINGS_BASE = "https://ratings.stormpulse.win/api/imdb";

function ratingsRequest(path: string): [string, RequestInit] {
  let apiKey: string | undefined;
  try {
    apiKey = globalThis.localStorage?.getItem("harbor.imdb.ratings.apiKey")?.trim();
  } catch {
    // Sandboxed profiles may disable local storage.
  }
  return apiKey
    ? [
        `${SELF_HOSTED_RATINGS_BASE}/${path}`,
        { redirect: "error", headers: { "X-API-Key": apiKey } },
      ]
    : [`${BASE}/${path}`, {}];
}

export type ParentalCategory = { category: string; severity: string };

const titleCache = new Map<string, number | null>();
const titleInflight = new Map<string, Promise<number | null>>();
const titleFailures = recentFailures();
const parentalCache = new Map<string, ParentalCategory[]>();
const parentalInflight = new Map<string, Promise<ParentalCategory[]>>();
const emptyParental = recentFailures();
const EPISODE_RATINGS_TTL_MS = 60 * 60_000;
const emptyEpisodes = recentFailures();
const episodeCache = new Map<string, { ratings: Map<string, number>; expiresAt: number }>();
const episodeInflight = new Map<string, Promise<Map<string, number>>>();
const episodeListeners = new Map<string, Set<() => void>>();

export function subscribeHarborImdbEpisodes(seriesTt: string, listener: () => void): () => void {
  const listeners = episodeListeners.get(seriesTt) ?? new Set<() => void>();
  episodeListeners.set(seriesTt, listeners);
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) episodeListeners.delete(seriesTt);
  };
}

registerEvictable("harbor-imdb-episodes", (aggressive) => {
  if (!aggressive) return;
  episodeCache.clear();
  for (const listeners of episodeListeners.values()) {
    for (const listener of listeners) listener();
  }
});

registerEvictable("harbor-imdb-parental", (aggressive) => {
  if (aggressive) parentalCache.clear();
});

export async function harborImdbEpisodes(seriesTt: string): Promise<Map<string, number>> {
  if (addonOnlyMetadata() || !seriesTt.startsWith("tt")) return new Map();
  const cached = harborImdbEpisodesCached(seriesTt);
  if (cached) return cached;
  const pending = episodeInflight.get(seriesTt);
  if (pending) return pending;
  const p = (async () => {
    const map = new Map<string, number>();
    try {
      const [url, options] = ratingsRequest(`episodes/${encodeURIComponent(seriesTt)}`);
      const res = await safeFetch(url, {
        ...options,
        signal: AbortSignal.timeout(5000),
      });
      if (res.ok) {
        const j = (await res.json()) as { ratings?: Record<string, number> };
        for (const [k, raw] of Object.entries(j.ratings ?? {})) {
          const v = Number(raw);
          if (Number.isFinite(v) && v > 0 && v <= 10) map.set(k, v);
        }
      }
    } catch {
      // A temporary outage must not pin missing ratings for the entire session.
    } finally {
      episodeInflight.delete(seriesTt);
    }
    if (map.size > 0) emptyEpisodes.answered(seriesTt);
    else emptyEpisodes.add(seriesTt);
    const entry = { ratings: map, expiresAt: Date.now() + EPISODE_RATINGS_TTL_MS };
    lruSet(episodeCache, seriesTt, entry, 200);
    for (const listener of episodeListeners.get(seriesTt) ?? []) listener();
    return map;
  })();
  episodeInflight.set(seriesTt, p);
  return p;
}

export function harborImdbEpisodesCached(seriesTt: string): Map<string, number> | undefined {
  const cached = episodeCache.get(seriesTt);
  if (!cached) return undefined;
  const fresh =
    cached.ratings.size > 0 ? Date.now() < cached.expiresAt : emptyEpisodes.has(seriesTt);
  if (!fresh) {
    episodeCache.delete(seriesTt);
    return undefined;
  }
  return cached.ratings;
}

export async function harborImdbTitle(tt: string): Promise<number | null> {
  if (addonOnlyMetadata() || !tt.startsWith("tt")) return null;
  if (titleCache.has(tt)) return titleCache.get(tt) ?? null;
  if (titleFailures.has(tt)) return null;
  const pending = titleInflight.get(tt);
  if (pending) return pending;
  const request = fetchTitleRating(tt).finally(() => titleInflight.delete(tt));
  titleInflight.set(tt, request);
  return request;
}

async function fetchTitleRating(tt: string): Promise<number | null> {
  try {
    const [url, options] = ratingsRequest(`title/${encodeURIComponent(tt)}`);
    const res = await safeFetch(url, options);
    if (!res.ok && res.status !== 404) throw new Error(`rating ${res.status}`);
    const j = res.ok ? ((await res.json()) as { rating?: number | null }) : null;
    const v = Number(j?.rating);
    const out = Number.isFinite(v) && v > 0 ? v : null;
    titleCache.set(tt, out);
    return out;
  } catch {
    titleFailures.add(tt);
    return null;
  }
}

/** The rating the server gave, null when it has none; undefined while it has not answered. */
export function harborImdbTitleCached(tt: string): number | null | undefined {
  return addonOnlyMetadata() ? null : titleCache.get(tt);
}

async function resolveTitleForParental(
  tt: string,
): Promise<{ name: string; year?: string | number; isMovie: boolean } | null> {
  for (const type of ["series", "movie"] as const) {
    try {
      const res = await safeFetch(`https://v3-cinemeta.strem.io/meta/${type}/${tt}.json`);
      if (res.ok) {
        const j = (await res.json()) as {
          meta?: { name?: string; type?: string; releaseInfo?: string; releaseDate?: string };
        };
        if (j.meta?.name) {
          return {
            name: j.meta.name,
            year: j.meta.releaseInfo ?? j.meta.releaseDate,
            isMovie: type === "movie",
          };
        }
      }
    } catch {}
  }
  return null;
}

const mpaRatingCache = new Map<string, string | null>();

export function harborImdbMpaRating(rawTt: string): string | null {
  const match = rawTt.match(/tt\d+/);
  const tt = match ? match[0] : rawTt;
  return mpaRatingCache.get(tt) ?? null;
}

export async function harborImdbParental(rawTt: string): Promise<ParentalCategory[]> {
  const match = rawTt.match(/tt\d+/);
  const tt = match ? match[0] : rawTt;
  if (addonOnlyMetadata() || !tt.startsWith("tt")) return [];
  const cached = parentalCache.get(tt);
  if (cached) return cached;
  if (emptyParental.has(tt)) return [];
  const pending = parentalInflight.get(tt);
  if (pending) return pending;
  const p = (async () => {
    try {
      const res = await safeFetch(`${BASE}/parental/${tt}`, {
        signal: AbortSignal.timeout(3000),
      });
      const out: ParentalCategory[] = [];
      if (res.ok) {
        const j = (await res.json()) as { categories?: ParentalCategory[]; mpaRating?: string };
        if (j.mpaRating) mpaRatingCache.set(tt, j.mpaRating);
        for (const c of j.categories ?? []) {
          if (c && typeof c.category === "string" && typeof c.severity === "string") {
            out.push({ category: c.category, severity: c.severity });
          }
        }
      }
      if (out.length > 0) {
        lruSet(parentalCache, tt, out, 200);
        return out;
      }
    } catch {
      // Backend unavailable; fall back to Common Sense Media.
    }

    try {
      const titleInfo = await resolveTitleForParental(tt);
      if (titleInfo?.name) {
        const csm = await fetchCsmAdvisory(titleInfo.name, titleInfo.year, titleInfo.isMovie);
        if (csm) {
          if (csm.badgeRating) mpaRatingCache.set(tt, csm.badgeRating);
          if (csm.categories.length > 0) {
            const out = csm.categories.filter((c) => c.severity !== "None");
            if (out.length > 0) {
              lruSet(parentalCache, tt, out, 200);
              return out;
            }
          }
        }
      }
    } catch {
      // Fallback failed.
    }

    // Nothing found is also what an outage of these services looks like.
    emptyParental.add(tt);
    return [];
  })().finally(() => {
    parentalInflight.delete(tt);
  });
  parentalInflight.set(tt, p);
  return p;
}

export function harborImdbParentalCached(tt: string): ParentalCategory[] | undefined {
  return parentalCache.get(tt);
}
