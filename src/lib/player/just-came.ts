import { useEffect, useRef, useState } from "react";
import { getPlaybackPosition, subscribePlaybackClock } from "./playback-clock";

const MIN_SEEN_SEC = 6;

/** Whether somebody who came at `from` has seen some of it, and not only what follows its `end`. */
export function hasSeenSome(from: number, position: number, end: number): boolean {
  if (position < MIN_SEEN_SEC || Math.abs(position - from) < MIN_SEEN_SEC) return false;
  return end <= 0 || Math.min(from, position) < end;
}

/**
 * Somebody else can be opened while something plays. It goes on for them, but what was seen before
 * is not theirs: true until they have seen some of it themselves. `end` is where it counts as
 * watched, in seconds, or 0 while its length is not known.
 */
export function useJustCame(
  source: string,
  viewer: string | null | undefined,
  end: number,
): boolean {
  const viewing = useRef({ source, viewer, from: null as number | null });
  const [, redraw] = useState(0);
  if (viewing.current.source !== source) viewing.current = { source, viewer, from: null };
  else if (viewing.current.viewer !== viewer)
    viewing.current = { source, viewer, from: getPlaybackPosition() };
  const { from } = viewing.current;

  useEffect(() => {
    if (from == null) return;
    return subscribePlaybackClock(() => {
      const came = viewing.current;
      if (came.from == null) return;
      const position = getPlaybackPosition();
      // The clock stands at 0 while it loads, and begins at the place of the one before.
      came.from ||= position;
      if (!hasSeenSome(came.from, position, end)) return;
      came.from = null;
      redraw((count) => count + 1);
    });
  }, [from, end]);

  return from != null;
}
