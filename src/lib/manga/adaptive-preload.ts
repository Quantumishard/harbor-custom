export type PreloadSignals = {
  secondsPerPage: number | null;
  secondsPerFetch: number | null;
  deviceMemoryGiB?: number;
  saveData?: boolean;
  effectiveType?: string;
  averageImageBytes?: number;
};

/** Conservative starting point, then cover the expected fetch/reading gap.
 * Never let speculative requests fill the entire 64 MiB reader image cache. */
export function adaptivePreloadPlan(s: PreloadSignals): {
  pages: number;
  leadPages: number;
  maxBytes: number;
} {
  const speed = Math.max(0.4, Math.min(60, s.secondsPerPage ?? 8));
  const fetch = Math.max(0.1, Math.min(30, s.secondsPerFetch ?? 1.5));
  const constrained =
    s.saveData ||
    s.effectiveType === "slow-2g" ||
    s.effectiveType === "2g" ||
    (s.deviceMemoryGiB !== undefined && s.deviceMemoryGiB <= 4);
  const max = constrained ? 3 : s.deviceMemoryGiB !== undefined && s.deviceMemoryGiB <= 8 ? 6 : 12;
  const maxBytes = (constrained ? 12 : 32) * 1024 * 1024;
  const byteCap = Math.max(
    1,
    Math.floor(maxBytes / Math.max(1, s.averageImageBytes ?? 1024 * 1024)),
  );
  const pages = Math.max(
    1,
    Math.min(max, byteCap, Math.max(3, Math.ceil(24 / speed), Math.ceil((fetch * 3) / speed))),
  );
  const leadPages = Math.max(3, Math.min(20, Math.ceil((fetch * pages + 4) / speed) + 2));
  return { pages, leadPages, maxBytes };
}

/** Ignore chapter jumps, scrubbing and time spent away from the reader. */
export class ReadingPace {
  private last: { page: number; at: number } | null = null;
  private average: number | null = null;

  sample(page: number, at: number, visible = true) {
    const prior = this.last;
    this.last = visible ? { page, at } : null;
    if (!visible || !prior) return this.average;
    const distance = page - prior.page;
    const elapsed = (at - prior.at) / 1000;
    if (distance > 0 && distance <= 2 && elapsed >= 0.15 && elapsed <= 60) {
      const seconds = elapsed / distance;
      this.average = this.average === null ? seconds : this.average * 0.7 + seconds * 0.3;
    }
    return this.average;
  }

  resetPosition() {
    this.last = null;
  }
}

/** On webtoons, a page can cover twenty screens. Warm a bounded span of
 * artwork rather than treating every source image as one reading turn. */
export function stripPreloadCount(
  aspects: readonly number[],
  pageBudget: number,
  viewportAspect: number,
): number {
  const target = Math.max(1, viewportAspect) * 3;
  let extent = 0,
    count = 0;
  for (const aspect of aspects.slice(0, pageBudget)) {
    extent += aspect > 0 ? aspect : 1.5;
    count++;
    if (extent >= target) break;
  }
  return count;
}
