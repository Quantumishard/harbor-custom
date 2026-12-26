import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";
import { setImmediate as settle } from "node:timers/promises";
import { JSDOM } from "jsdom";
import type { PlayerSnapshot } from "../src/lib/player/bridge";
import { selectManualSubtitle } from "../src/lib/player/subtitle-selection";
import { mkv, rangeServer } from "./helpers/caption-files";

test("browser captions follow the active track, delay, seek, reconnect and Off", async (t) => {
  const dom = new JSDOM("<div></div>", { pretendToBeVisual: true });
  const { window } = dom;
  for (const [key, value] of Object.entries({
    window,
    self: window,
    document: window.document,
    HTMLMediaElement: window.HTMLMediaElement,
    CustomEvent: window.CustomEvent,
  })) {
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
      return next(name, context);
    },
  });
  t.after(() => hooks.deregister());
  const url = "https://example.test/show.mkv";
  const external = "https://example.test/en.srt";
  const file = rangeServer(mkv());
  let downloads = 0;
  let reads = 0;
  let hold = false;
  let waiting: AbortSignal | undefined;
  t.mock.method(globalThis, "fetch", async (input: string, init: RequestInit) => {
    if (input === external) {
      if (++downloads === 1) return new Response("", { status: 503 });
      return new Response(
        "1\n00:00:12,000 --> 00:00:14,000\nOne\n\n2\n00:00:15,000 --> 00:00:17,000\nTwo\n",
      );
    }
    assert.equal(input, url);
    reads++;
    if (hold) {
      waiting = init.signal!;
      return new Promise<Response>((_, reject) => {
        init.signal!.addEventListener("abort", () => reject(Error("aborted")));
      });
    }
    return file(input, init);
  });
  const { createHtml5Bridge } = await import("../src/lib/player/html5/bridge");
  const bridge = createHtml5Bridge();
  bridge.attach(window.document.querySelector("div")!);
  const video = window.document.querySelector("video")!;
  video.pause = video.load = () => {};
  let frame: FrameRequestCallback;
  window.requestAnimationFrame = (callback) => {
    frame = callback;
    return 1;
  };
  Object.defineProperties(video, {
    duration: { value: 90 },
    readyState: { value: 4 },
    videoWidth: { value: 1280 },
  });
  let snap!: PlayerSnapshot;
  bridge.subscribe((value) => (snap = value));
  const show = (time: number) => {
    video.currentTime = time;
    video.dispatchEvent(new window.Event("timeupdate"));
    frame(0);
  };
  try {
    await bridge.load({ url });
    assert.equal(reads, 0);
    show(2);
    await settle();
    const [embedded] = snap.subtitleTracks;
    assert.equal(embedded.external, false);
    assert.equal(embedded.default, true);
    bridge.setSubtitleTrack(embedded.id, "automatic");
    await settle();
    assert.equal(snap.subText, "Hello 2");
    bridge.setSubDelay(5);
    assert.equal(snap.subText, "");
    bridge.setSubDelay(0);
    await settle();
    frame(0);
    assert.equal(snap.subText, "Hello 2");
    await bridge.addSubtitle(external, "en", "External", false);
    const added = snap.subtitleTracks.find((track) => track.external)!;
    const remembered: (string | null)[] = [];
    const pick = () =>
      selectManualSubtitle(bridge, snap.subtitleTracks, added.id, (track) => {
        remembered.push(track?.id ?? null);
      });
    pick();
    await settle();
    assert.deepEqual(remembered, []);
    assert.equal(snap.subText, "Hello 2");
    pick();
    await settle();
    assert.deepEqual(remembered, [added.id]);
    assert.equal(downloads, 2);
    assert.equal(snap.subText, "");
    show(12);
    assert.equal(snap.subText, "One");
    await bridge.load({ url, reconnect: true });
    show(12);
    await settle();
    assert.equal(snap.subText, "One");
    assert.equal(downloads, 2);
    assert.equal(bridge.canAutoSelectSubtitle?.(), false);
    hold = true;
    bridge.setSubtitleTrack(embedded.id);
    await settle();
    assert.ok(waiting && !waiting.aborted);
    bridge.setSubtitleTrack(added.id);
    assert.ok(waiting.aborted);
    await settle();
    hold = false;
    bridge.setSubtitleTrack(embedded.id);
    await settle();
    video.dispatchEvent(new window.Event("seeking"));
    show(42);
    await settle();
    frame(0);
    assert.equal(snap.subText, "Hello 42");
    bridge.setSubtitleTrack(null);
    bridge.setSubtitleTrack(embedded.id, "automatic");
    await settle();
    assert.equal(snap.subText, "");
    assert.equal(
      snap.subtitleTracks.some((track) => track.selected),
      false,
    );
    hold = true;
    const pending = bridge.setSubtitleTrack(embedded.id);
    await settle();
    assert.ok(waiting && !waiting.aborted);
    bridge.detach();
    assert.ok(waiting.aborted);
    assert.equal(await pending, false);
  } finally {
    bridge.destroy();
  }
});
