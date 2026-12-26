import type { TrackInfo } from "../bridge";

// Clock updates also sample native tracks (some TVs omit track change events).
// The player uses array identity to distinguish track changes from clock ticks.
export function trackSnapshot(previous: TrackInfo[], next: TrackInfo[]): TrackInfo[] {
  if (previous.length !== next.length) return next;
  for (let i = 0; i < next.length; i++) {
    const a = previous[i]!;
    const b = next[i]!;
    if (a === b) continue;
    const keys = Object.keys(b) as (keyof TrackInfo)[];
    if (Object.keys(a).length !== keys.length) return next;
    for (const key of keys) {
      if (!Object.prototype.hasOwnProperty.call(a, key) || !Object.is(a[key], b[key])) return next;
    }
  }
  return previous;
}
