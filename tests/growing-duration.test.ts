import test from "node:test";
import assert from "node:assert/strict";
import { newDurationGuard, progressDuration } from "../src/lib/player/growing-duration.ts";

test("a normal file keeps its reported length", () => {
  const guard = newDurationGuard();
  assert.equal(progressDuration(guard, 2400, 2700, false, 0), 2400);
  assert.equal(progressDuration(guard, 2402, 2700, false, 1000), 2402);
});

test("a length that grows while watching never makes minute three look finished", () => {
  for (const runtime of [2700, 0]) {
    const guard = newDurationGuard();
    let length = 0;
    for (let at = 0; at <= 180; at += 10)
      length = progressDuration(guard, at + 20, runtime, false, at * 1000);
    assert.ok(180 / length < 0.6, String(length));
    // The connection dropping there is not the end of the episode either.
    length = progressDuration(guard, 200, runtime, true, 181_000);
    assert.ok(180 / length < 0.6, String(length));
  }
});

test("the real length counts once it stops growing or playback reaches its end", () => {
  const settled = newDurationGuard();
  progressDuration(settled, 60, 2700, false, 0);
  progressDuration(settled, 2650, 2700, false, 1000);
  assert.equal(progressDuration(settled, 2650, 2700, false, 30_000), 2700);
  assert.equal(progressDuration(settled, 2650, 2700, false, 62_000), 2650);
  const ended = newDurationGuard();
  progressDuration(ended, 60, 0, false, 0);
  assert.equal(progressDuration(ended, 2650, 0, true, 1000), 2650);
});
