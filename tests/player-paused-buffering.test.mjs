import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";
import { trackSnapshot } from "../src/lib/player/html5/track-snapshot.ts";
import { processorAudioTracks } from "../src/lib/devices/processing.ts";
import { mpvBridgeHarness } from "./helpers/mpv-bridge-harness.ts";

for (const paused of [true, false]) {
  test(`MPV recovery clears a stalled buffer while paused=${paused}`, async () => {
    const h = mpvBridgeHarness();
    await h.bridge.load({ url: "https://media.example/current.mkv" });
    h.emit("pause", paused);
    h.emit("paused-for-cache", true);
    assert.equal(h.snapshot().buffering, true);
    h.emitEvent({ event: "playback-restart" });
    assert.equal(h.snapshot().buffering, false);
    assert.equal(h.snapshot().status, paused ? "paused" : "playing");
    h.emit("paused-for-cache", true);
    assert.equal(h.snapshot().buffering, true, "a later stall is still reported");
    await h.bridge.destroy();
  });
}

test("MPV restart from another media path cannot clear the current stall", async () => {
  const h = mpvBridgeHarness();
  await h.bridge.load({ url: "https://media.example/current.mkv" });
  h.emit("path", "https://media.example/previous.mkv");
  h.emit("paused-for-cache", true);
  h.emitEvent({ event: "playback-restart" });
  assert.equal(h.snapshot().buffering, true);
  await h.bridge.destroy();
});

// Execute the bridge's actual snapshot callback with controlled media-element state.
function html5SnapshotHarness(syncRateFactor = 1, stream) {
  const source = readFileSync(
    new URL("../src/lib/player/html5/bridge.ts", import.meta.url),
    "utf8",
  );
  const ast = ts.createSourceFile("bridge.ts", source, ts.ScriptTarget.Latest, true);
  let refresh;
  function visit(node) {
    if (ts.isVariableDeclaration(node) && node.name.getText(ast) === "refreshSnapshot") {
      refresh = node.initializer.getText(ast);
    }
    ts.forEachChild(node, visit);
  }
  visit(ast);
  assert.ok(refresh);
  const video = {
    currentTime: 10,
    duration: 100,
    readyState: 0,
    paused: true,
    ended: false,
    muted: false,
    playbackRate: 1,
    videoWidth: 0,
    videoHeight: 0,
    error: null,
  };
  const snap = { firstFrameReady: false, audioTracks: [], subtitleTracks: [] };
  const run = new Function(
    "video",
    "snap",
    "syncRateFactor",
    "stream",
    "processorAudioTracks",
    "trackSnapshot",
    `
    const HTMLMediaElement = { HAVE_FUTURE_DATA: 3, HAVE_CURRENT_DATA: 2 };
    const probeAudio = () => {}, bufferedAhead = () => 0, readHlsAudioTracks = () => null;
    const readAudioTracks = () => [], readCustomSubtitleTracks = () => [];
    const markPlaybackTrace = () => {}, finishPlaybackTrace = () => {}, emit = () => {};
    const pendingVolume = 1, subDelaySec = 0, mapErrorCode = code => code;
    const processorSeek = stream?.seeking;
    const directRestore = undefined, pendingStart = null;
    let activeTraceId = null;
    return (${refresh});
  `,
  )(video, snap, syncRateFactor, stream, processorAudioTracks, trackSnapshot);
  return { video, snap, run };
}

test("MPV's sync nudge changes the real speed but never the speed the user set", async () => {
  const h = mpvBridgeHarness();
  await h.bridge.load({ url: "https://media.example/current.mkv" });
  const speeds = () =>
    h.commands
      .filter((c) => c.command === "mpv_set_property" && c.args.name === "speed")
      .map((c) => c.args.value);
  h.bridge.setSyncRateFactor(1.05);
  h.bridge.setRate(1.5);
  assert.equal(h.snapshot().rate, 1.5);
  assert.ok(Math.abs(speeds().at(-1) - 1.575) < 1e-9);
  h.bridge.setSyncRateFactor(1);
  assert.equal(speeds().at(-1), 1.5);
  assert.equal(h.snapshot().rate, 1.5);
  await h.bridge.destroy();
});

