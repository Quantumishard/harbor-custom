import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";
import { setImmediate as settle } from "node:timers/promises";
import { JSDOM } from "jsdom";
import { mkv, rangeServer } from "./helpers/caption-files";
import type { PlayerSnapshot } from "../src/lib/player/bridge";

test("Android Auto and HTML5 failover follow the selected processor", async (t) => {
  const dom = new JSDOM("<div></div>", { pretendToBeVisual: true });
  const { window } = dom;
  const options = { process: true, burn: false, sync: false };
  let notify = () => {};
  let online = true;
  let backup = false;
  let starts = 0;
  const link = {
    id: "first",
    host: "example.test",
    async request(command: string) {
      if (command !== "start") return;
      if (starts++ > 0) throw Error("failed");
      return {
        id: "1234567890123456",
        info: {
          duration: 100,
          renderer: this.id === "first" ? "ffmpeg" : "libmpv",
          encoder: "h264_nvenc",
          audioIndex: 3,
          audio: [{ index: 3, language: "fra" }],
          subtitles: [],
        },
      };
    },
  };
  const replacement = { ...link, id: "second", host: "backup.test" };
  const network = {
    deviceOptions: () => options,
    processors: () => (online ? [link] : backup ? [replacement] : []),
    subscribeDevices(fn: () => void) {
      notify = fn;
      return () => {};
    },
  };
  const globals = {
    window,
    self: window,
    document: window.document,
    HTMLMediaElement: window.HTMLMediaElement,
    CustomEvent: window.CustomEvent,
    MediaError: { MEDIA_ERR_DECODE: 3 },
    network,
  };
  for (const [key, value] of Object.entries(globals)) {
    const old = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, value });
    t.after(() => {
      if (old) Object.defineProperty(globalThis, key, old);
      else Reflect.deleteProperty(globalThis, key);
    });
  }
  t.after(() => window.close());
  const hooks = registerHooks({
    resolve(name, context, next) {
      if (name === "@/harbor-cursor.css?inline")
        return { url: "data:text/javascript,export%20default%20%27%27", shortCircuit: true };
      if (
        name === "@/lib/devices/network" ||
        (name === "./network" && context.parentURL?.endsWith("/devices/processing.ts"))
      ) {
        const mock = `
          export const { deviceOptions, processors, subscribeDevices } = globalThis.network;
          export const currentSettings = () => ({ playerShaders: {}, mpvTweaks: {} });
          export const canProcessSource = () => true, trackPlayback = () => {};
          export const supportsProcessorAudio = () => true;
          export const supportsProcessorBuffer = () => false, supportsProcessorMse = () => false;
        `;
        return { url: "data:text/javascript," + encodeURIComponent(mock), shortCircuit: true };
      }
      return next(name, context);
    },
  });
  t.after(() => hooks.deregister());
  const { androidPlaybackEngine } = await import("../src/lib/devices/processing");
  const url = "https://example.test/movie.mp4";
  const source = { url, isLive: false };
  const file = rangeServer(mkv());
  const reads: string[] = [];
  t.mock.method(globalThis, "fetch", async (input: string, init: RequestInit) => {
    reads.push(input);
    return file(input, init);
  });
  assert.equal(androidPlaybackEngine("auto", source), "html5");
  assert.equal(androidPlaybackEngine("mpv", source), "mpv");
  for (const suffix of [".m3u8", ".ts?x=1", "/playlist/123"]) {
    assert.equal(androidPlaybackEngine("auto", { url: url + suffix }), "mpv");
  }
  assert.equal(androidPlaybackEngine("auto", { url, isLive: true }), "mpv");
  assert.equal(androidPlaybackEngine("auto", { url: "file:///movie.mp4" }), "mpv");
  options.process = false;
  assert.equal(androidPlaybackEngine("auto", source), "mpv");
  assert.equal(androidPlaybackEngine("html5", source), "html5");
  options.process = true;
  const { createHtml5Bridge } = await import("../src/lib/player/html5/bridge");
  t.mock.timers.enable({ apis: ["setTimeout"] });
  for (const paused of [true, false]) {
    online = true;
    starts = 0;
    const bridge = createHtml5Bridge();
    bridge.attach(window.document.querySelector("div")!);
    const video = window.document.querySelector("video")!;
    let stopped = paused;
    const audioTracks = [
      { language: "en", enabled: true },
      { language: "fr", enabled: false },
    ];
    Object.defineProperties(video, {
      paused: { get: () => stopped },
      duration: { value: 100 },
      audioTracks: { value: audioTracks },
    });
    video.pause = () => {
      stopped = true;
    };
    video.play = async () => {
      stopped = false;
    };
    video.load = () => {};
    let processor: PlayerSnapshot["processor"];
    bridge.subscribe((snap) => (processor = snap.processor));
    try {
      await bridge.load({ url, startAtSec: paused ? 1 : 40 });
      if (!paused) {
        assert.equal(reads.length, 0);
        let snap!: PlayerSnapshot;
        const off = bridge.subscribe((value) => (snap = value));
        Object.defineProperties(video, {
          readyState: { value: 4 },
          videoWidth: { value: 1280 },
        });
        video.currentTime = 2;
        video.dispatchEvent(new window.Event("loadeddata"));
        await settle();
        assert.equal(snap.subtitleTracks[0]?.external, false);
        bridge.setSubtitleTrack(snap.subtitleTracks[0].id, "automatic");
        await settle();
        assert.equal(snap.subText, "Hello 42");
        assert.ok(reads.length && reads.every((input) => input === url));
        bridge.setSubtitleTrack(null);
        assert.equal(bridge.canAutoSelectSubtitle?.(), false);
        off();
        video.currentTime = 0;
      }
      assert.equal(processor?.hostId, "first");
      assert.equal(processor?.hevc, false);
      assert.equal(processor?.rtx, false);
      // The resume position is sought again once the duration is known.
      bridge.seek(paused ? 1 : 40);
      t.mock.timers.tick(200);
      await settle();
      assert.equal(starts, 1);
      video.currentTime = 2;
      video.dispatchEvent(new window.Event("timeupdate"));
      assert.match(video.src, /variant.m3u8/);
      options.sync = !options.sync;
      notify();
      t.mock.timers.tick(200);
      await settle();
      assert.match(video.src, /variant.m3u8/);
      assert.equal(starts, 2);
      assert.equal(stopped, paused);
      online = false;
      if (!paused) {
        backup = true;
        starts = 0;
        notify();
        t.mock.timers.tick(200);
        await settle();
        assert.equal(new URL(video.src).hostname, "backup.test");
        assert.equal(processor?.hostId, "second");
        assert.equal(processor?.rtx, true);
        assert.equal(stopped, false);
        video.currentTime = 0;
        video.dispatchEvent(new window.Event("timeupdate"));
        backup = false;
      }
      assert.equal(androidPlaybackEngine("auto", source), "mpv");
      notify();
      t.mock.timers.tick(200);
      await settle();
      assert.equal(video.src, url);
      assert.equal(processor?.hostId, undefined);
      assert.ok(processor);
      video.currentTime = 0;
      video.dispatchEvent(new window.Event("loadedmetadata"));
      assert.equal(video.currentTime, paused ? 3 : 42);
      assert.equal(stopped, paused);
      assert.deepEqual(
        audioTracks.map((track) => track.enabled),
        [false, true],
      );
      await bridge.load({ url: "file:///movie.mp4" });
      assert.equal(processor, undefined);
    } finally {
      bridge.destroy();
    }
  }

  // One broken converted stream is converted again; a second one is reported.
  online = true;
  starts = -1;
  const bridge = createHtml5Bridge();
  bridge.attach(window.document.querySelector("div")!);
  const video = window.document.querySelector("video")!;
  video.pause = video.load = () => {};
  let plays = 0;
  video.play = async () => {
    plays += 1;
  };
  let status = "";
  bridge.subscribe((snap) => (status = snap.status));
  try {
    await bridge.load({ url, startAtSec: 40 });
    await bridge.play();
    assert.equal(starts, 0);
    Object.defineProperty(video, "error", { value: { code: 3, message: "broken" } });
    for (const expected of ["playing", "error"]) {
      video.dispatchEvent(new window.Event("error"));
      assert.equal(status, expected);
      t.mock.timers.tick(200);
      await settle();
      assert.equal(starts, 1);
      assert.equal(plays, 2);
    }
  } finally {
    bridge.destroy();
  }
});
