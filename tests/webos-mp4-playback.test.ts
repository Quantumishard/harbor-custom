import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { attachWebOsMp4 } from "../src/lib/player/html5/webos-mp4";
import type { Mp4Request, Mp4Response } from "../src/lib/player/html5/mp4.worker";

function player(t: TestContext) {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const requests: Mp4Request[] = [];
  let shutdown = 0;
  class Decoder {
    postMessage(msg: Mp4Request) {
      requests.push(msg);
    }
    onmessage?: (event: { data: Mp4Response }) => Promise<void>;
    terminate() {
      shutdown++;
    }
  }
  const worker = new Decoder();
  let lo = 0,
    hi = 10,
    cleared = 0;
  const source = Object.assign(new EventTarget(), {
    buffered: { length: 1, start: () => lo, end: () => hi },
    appendBuffer() {
      this.dispatchEvent(new Event("updateend"));
    },
    remove() {
      cleared++;
      this.dispatchEvent(new Event("updateend"));
    },
  });
  const target = Object.assign(new EventTarget(), {
    readyState: "open",
    duration: NaN,
    addSourceBuffer: () => source,
  });
  class Media {
    static isTypeSupported() {
      return true;
    }
    constructor() {
      return target;
    }
  }
  for (const [name, value] of Object.entries({
    Worker: class {
      constructor() {
        return worker;
      }
    },
    MediaSource: Media,
    window: globalThis,
  })) {
    const before = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { value, configurable: true });
    t.after(() =>
      before
        ? Object.defineProperty(globalThis, name, before)
        : Reflect.deleteProperty(globalThis, name),
    );
  }
  t.mock.method(URL, "createObjectURL", () => "blob:test");
  const fallback = t.mock.fn();
  const video = Object.assign(new EventTarget(), { paused: false, currentTime: 0, src: "" });
  const release = attachWebOsMp4(
    video as HTMLVideoElement,
    "https://example.org/file.mp4",
    0,
    fallback,
  );
  assert.ok(release);
  t.after(release);
  return {
    requests,
    fallback,
    release,
    open: () => target.dispatchEvent(new Event("sourceopen")),
    read: async (data: Mp4Response) => worker.onmessage!({ data }),
    seek(at: number) {
      video.currentTime = at;
      video.dispatchEvent(new Event("seeking"));
    },
    stats: () => [shutdown, cleared],
    async append(start: number, end: number) {
      lo = start;
      hi = end;
      await worker.onmessage!({
        data: {
          group: { duration: 300, start, end, parts: [new Uint8Array(4)], mime: "video/mp4" },
        },
      });
    },
  };
}

test("an unopened decoder cannot leave webOS waiting forever", (t) => {
  const p = player(t);
  t.mock.timers.tick(15000);
  assert.equal(p.fallback.mock.callCount(), 1);
  p.open();
  assert.deepEqual(p.stats(), [1, 0]);
  assert.deepEqual(p.requests, []);
});

test("a seek during an MP4 read loads the latest destination and teardown ignores stale results", async (t) => {
  const p = player(t);
  p.open();
  p.seek(160);
  p.seek(77);
  await p.append(0, 10);
  assert.deepEqual(p.requests, [{ at: 0 }, { at: 77 }]);
  assert.deepEqual(p.stats(), [0, 1]);
  await p.append(70, 90);
  p.seek(75);
  assert.equal(p.requests.length, 2);
  p.release();
  await p.read({ fallback: true });
  p.seek(20);
  t.mock.timers.tick(15000);
  assert.equal(p.fallback.mock.callCount(), 0);
  assert.deepEqual(p.stats(), [1, 1]);
  assert.equal(p.requests.length, 2);
});

test("a decoder failure restores the current position once", async (t) => {
  const p = player(t);
  p.open();
  await p.append(0, 30);
  p.seek(13.5);
  await p.read({ fallback: true });
  await p.read({ fallback: true });
  assert.deepEqual(
    p.fallback.mock.calls.map((c) => c.arguments),
    [[13.5, true]],
  );
});
