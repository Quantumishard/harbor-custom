/**
 * The sail-in of the desktop boot splash: the choreography of the team's logo animation
 * (`src/assets/harbor-lottie.json`, frames 0 to 74 at 30 fps) played in ARRIVAL_MS.
 * Frame numbers below are the Lottie's. Five tinted boats and seven tinted words trail
 * the ink boat and the ink word; the word shows only right of the leading boat's edge.
 */

export const ARRIVAL_MS = 1100;
/** The last tinted copies are gone at frame 76. */
export const ARRIVAL_END_MS = (76 * ARRIVAL_MS) / 74;
export const FOLD_MS = 150;
/** Home is ready during the sail-in: what is left of it plays in this long, gentler than a skip. */
export const READY_FOLD_MS = 300;
export const FLIGHT_MS = 520;
export const FLIGHT_EASING = "cubic-bezier(0.65, 0, 0.35, 1)";
export const SETTLE_MS = 180;
export const LAND_MS = 90;
export const BACKDROP_FADE_MS = 280;
export const ROCK_CYCLE_MS = 1000;

/** The splash lockup is the expanded sidebar lockup (40 px mark, 44 px word) at 2.4 times. */
export const MARK_W = 96;
export const MARK_GAP = 4.8;

export type LockupLayout = { markW: number; gap: number; wordW: number };
export type CopyPose = { x: number; y: number; scale: number; opacity: number };
export type Keyframe = { offset: number; transform: string; opacity?: number };

const BOATS = [
  { tint: "#ff00ff", start: 0 },
  { tint: "#8200ff", start: 5 },
  { tint: "#0065ff", start: 10 },
  { tint: "#00efff", start: 15 },
  { tint: "#00ff33", start: 20 },
  { tint: null, start: 15 },
] as const;

const WORDS = [
  { tint: "#ff00ff", start: 0 },
  { tint: "#8200ff", start: 2 },
  { tint: "#0065ff", start: 4 },
  { tint: "#00efff", start: 6 },
  { tint: "#00ff33", start: 8 },
  { tint: "#f3ff00", start: 10 },
  { tint: "#ff0000", start: 12 },
  { tint: null, start: 14 },
] as const;

/** Tints of the trailing copies, in the order `pose()` returns them (ink last, as null). */
export const BOAT_TINTS: readonly (string | null)[] = BOATS.map((b) => b.tint);
export const WORD_TINTS: readonly (string | null)[] = WORDS.map((w) => w.tint);

function bezier(x1: number, y1: number, x2: number, y2: number): (x: number) => number {
  const cx = 3 * x1,
    bx = 3 * (x2 - x1) - cx,
    ax = 1 - cx - bx;
  const cy = 3 * y1,
    by = 3 * (y2 - y1) - cy,
    ay = 1 - cy - by;
  const sx = (t: number) => ((ax * t + bx) * t + cx) * t;
  const sy = (t: number) => ((ay * t + by) * t + cy) * t;
  const dx = (t: number) => (3 * ax * t + 2 * bx) * t + cx;
  return (x) => {
    if (x <= 0) return 0;
    if (x >= 1) return 1;
    let t = x;
    for (let i = 0; i < 8; i++) {
      const e = sx(t) - x;
      if (Math.abs(e) < 1e-7) break;
      const d = dx(t);
      if (Math.abs(d) < 1e-7) break;
      t -= e / d;
    }
    return sy(Math.min(1, Math.max(0, t)));
  };
}

const boatEase = bezier(0.333, 0, 0.667, 1);
const wordEase = bezier(0.333, 0, 0.348, 1);
const clamp = (v: number) => Math.min(1, Math.max(0, v));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

export function pose(
  tMs: number,
  layout: LockupLayout,
): { marks: CopyPose[]; words: CopyPose[]; edge: number } {
  const total = layout.markW + layout.gap + layout.wordW;
  const f = (tMs * 74) / ARRIVAL_MS;
  const fadeOut = 1 - clamp((f - 66) / 10);
  const marks = BOATS.map((b) => {
    const local = f - b.start;
    const e = boatEase(clamp(local / 60));
    const opacity = b.tint ? clamp(local / 10) * 0.1 * fadeOut : boatEase(clamp((local - 10) / 49));
    return {
      x: lerp(0.4 * total, 0, e),
      y: lerp(0.036 * total, 0, e),
      scale: lerp(1.66, 1, e),
      opacity,
    };
  });
  const lead = marks[0];
  const edge = Math.max(0, lead.x + (layout.markW / 2) * (lead.scale - 1));
  const words = WORDS.map((w) => {
    const local = f - w.start;
    const e = wordEase(clamp(local / 60));
    const opacity = w.tint ? (local >= 0 ? 0.2 * fadeOut : 0) : clamp((f - 40) / 20);
    return { x: lerp(-0.352 * total, 0, e), y: 0, scale: 1, opacity };
  });
  return { marks, words, edge };
}

const num = (v: number) => {
  const r = Math.round(v * 1000) / 1000;
  return Object.is(r, -0) ? 0 : r;
};

export function arrivalKeyframes(
  layout: LockupLayout,
  samples = 66,
): { marks: Keyframe[][]; clip: Keyframe[]; words: Keyframe[][] } {
  const marks: Keyframe[][] = BOATS.map(() => []);
  const words: Keyframe[][] = WORDS.map(() => []);
  const clip: Keyframe[] = [];
  for (let i = 0; i <= samples; i++) {
    const offset = i / samples;
    const p = pose(offset * ARRIVAL_END_MS, layout);
    p.marks.forEach((m, k) =>
      marks[k].push({
        offset,
        transform: `translate(${num(m.x)}px, ${num(m.y)}px) scale(${num(m.scale)})`,
        opacity: num(m.opacity),
      }),
    );
    clip.push({ offset, transform: `translateX(${num(p.edge)}px)` });
    p.words.forEach((w, k) =>
      words[k].push({
        offset,
        transform: `translateX(${num(w.x - p.edge)}px)`,
        opacity: num(w.opacity),
      }),
    );
  }
  return { marks, clip, words };
}

/** A slow rock at the Lottie's own pace: it tilts to −3° and dips a little, then back to rest. */
export function rockTransform(tMs: number): string {
  const swing = 1 - Math.cos((2 * Math.PI * tMs) / ROCK_CYCLE_MS);
  return `translateY(${num(0.03 * MARK_W * swing)}px) rotate(${num(-1.5 * swing)}deg)`;
}

export const ROCK_KEYFRAMES: Keyframe[] = Array.from({ length: 13 }, (_, i) => ({
  offset: i / 12,
  transform: rockTransform((i / 12) * ROCK_CYCLE_MS),
}));
