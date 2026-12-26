type RuntimeEpisode = {
  seasonNumber: number;
  episodeNumber: number;
  runtime: number | null | undefined;
};

/** Runtimes of one title, keyed by `season:episode`. Newest scope last. */
const runtimesByScope = new Map<string, Map<string, number>>();
const listenersByScope = new Map<string, Set<() => void>>();
const MAX_SCOPES = 24;

const coordinate = (season: number, episode: number) => `${season}:${episode}`;

/**
 * The single in-memory runtime cache for the episode heatmap. The episode list
 * and the heatmap's own TMDB lookups both write here, so either one reuses
 * what the other already loaded. Only the most recent titles are kept.
 */
export function rememberRenderedEpisodeRuntimes(
  scope: string,
  episodes: readonly RuntimeEpisode[],
): void {
  let runtimes = runtimesByScope.get(scope);
  if (runtimes) {
    runtimesByScope.delete(scope);
  } else {
    runtimes = new Map();
  }
  runtimesByScope.set(scope, runtimes);
  while (runtimesByScope.size > MAX_SCOPES) {
    runtimesByScope.delete(runtimesByScope.keys().next().value!);
  }
  let changed = false;
  for (const episode of episodes) {
    if (!episode.runtime || episode.runtime <= 0) continue;
    const key = coordinate(episode.seasonNumber, episode.episodeNumber);
    if (runtimes.get(key) === episode.runtime) continue;
    runtimes.set(key, episode.runtime);
    changed = true;
  }
  if (changed) listenersByScope.get(scope)?.forEach((listener) => listener());
}

export function renderedEpisodeRuntime(
  scope: string,
  season: number,
  episode: number,
): number | null {
  return runtimesByScope.get(scope)?.get(coordinate(season, episode)) ?? null;
}

/** Whether any runtime of this season is already known, so it need not be fetched again. */
export function hasRenderedSeasonRuntimes(scope: string, season: number): boolean {
  const runtimes = runtimesByScope.get(scope);
  if (!runtimes) return false;
  const prefix = `${season}:`;
  for (const key of runtimes.keys()) if (key.startsWith(prefix)) return true;
  return false;
}

export function subscribeRenderedEpisodeRuntimes(scope: string, listener: () => void): () => void {
  const listeners = listenersByScope.get(scope) ?? new Set<() => void>();
  listenersByScope.set(scope, listeners);
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) listenersByScope.delete(scope);
  };
}
