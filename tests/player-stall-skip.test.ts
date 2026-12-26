// @ts-expect-error Node test types are intentionally outside the browser-only tsconfig.
import assert from "node:assert/strict";
// @ts-expect-error Node test types are intentionally outside the browser-only tsconfig.
import test from "node:test";
import { hasPlaybackStartedForStallCheck } from "../src/lib/player/stall-wait.ts";

test("paused playback is not treated as a stalled stream", () => {
  assert.equal(
    hasPlaybackStartedForStallCheck({
      status: "paused",
      positionSec: 0,
      durationSec: 0,
      firstFrameReady: false,
    }),
    true,
  );
});

test("an opened file or a drawn frame counts as playback before the clock advances", () => {
  const nothing = { status: "loading", positionSec: 0, durationSec: 0, firstFrameReady: false };
  assert.equal(hasPlaybackStartedForStallCheck({ ...nothing, durationSec: 60 }), true);
  assert.equal(hasPlaybackStartedForStallCheck({ ...nothing, firstFrameReady: true }), true);
});

test("a source with no playback evidence remains eligible for stall skipping", () => {
  assert.equal(
    hasPlaybackStartedForStallCheck({
      status: "playing",
      positionSec: 0,
      durationSec: 0,
      firstFrameReady: false,
    }),
    false,
  );
});
