// Presets offered by the pickers. Any value inside the range is accepted, so a
// step like 2s back / 5s forward for re-listening to a line is just as valid.
export const SEEK_STEP_OPTIONS = [1, 3, 5, 10, 15, 30, 60, 90] as const;

export const SEEK_STEP_MIN_SEC = 0.1;
export const SEEK_STEP_MAX_SEC = 600;

export function isSeekStepSeconds(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isFinite(value) &&
    value >= SEEK_STEP_MIN_SEC &&
    value <= SEEK_STEP_MAX_SEC
  );
}

export function sanitizeSeekStep(value: unknown, fallback: number): number {
  return isSeekStepSeconds(value) ? Math.round(value * 10) / 10 : fallback;
}

// Save video clip keeps whole seconds; mpv's back buffer bounds how far a clip can reach.
export const CLIP_LENGTH_MIN_SEC = 5;
export const CLIP_LENGTH_MAX_SEC = 120;
export const CLIP_LENGTH_PRESETS = [10, 20, 30, 60] as const;

export function sanitizeClipLength(value: unknown, fallback: number): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  const whole = Math.round(value);
  return whole >= CLIP_LENGTH_MIN_SEC && whole <= CLIP_LENGTH_MAX_SEC ? whole : fallback;
}

/** The next option up or down from `value`; a value between options moves to the neighbour on that side. */
export function nudgeStep(
  value: number,
  dir: 1 | -1,
  opts: readonly number[] = SEEK_STEP_OPTIONS,
): number {
  const next = dir > 0 ? opts.find((o) => o > value) : [...opts].reverse().find((o) => o < value);
  return next ?? (dir > 0 ? Math.max(value, opts[opts.length - 1]) : Math.min(value, opts[0]));
}

/** "2s", "0.5s". */
export function formatSeekStep(seconds: number): string {
  return `${Number(seconds.toFixed(1))}s`;
}

// Below 1x, so the Toggle slow speed shortcut always has somewhere to go.
export const HALF_SPEED_MIN = 0.1;
export const HALF_SPEED_MAX = 0.99;

export function sanitizeHalfSpeedRate(value: unknown, fallback: number): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  if (value < HALF_SPEED_MIN || value > HALF_SPEED_MAX) return fallback;
  return Math.round(value * 100) / 100;
}

/** The rate the Toggle slow speed shortcut switches to: back to normal from the
 *  slow speed, otherwise to the slow speed. */
export function slowSpeedToggleRate(rate: number, slow: number): number {
  return Math.abs(rate - slow) < 0.001 ? 1 : slow;
}

// The range Speed down and Speed up step within; the top is also the highest custom speed preset.
export const PLAYBACK_RATE_MIN = 0.25;
export const PLAYBACK_RATE_MAX = 4;

/** One Speed down (negative step) or Speed up press. A rate already outside
 *  the range (such as a slower slow speed) is never moved the other way. */
export function stepPlaybackRate(rate: number, step: number): number {
  const next = +(rate + step).toFixed(2);
  return step < 0
    ? Math.max(Math.min(PLAYBACK_RATE_MIN, rate), next)
    : Math.min(Math.max(PLAYBACK_RATE_MAX, rate), next);
}

export const SPEED_STEP_MIN = 0.01;
export const SPEED_STEP_MAX = 1;

export function sanitizeSpeedStep(value: unknown, fallback: number): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  if (value < SPEED_STEP_MIN || value > SPEED_STEP_MAX) return fallback;
  return Math.round(value * 100) / 100;
}
