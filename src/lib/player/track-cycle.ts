import type { TrackInfo } from "./bridge";

export const SUB_FONT_SIZE_MIN = 16;
export const SUB_FONT_SIZE_MAX = 120;
const SUB_FONT_SIZE_STEP = 2;

/** The audio track after (or before) the selected one, wrapping around. Null when there is nothing to switch to. */
export function nextAudioTrack(
  tracks: readonly TrackInfo[],
  direction: 1 | -1 = 1,
): TrackInfo | null {
  if (tracks.length < 2) return null;
  const current = tracks.findIndex((track) => track.selected);
  // With none selected, forward lands on the first track and backward on the last.
  const from = current === -1 ? (direction === 1 ? -1 : 0) : current;
  return tracks[(from + direction + tracks.length) % tracks.length];
}

export function trackDisplayName(track: TrackInfo): string {
  return track.title || track.label || track.lang || track.id;
}

export function stepSubFontSize(current: number, direction: 1 | -1): number {
  const base = Number.isFinite(current) ? current : SUB_FONT_SIZE_MIN;
  const next = base + direction * SUB_FONT_SIZE_STEP;
  return Math.min(SUB_FONT_SIZE_MAX, Math.max(SUB_FONT_SIZE_MIN, next));
}
