import assert from "node:assert/strict";
import test from "node:test";
import { playedThroughGap } from "../src/views/player/hooks/use-wake-reconnect.ts";

test("a player that went on while the app was held up is not reconnected", () => {
  assert.equal(playedThroughGap(48_000, 1900, 1947), true);
  assert.equal(playedThroughGap(60_000, 100, 219, 2), true);
});

test("a player that stood still through the gap is reconnected", () => {
  assert.equal(playedThroughGap(3_600_000, 1900, 1901.5), false);
  assert.equal(playedThroughGap(3_600_000, 0, 20), false);
  assert.equal(playedThroughGap(40_000, 1900, 1900), false);
});
