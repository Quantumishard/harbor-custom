import { useEffect, useState } from "react";
import { meta as fetchMeta } from "@/lib/cinemeta";
import { recentFailures } from "@/lib/recent-failures";
import { createRequestScheduler } from "@/lib/request-scheduler";

type Kind = "movie" | "series";
/** Undefined until Cinemeta has answered, null when it has no rating or did not answer. */
type Rating = string | null | undefined;

/** Cards keep a place for the rating while they wait, but not longer than this. */
const PATIENCE_MS = 5000;

const cache = new Map<string, string | null>();
/** Titles whose null in the cache is a failed answer, and those that failed a moment ago. */
const unread = new Set<string>();
const failures = recentFailures();
const inflight = new Map<string, Promise<void>>();
const subs = new Map<string, Set<() => void>>();
const requests = createRequestScheduler({ concurrency: 3 });

export function cinemetaRatingCached(imdbId: string | undefined): Rating {
  return imdbId ? cache.get(imdbId) : undefined;
}

function answer(imdbId: string, rating: string | null): void {
  cache.set(imdbId, rating);
  for (const fn of subs.get(imdbId) ?? []) fn();
}

export function cinemetaRatingPrefetch(imdbId: string, kind: Kind): void {
  if (!imdbId.startsWith("tt") || inflight.has(imdbId)) return;
  if (cache.has(imdbId) && (!unread.has(imdbId) || failures.has(imdbId))) return;
  const patience = setTimeout(() => answer(imdbId, null), PATIENCE_MS);
  const p = requests
    .schedule(imdbId, () => fetchMeta(kind, imdbId))
    .catch(() => null)
    .then((m) => {
      clearTimeout(patience);
      inflight.delete(imdbId);
      if (m) unread.delete(imdbId);
      else {
        unread.add(imdbId);
        failures.add(imdbId);
      }
      answer(imdbId, m?.imdbRating || null);
    });
  inflight.set(imdbId, p);
}

export function useCinemetaRating(imdbId: string | undefined): Rating {
  const [v, setV] = useState<Rating>(() => cinemetaRatingCached(imdbId));
  useEffect(() => {
    setV(cinemetaRatingCached(imdbId));
    if (!imdbId) return;
    const fn = () => setV(cinemetaRatingCached(imdbId));
    const listeners = subs.get(imdbId) ?? new Set<() => void>();
    listeners.add(fn);
    subs.set(imdbId, listeners);
    return () => {
      listeners.delete(fn);
      if (listeners.size === 0) subs.delete(imdbId);
    };
  }, [imdbId]);
  return v;
}