test("HTML5 exposes the selected source track instead of the muxed output", () => {
  const info = {
    audioIndex: 4,
    audio: [
      { index: 1, codec: "opus", channels: 2 },
      { index: 4, codec: "aac", channels: 6 },
    ],
  };
  const h = html5SnapshotHarness(1, { start: 0, info });
  h.run();
  assert.deepEqual(
    h.snap.audioTracks.map((t) => [t.id, t.selected]),
    [
      ["processor-audio-1", false],
      ["processor-audio-4", true],
    ],
  );
});

test("HTML5 clock updates preserve track references until the selected track changes", () => {
  const info = { audioIndex: 1, audio: [{ index: 1 }, { index: 2 }] };
  const h = html5SnapshotHarness(1, { start: 0, info });
  h.run();
  const { audioTracks, subtitleTracks } = h.snap;
  h.video.currentTime++;
  h.run();
  assert.equal(h.snap.positionSec, 11);
  assert.equal(h.snap.audioTracks, audioTracks);
  assert.equal(h.snap.subtitleTracks, subtitleTracks);
  info.audioIndex = 2;
  h.run();
  assert.notEqual(h.snap.audioTracks, audioTracks);
  assert.equal(h.snap.audioTracks[1].selected, true);
  assert.equal(audioTracks[1].selected, false);
});

test("HTML5 uses the film clock after a processor restart", () => {
  const h = html5SnapshotHarness(1, { start: 49, info: { duration: 134 } });
  Object.assign(h.video, { currentTime: 5, duration: 10 });
  h.run();
  assert.equal(h.snap.positionSec, 54);
  assert.equal(h.snap.durationSec, 134);
});
test("HTML5 shows the requested position and buffering while the processor prepares the seek", () => {
  const h = html5SnapshotHarness(1, {
    start: 49,
    info: { duration: 1800 },
    seeking: { target: 720, playing: true },
  });
  Object.assign(h.video, { currentTime: 5, duration: 10, readyState: 4, paused: true });
  h.run();
  assert.equal(h.snap.positionSec, 720);
  assert.equal(h.snap.buffering, true);
  assert.equal(h.snap.bufferedSec, 0);
  assert.equal(h.snap.status, "playing");
});
test("HTML5 reports the user's speed while the sync nudge runs", () => {
  const { video, snap, run } = html5SnapshotHarness(1.05);
  video.playbackRate = 1.575;
  run();
  assert.equal(snap.rate, 1.5);
});

test("HTML5 stays loading until a frame, then preserves paused state through a stall", () => {
  const h = html5SnapshotHarness();
  h.run();
  assert.equal(h.snap.status, "loading");
  Object.assign(h.video, { readyState: 4, videoWidth: 1920, videoHeight: 1080, paused: false });
  h.run();
  assert.equal(h.snap.status, "playing");
  assert.equal(h.snap.buffering, false);
  Object.assign(h.video, { readyState: 1, paused: true });
  h.run();
  assert.equal(h.snap.status, "paused");
  assert.equal(h.snap.buffering, true);
  h.video.readyState = 3;
  h.run();
  assert.equal(h.snap.status, "paused");
  assert.equal(h.snap.buffering, false);
});

test("HTML5 reports an active stall and does not buffer after playback ends", () => {
  const h = html5SnapshotHarness();
  Object.assign(h.video, { readyState: 2, videoWidth: 1920, paused: false });
  h.run();
  assert.equal(h.snap.status, "playing");
  assert.equal(h.snap.buffering, true);
  Object.assign(h.video, { readyState: 1, paused: true, ended: true });
  h.run();
  assert.equal(h.snap.status, "ended");
  assert.equal(h.snap.buffering, false);
});
