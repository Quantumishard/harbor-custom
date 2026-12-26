import { getPlaybackRevision, recentlyPlayed } from "@/lib/playback-history";
import type { Meta } from "@/lib/cinemeta";
import { isTitleWatched, type WatchedLookup } from "@/lib/watched-title";

/** Same watched-title matching as the featured hero and catalog rows. */
export function filterUnwatchedRecommendations(
  items: Meta[],
  hideWatched: boolean,
  lookup: WatchedLookup,
): Meta[] {
  if (!hideWatched) return items;
  return items.filter((item) => !isTitleWatched(item, lookup));
}

export function createRecommendationSnapshot(
  items: Meta[],
  hideWatched: boolean,
  lookup: WatchedLookup,
) {
  // Position saves advance the revision every few seconds. React only needs
  // a new snapshot if the ordered list of visible cards actually changed.
  if (!hideWatched || items.length === 0) return () => items;
  let revision = -1;
  let visible = items;
  return () => {
    const current = getPlaybackRevision();
    if (current === revision) return visible;
    const next = filterUnwatchedRecommendations(items, true, {
      ...lookup,
      localWatched: recentlyPlayed(),
    });
    if (next.length !== visible.length || next.some((item, index) => item !== visible[index])) {
      visible = next;
    }
    revision = current;
    return visible;
  };
}
