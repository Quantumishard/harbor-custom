import { nearestBestHeight } from "./model";

export type ChapterSample = { height: number; color: boolean };

/** A small set of source pages estimates a stable monochrome model. Color
 * pages always use Fast; a color cover must not pick a MangaJaNai height. */
export function planChapterBestHeight(samples: readonly ChapterSample[]): number | null {
  const heights = samples
    .filter((s) => !s.color && Number.isFinite(s.height) && s.height > 0)
    .map((s) => s.height)
    .sort((a, b) => a - b);
  if (!heights.length) return null;
  const middle = Math.floor(heights.length / 2);
  const representative =
    heights.length % 2 ? heights[middle] : (heights[middle - 1] + heights[middle]) / 2;
  return nearestBestHeight(representative);
}

/** Chapter-scoped plans prevent late work from the previous chapter from
 * changing the active chapter's model selection. */
export class ChapterModelPlans {
  private plans = new Map<string, number>();
  private active: string | null = null;
  private fallback: number | null = null;

  activate(key: string) {
    this.active = key;
    this.fallback = null;
  }

  remember(key: string, height: number): number {
    const existing = this.plans.get(key);
    const chosen = existing ?? height;
    this.plans.delete(key);
    this.plans.set(key, chosen);
    while (this.plans.size > 32) {
      const oldest = this.plans.keys().next().value;
      if (oldest === undefined) break;
      this.plans.delete(oldest);
    }
    return chosen;
  }

  height(pageHeight: number, key = this.active): number {
    const height = nearestBestHeight(pageHeight);
    if (key !== null) return this.remember(key, height);
    return (this.fallback ??= height);
  }

  preferred(): number | null {
    return this.active === null ? this.fallback : (this.plans.get(this.active) ?? null);
  }
}
