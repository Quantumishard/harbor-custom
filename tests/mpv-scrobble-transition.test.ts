import assert from "node:assert/strict";
import test from "node:test";
import { mpvBridgeHarness } from "./helpers/mpv-bridge-harness.ts";

test("late outgoing mpv telemetry cannot become incoming episode progress", async () => {
  const h = mpvBridgeHarness();
  await h.bridge.load({ url: "first.mkv" });
  h.emit("path", "first.mkv");
  h.emitEvent({ event: "file-loaded" });
  h.emit("duration", 200);
  h.emit("time-pos", 178);
  await h.bridge.load({ url: "second.mkv" });
  h.emit("time-pos", 178.6);
  h.emit("duration", 200);
  h.emit("pause", false);
  h.emit("eof-reached", true);
  h.emitEvent({ event: "playback-restart" });
  assert.equal(h.snapshot().firstFrameReady, false);
  assert.equal(h.snapshot().positionSec, 0);
  assert.equal(h.snapshot().durationSec, 0);
  assert.equal(h.snapshot().status, "loading");
  h.emitEvent({ event: "end-file", reason: "stop" });
  h.emit("path", "second.mkv");
  h.emitEvent({ event: "file-loaded" });
  h.emit("duration", 200);
  h.emitEvent({ event: "playback-restart" });
  assert.equal(h.snapshot().positionSec, 0);
  assert.equal(h.snapshot().durationSec, 200);
  h.emit("time-pos", 0.4);
  assert.equal(h.snapshot().positionSec, 0.4);
  await h.bridge.destroy();
});

test("same-path reload rejects previous clock and accepts new resume after file-loaded", async () => {
  const h = mpvBridgeHarness();
  await h.bridge.load({ url: "same.mkv" });
  h.emit("path", "same.mkv");
  h.emitEvent({ event: "file-loaded" });
  h.emit("duration", 1000);
  h.emit("time-pos", 890);
  await h.bridge.load({ url: "same.mkv", startAtSec: 300 });
  h.emit("path", "same.mkv");
  h.emit("time-pos", 891);
  assert.equal(h.snapshot().positionSec, 0);
  h.emitEvent({ event: "file-loaded" });
  h.emit("duration", 1000);
  h.emit("time-pos", 300);
  h.emitEvent({ event: "playback-restart" });
  assert.equal(h.snapshot().positionSec, 300);
  h.emit("time-pos", 999);
  h.emitEvent({ event: "end-file", reason: "eof" });
  assert.equal(
    h.snapshot().status,
    "ended",
    "a real EOF after the new file loaded is not a stale stop",
  );
  await h.bridge.destroy();
});
