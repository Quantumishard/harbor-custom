/** Harbor's own rule for "too short to be the real video" sits below this. */
const REAL_END_SEC = 600;
const STABLE_MS = 60_000;
const GROWTH_SEC = 5;

export type DurationGuard = { longest: number; grewAt: number };

export const newDurationGuard = (): DurationGuard => ({ longest: 0, grewAt: 0 });

/**
 * A stream that is still being generated reports the length made so far, so two minutes in it
 * looks almost finished. While the length keeps growing, measure progress against the title's
 * runtime instead, or against a length that can never read as finished when none is known.
 */
export function progressDuration(
  guard: DurationGuard,
  durationSec: number,
  runtimeSec: number,
  ended: boolean,
  now: number,
): number {
  if (!Number.isFinite(durationSec) || durationSec <= 0) return durationSec;
  if (guard.longest > 0 && durationSec > guard.longest + GROWTH_SEC) guard.grewAt = now;
  guard.longest = Math.max(guard.longest, durationSec);
  if (!guard.grewAt) return durationSec;
  const complete = durationSec >= (runtimeSec > 0 ? runtimeSec * 0.6 : REAL_END_SEC);
  if (complete && (ended || now - guard.grewAt >= STABLE_MS)) return durationSec;
  return Math.max(durationSec, runtimeSec > 0 ? runtimeSec : durationSec * 2);
}

/** When the answer above can next change without a new length being reported. */
export function durationSettlesIn(guard: DurationGuard, now: number): number | null {
  if (!guard.grewAt) return null;
  const left = guard.grewAt + STABLE_MS - now;
  return left > 0 ? left : null;
}
