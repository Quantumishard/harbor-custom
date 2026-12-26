/** A request from the heatmap to bring one episode into view in the episode list below it. */
export type HeatmapJump = { season: number; episode: number; nonce: number };

/** How long a jump waits for its row to appear before it is dropped. */
export const HEATMAP_JUMP_EXPIRY_MS = 2500;

/** The list rows and cards carry the IMDb coordinate the heatmap clicks on. */
export function heatmapTargetSelector(season: number, episode: number): string {
  return `[data-heatmap-season="${Number(season)}"][data-heatmap-episode="${Number(episode)}"]`;
}

/**
 * Scrolls to the row inside `root`. The lookup is scoped to the list that handled the jump, so a
 * detail page that is still alive in the background is never reached.
 */
export function scrollToHeatmapEpisode(
  root: ParentNode | null,
  season: number,
  episode: number,
): boolean {
  const target = root?.querySelector<HTMLElement>(heatmapTargetSelector(season, episode));
  if (!target) return false;
  target.scrollIntoView({ behavior: "smooth", block: "center" });
  return true;
}
