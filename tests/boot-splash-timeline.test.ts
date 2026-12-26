import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  ARRIVAL_END_MS,
  ARRIVAL_MS,
  BACKDROP_FADE_MS,
  BOAT_TINTS,
  FLIGHT_MS,
  FOLD_MS,
  LAND_MS,
  ROCK_CYCLE_MS,
  ROCK_KEYFRAMES,
  SETTLE_MS,
  WORD_TINTS,
  arrivalKeyframes,
  pose,
  type LockupLayout,
} from "../src/lib/boot-splash/timeline.ts";

const L: LockupLayout = { markW: 96, gap: 4.8, wordW: 300 };
const total = L.markW + L.gap + L.wordW;
const at = (frame: number) => (frame * ARRIVAL_MS) / 74;
const near = (actual: number, expected: number, what: string) =>
  assert.ok(Math.abs(actual - expected) < 1e-6, `${what}: ${actual} != ${expected}`);

// The team's logo animation, which Big Picture's intro plays. The sail-in replays its arrival:
// every copy starts on the frame its Lottie layer starts, in that layer's color (ink is white).
type LottieLayer = { nm: string; st: number; refId?: string; shapes?: unknown[] };
type Lottie = { layers: LottieLayer[]; assets: { id: string; layers: LottieLayer[] }[] };
const lottie = JSON.parse(
  readFileSync(new URL("../src/assets/harbor-lottie.json", import.meta.url), "utf8"),
) as Lottie;
const hex = (channel: number) => {
  const byte = Math.round(channel * 255);
  return byte.toString(16).padStart(2, "0");
};
function fillOf(node: unknown): string | undefined {
  if (!node || typeof node !== "object") return undefined;
  const fill = node as { ty?: string; c?: { k?: unknown } };
  if (fill.ty === "fl" && Array.isArray(fill.c?.k)) {
    return `#${(fill.c.k as number[]).slice(0, 3).map(hex).join("")}`;
  }
  for (const child of Object.values(node)) {
    const found = fillOf(child);
    if (found) return found;
  }
  return undefined;
}
const comp = (id: string | undefined) => lottie.assets.find((asset) => asset.id === id);
const lottieBoats = new Map(
  lottie.layers
    .filter((layer) => /boat/i.test(layer.nm))
    .map((layer) => [fillOf(comp(layer.refId)?.layers), layer.st] as const),
);
const lottieWords = new Map(
  (comp(lottie.layers.find((layer) => layer.nm === "Text")?.refId)?.layers ?? []).map(
    (layer) => [fillOf(layer.shapes), layer.st] as const,
  ),
);
function lottieStarts(starts: Map<string | undefined, number>, tints: readonly (string | null)[]) {
  assert.equal(starts.size, tints.length, "one copy per Lottie layer");
  return tints.map((tint) => {
    const start = starts.get(tint ?? "#ffffff");
    assert.ok(start !== undefined, `a Lottie layer in ${tint ?? "white"}`);
    return start;
  });
}

test("pose at frame 0 shows nothing", () => {
  const p = pose(0, L);
  for (const [i, mark] of p.marks.entries()) near(mark.opacity, 0, `boat ${i}`);
  near(p.words[7].opacity, 0, "ink word");
  // A tinted word may already be at its 20%, but it sits wholly left of the reveal edge.
  for (const word of p.words.filter((w) => w.opacity > 0)) {
    assert.ok(word.x + L.wordW <= p.edge, "a visible tinted word must be clipped away");
  }
});

test("ink boat rests at frame 75", () => {
  const ink = pose(at(75), L).marks[5];
  near(ink.x, 0, "x");
  near(ink.y, 0, "y");
  near(ink.scale, 1, "scale");
  near(ink.opacity, 1, "opacity");
});

test("ink word rests at frame 74", () => {
  const ink = pose(at(74), L).words[7];
  near(ink.x, 0, "x");
  near(ink.opacity, 1, "opacity");
});

test("the ink word fades in over frames 40 to 60", () => {
  const ink = (frame: number) => pose(at(frame), L).words[7].opacity;
  near(ink(40), 0, "at 40");
  near(ink(50), 0.5, "at 50");
  near(ink(60), 1, "at 60");
});

test("tinted copies are gone at frame 76", () => {
  const p = pose(at(76), L);
  for (let i = 0; i < 5; i++) near(p.marks[i].opacity, 0, `tinted boat ${i}`);
  for (let i = 0; i < 7; i++) near(p.words[i].opacity, 0, `tinted word ${i}`);
});

test("boats start at the Lottie offsets", () => {
  const starts = lottieStarts(lottieBoats, BOAT_TINTS);
  for (const [i, start] of starts.entries()) {
    const boat = pose(at(start), L).marks[i];
    near(boat.x, 0.4 * total, `boat ${i} x`);
    near(boat.y, 0.036 * total, `boat ${i} y`);
    near(boat.scale, 1.66, `boat ${i} scale`);
    // ...and it is on its way one frame later, so a later start would be caught too.
    assert.ok(
      pose(at(start + 1), L).marks[i].x < 0.4 * total - 1e-6,
      `boat ${i} moves after ${start}`,
    );
  }
});

