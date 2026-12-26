/** Pixels left to scroll toward the end of a row. Right-to-left rows count scrollLeft down from zero. */
export function bpTrackRemaining(track: HTMLElement): number {
  return track.scrollWidth - Math.abs(track.scrollLeft) - track.clientWidth;
}

/** The scrollLeft that puts a cell just inside the row's starting edge. */
export function bpTrackParkLeft(
  scrollLeft: number,
  track: { left: number; right: number },
  cell: { left: number; right: number },
  rtl: boolean,
): number {
  if (rtl) return Math.min(0, scrollLeft + (cell.right - track.right) + 24);
  return Math.max(0, scrollLeft + (cell.left - track.left) - 24);
}
