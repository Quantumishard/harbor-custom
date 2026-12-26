import { isStreamDead } from "@/lib/dead-streams";
import type { ScoredStream } from "@/lib/streams/types";

// Outlives the picker: it closes when the player opens and comes back when the source failed.
let last: { index: number; stream: ScoredStream } | null = null;

/** Where autoplay goes on in the list, or null when it is not known what was tried before. */
export function autoStart(attempt: number): number | null {
  if (attempt === 0) {
    last = null;
    return 0;
  }
  if (!last) return null;
  // A source marked dead has left the list, so the next one already stands in its place.
  return isStreamDead(last.stream) ? last.index : last.index + 1;
}

export function rememberAutoPick(index: number, stream: ScoredStream): void {
  last = { index, stream };
}
