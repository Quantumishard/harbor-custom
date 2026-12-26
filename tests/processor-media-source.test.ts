import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { setImmediate as settle } from "node:timers/promises";
import {
  attachProcessorMedia,
  processorSeekMode,
  supportsProcessedVideo,
} from "../src/lib/player/html5/processor-media-source";

test("processor skips use actual buffered ranges, then nearby fragments before restarting", () => {
  const buffered = {
    length: 2,
    start: (i: number) => [20, 28][i],
    end: (i: number) => [26, 32][i],
  };
  assert.equal(processorSeekMode(buffered, 21, false), "local");
  assert.equal(processorSeekMode(buffered, 27, true), "restart");
  assert.equal(processorSeekMode(buffered, 10, true), "restart");
  assert.equal(processorSeekMode(buffered, 32, true), "advance");
  assert.equal(processorSeekMode(buffered, 39, true), "advance");
  assert.equal(processorSeekMode(buffered, 39, false), "restart");
  assert.equal(processorSeekMode(buffered, 3600, true), "restart");
});

function receiver(t: TestContext) {
  const video = Object.assign(new EventTarget(), {
    currentTime: 0,
    paused: false,
    playbackRate: 1,
    seeking: false,
  });
  const writes: number[] = [];
  const trims: number[][] = [];
  class Buffer extends EventTarget {
    appendBuffer(data: ArrayBuffer) {
      writes.push(new Uint8Array(data)[0]);
      queueMicrotask(() => this.dispatchEvent(new Event("updateend")));
    }
    remove(start: number, end: number) {
      trims.push([start, end]);
      queueMicrotask(() => this.dispatchEvent(new Event("updateend")));
    }
  }
  let ended = false;
  const buffer = new Buffer();
  class Source extends EventTarget {
    static isTypeSupported(type: string) {
      return type === 'video/mp4; codecs="hevc,aac"';
    }
    addSourceBuffer() {
      return buffer;
    }
    endOfStream() {
      ended = true;
    }
  }
  const original = globalThis.MediaSource;
  Object.assign(globalThis, { MediaSource: Source });
  t.after(() => {
    globalThis.MediaSource = original;
  });
  let source: Source;
  t.mock.method(URL, "createObjectURL", (media: Source) => {
    source = media;
    return "blob:media";
  });
  const revoke = t.mock.method(URL, "revokeObjectURL", () => {});
  const fallback = t.mock.fn();
  const session = attachProcessorMedia(
    video as HTMLVideoElement,
    "http://192.168.1.10/session/variant.m3u8",
    "hevc,aac",
    fallback,
  );
  t.after(() => session.release());
  return {
    video,
    session,
    open: () => source.dispatchEvent(new Event("sourceopen")),
    writes,
    trims,
    ended: () => ended,
    revoke,
    fallback,
  };
}

test("processor MSE feeds fragments in order and ends at the server's final segment", async (t) => {
  const r = receiver(t);
  assert.ok(supportsProcessedVideo("hevc,aac"));
  const paths: string[] = [];
  t.mock.method(globalThis, "fetch", async (url: string) => {
    paths.push(new URL(url).pathname);
    if (paths.length === 3) r.video.currentTime = 20;
    return paths.length >= 4
      ? new Response(null, { status: 204 })
      : new Response(new Uint8Array([paths.length]));
  });
  r.open();
  await settle();
  assert.deepEqual(paths, [
    "/session/init.mp4",
    "/session/seg00000.m4s",
    "/session/seg00001.m4s",
    "/session/seg00002.m4s",
  ]);
  assert.deepEqual(r.writes, [1, 2, 3]);
  assert.deepEqual(r.trims, [[0, 8]]);
  assert.ok(r.ended());
  assert.equal(r.fallback.mock.callCount(), 0);
});

test("processor lead settles after startup and grows only for real stalls", (t) => {
  const { session, video } = receiver(t);
  const startup = session.lead();
  video.dispatchEvent(new Event("waiting"));
  video.dispatchEvent(new Event("playing"));
  const normal = session.lead();
  assert.ok(normal < startup);
  assert.ok(session.lead(true) > normal);
  video.seeking = true;
  video.dispatchEvent(new Event("waiting"));
  assert.equal(session.lead(), normal);
  video.seeking = false;
  video.dispatchEvent(new Event("waiting"));
  assert.ok(session.lead() > normal);
});

test("a long pause retries the pending segment without advancing past it", async (t) => {
  const r = receiver(t);
  const names: string[] = [];
  t.mock.method(globalThis, "fetch", async (url: string) => {
    names.push(new URL(url).pathname.split("/").pop()!);
    if (names.length === 2) {
      r.video.dispatchEvent(new Event("pause"));
      return new Response(null, { status: 503 });
    }
    return names.length >= 4
      ? new Response(null, { status: 204 })
      : new Response(new Uint8Array([names.length]));
  });
  r.open();
  await settle();
  assert.deepEqual(names, ["init.mp4", "seg00000.m4s", "seg00000.m4s", "seg00001.m4s"]);
  assert.deepEqual(r.writes, [1, 3]);
  assert.equal(r.fallback.mock.callCount(), 0);
});

test("leaving playback cancels the fragment request without falling back", async (t) => {
  const r = receiver(t);
  let signal: AbortSignal | undefined;
  t.mock.method(globalThis, "fetch", async (_: string, opts: RequestInit) => {
    signal = opts.signal ?? undefined;
    return new Response(new Uint8Array([1]));
  });
  r.open();
  r.session.release();
  r.video.dispatchEvent(new Event("error"));
  await settle();
  assert.ok(signal?.aborted);
  assert.deepEqual(r.writes, []);
  assert.equal(r.fallback.mock.callCount(), 0);
  assert.equal(r.revoke.mock.callCount(), 1);
});

test("a decoder error releases the MSE session and requests fallback once", (t) => {
  const r = receiver(t);
  r.video.dispatchEvent(new Event("error"));
  r.video.dispatchEvent(new Event("error"));
  assert.equal(r.fallback.mock.callCount(), 1);
  assert.equal(r.revoke.mock.callCount(), 1);
});