test("words start at the Lottie offsets", () => {
  const starts = lottieStarts(lottieWords, WORD_TINTS);
  for (const [i, start] of starts.entries()) {
    near(pose(at(start), L).words[i].x, -0.352 * total, `word ${i} x`);
    assert.ok(
      pose(at(start + 1), L).words[i].x > -0.352 * total + 1e-6,
      `word ${i} moves after ${start}`,
    );
  }
});

test("tinted boats and words keep the Lottie's strength", () => {
  const p = pose(at(40), L);
  for (let i = 0; i < 5; i++) near(p.marks[i].opacity, 0.1, `tinted boat ${i}`);
  for (let i = 0; i < 7; i++) near(p.words[i].opacity, 0.2, `tinted word ${i}`);
});

test("edge follows the leading boat", () => {
  for (const frame of [0, 12, 30, 59, 61]) {
    const p = pose(at(frame), L);
    const lead = p.marks[0];
    near(p.edge, Math.max(0, lead.x + (L.markW / 2) * (lead.scale - 1)), `edge at ${frame}`);
  }
});

test("the sail-in plays the Lottie's arrival a little over twice as fast, in 1.13 s", () => {
  // The numbers the pull request states as the cost: frames 0 to 74 of the team's animation.
  const lottieMs = (74 / lottie.fr) * 1000;
  const speed = lottieMs / ARRIVAL_MS;
  assert.ok(speed > 2.2 && speed < 2.3, `${speed} times`);
  assert.ok(ARRIVAL_END_MS > 1125 && ARRIVAL_END_MS < 1135, `${ARRIVAL_END_MS} ms`);
});

test("the arrival ends when the last trails are gone", () => {
  near(ARRIVAL_END_MS, at(76), "end");
});

test("keyframes only move transform and opacity", () => {
  const frames = arrivalKeyframes(L);
  const all = [...frames.marks.flat(), ...frames.clip, ...frames.words.flat(), ...ROCK_KEYFRAMES];
  assert.equal(frames.marks.length, 6);
  assert.equal(frames.words.length, 8);
  for (const keyframe of all) {
    for (const key of Object.keys(keyframe)) {
      assert.ok(["offset", "transform", "opacity"].includes(key), `unexpected property ${key}`);
    }
  }
  for (const track of [...frames.marks, frames.clip, ...frames.words, ROCK_KEYFRAMES]) {
    assert.equal(track[0].offset, 0);
    assert.equal(track.at(-1)!.offset, 1);
    for (let i = 1; i < track.length; i++) assert.ok(track[i].offset > track[i - 1].offset);
  }
});

test("keyframes end at the resting lockup", () => {
  const frames = arrivalKeyframes(L);
  const inkMark = frames.marks[5].at(-1)!;
  assert.match(inkMark.transform, /^translate\(0px, 0px\) scale\(1\)$/);
  assert.equal(inkMark.opacity, 1);
  assert.equal(frames.clip.at(-1)!.transform, "translateX(0px)");
  assert.equal(frames.words[7].at(-1)!.transform, "translateX(0px)");
});

test("rock cycle returns to rest", () => {
  assert.deepEqual(ROCK_KEYFRAMES[0], { ...ROCK_KEYFRAMES.at(-1)!, offset: 0 });
  assert.equal(ROCK_KEYFRAMES[0].transform, "translateY(0px) rotate(0deg)");
});

test("the rock is gentle: at most 3 degrees and 6 px down, once a second", () => {
  const poses = ROCK_KEYFRAMES.map((frame) => {
    const [, down, turn] = /^translateY\((-?[\d.]+)px\) rotate\((-?[\d.]+)deg\)$/.exec(
      frame.transform,
    )!;
    return { down: Number(down), turn: Number(turn) };
  });
  near(Math.max(...poses.map((p) => p.down)), 5.76, "deepest");
  near(Math.min(...poses.map((p) => p.turn)), -3, "furthest turn");
  assert.ok(poses.every((p) => p.down >= 0 && p.turn <= 0));
  assert.equal(ROCK_CYCLE_MS, 1000);
});

test("the sail-in has a keyframe at least every 18 ms, so it never steps", () => {
  const frames = arrivalKeyframes(L).marks[0];
  const apart = ARRIVAL_END_MS / (frames.length - 1);
  assert.ok(apart <= 18, `${apart} ms apart`);
});

test("the dock keeps the times the pull request states", () => {
  // A skip folds the rest into 150 ms; the flight takes 520 ms and settles for 180 ms; the copy
  // fades for 90 ms once it has landed; the backdrop fades like today's splash, in 280 ms.
  assert.deepEqual(
    { FOLD_MS, FLIGHT_MS, SETTLE_MS, LAND_MS, BACKDROP_FADE_MS },
    { FOLD_MS: 150, FLIGHT_MS: 520, SETTLE_MS: 180, LAND_MS: 90, BACKDROP_FADE_MS: 280 },
  );
});
