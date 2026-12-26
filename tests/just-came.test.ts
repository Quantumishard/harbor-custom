import assert from "node:assert/strict";
import test from "node:test";
import { hasSeenSome } from "../src/lib/player/just-came.ts";

test("who comes while something plays has seen of it what they were there for", () => {
  assert.equal(hasSeenSome(640, 643, 2_700), false);
  assert.equal(hasSeenSome(640, 660, 2_700), true);
  assert.equal(hasSeenSome(640, 100, 2_700), true, "going back is watching too");
  assert.equal(hasSeenSome(640, 660, 0), true, "its length is not known yet");
});

test("a player that has stopped shows nothing any more", () => {
  assert.equal(hasSeenSome(640, 0, 2_700), false);
});

test("the credits alone are not worth keeping, but starting again is", () => {
  assert.equal(hasSeenSome(2_800, 2_900, 2_700), false);
  assert.equal(hasSeenSome(2_800, 100, 2_700), true);
});
