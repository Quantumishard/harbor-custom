import { topMovies } from "@/lib/cinemeta";

let cinemetaPosterCache: string[] | null = null;
let cinemetaPosterPending: Promise<string[]> | null = null;
let askAgainAt = 0;
const ASK_AGAIN_AFTER_MS = 60 * 1000;

export function getCinemetaPosterCache(): string[] | null {
  return cinemetaPosterCache;
}

export function loadCinemetaPosters(): Promise<string[]> {
  if (cinemetaPosterCache) return Promise.resolve(cinemetaPosterCache);
  if (cinemetaPosterPending) return cinemetaPosterPending;
  if (Date.now() < askAgainAt) return Promise.resolve([]);
  cinemetaPosterPending = topMovies()
    .catch(() => [])
    .then((metas) => {
      const posters = metas
        .map((m) => m.poster)
        .filter((p): p is string => !!p)
        .slice(0, 24);
      cinemetaPosterPending = null;
      if (posters.length > 0) cinemetaPosterCache = posters;
      else askAgainAt = Date.now() + ASK_AGAIN_AFTER_MS;
      return posters;
    });
  return cinemetaPosterPending;
}
