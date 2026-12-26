import assert from "node:assert/strict";
import test from "node:test";
import { artworkQueue } from "../src/lib/scene/artwork-queue";

test("search budgets a batch across frames and drops removed and superseded art", () => {
  let next = 0;
  const frames = new Map<number, FrameRequestCallback>();
  const enqueue = artworkQueue({
    requestAnimationFrame(cb) {
      frames.set(++next, cb);
      return next;
    },
    cancelAnimationFrame(id) {
      frames.delete(id);
    },
  });
  function step() {
    assert.equal(frames.size, 1);
    const [id, run] = frames.entries().next().value!;
    frames.delete(id);
    run(0);
  }
  const images = Array.from(
    { length: 7 },
    () => Object.assign(new EventTarget(), { isConnected: true, src: "" }) as HTMLImageElement,
  );
  const clean = images.map((image, i) => enqueue(image, String(i)));
  clean[0]();
  enqueue(images[1], "replacement");
  clean[1]();
  step();
  assert.deepEqual(
    images.map((img) => img.src),
    ["", "replacement", "2", "3", "", "", ""],
  );
  Object.defineProperty(images[4], "isConnected", { value: false });
  step();
  assert.deepEqual(
    images.map((img) => img.src),
    ["", "replacement", "2", "3", "", "5", "6"],
  );
  assert.equal(frames.size, 0);
  enqueue(images[0], "cancelled")();
  assert.equal(frames.size, 0);
});

test("recycled cards reuse successful covers while unknown and failed images stay paced", () => {
  let step: FrameRequestCallback;
  const enqueue = artworkQueue({
    requestAnimationFrame(cb) {
      step = cb;
      return 1;
    },
    cancelAnimationFrame() {},
  });
  function card(width: number) {
    return Object.assign(new EventTarget(), {
      isConnected: true,
      naturalWidth: width,
      src: "",
      getAttribute() {
        return this.src;
      },
    }) as unknown as HTMLImageElement;
  }
  const first = card(100),
    bad = card(0);
  enqueue(first, "good");
  enqueue(bad, "failed");
  step!(0);
  first.dispatchEvent(new Event("load"));
  bad.dispatchEvent(new Event("error"));
  const retry = card(0),
    returning = card(0);
  enqueue(retry, "failed");
  enqueue(returning, "good");
  assert.equal(retry.src, "");
  assert.equal(returning.src, "good");
  step!(1);
  assert.equal(retry.src, "failed");
});

test("grid lookahead shares the frame limit, yields to mounted cards and cancels departed rows", () => {
  let frame: FrameRequestCallback | undefined;
  const queue = artworkQueue({
    requestAnimationFrame(fn) {
      frame = fn;
      return 1;
    },
    cancelAnimationFrame() {
      frame = undefined;
    },
  });
  const images: HTMLImageElement[] = [];
  function create() {
    const img = Object.assign(new EventTarget(), {
      src: "",
      isConnected: false,
      naturalWidth: 100,
      getAttribute() {
        return this.src;
      },
    }) as unknown as HTMLImageElement;
    images.push(img);
    return img;
  }
  const ahead = queue.lookahead(create);
  const a = "https://example.org/a",
    b = "https://example.org/b",
    c = "https://example.org/c";
  ahead(new Set([a, b, c, "http://example.org/requires-proxy"]));
  const mounted = Object.assign(create(), { isConnected: true });
  queue(mounted, "visible");
  frame!(0);
  assert.deepEqual(
    images.map((img) => img.src),
    [a, b, "", "visible"],
  );
  images[0].dispatchEvent(new Event("load"));
  ahead(new Set([b]));
  assert.equal(frame, undefined);
  const returning = Object.assign(create(), { isConnected: true });
  queue(returning, a);
  assert.equal(returning.src, a);
  mounted.dispatchEvent(new Event("load"));
  // More than a full history of speculative requests must not displace
  // a cover that was already displayed successfully.
  for (let page = 0; page < 5; page++) {
    const start = images.length;
    ahead(new Set(Array.from({ length: 36 }, (_, i) => `https://example.org/${page}/${i}`)));
    for (let i = 0; i < 12; i++) {
      const step = frame as FrameRequestCallback | undefined;
      assert.ok(step);
      frame = undefined;
      step(0);
    }
    for (const image of images.slice(start)) image.dispatchEvent(new Event("load"));
  }
  const back = Object.assign(create(), { isConnected: true });
  queue(back, "visible");
  assert.equal(back.src, "visible");
  ahead(new Set());
  assert.equal(frame, undefined);
});
