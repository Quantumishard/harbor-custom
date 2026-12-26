import assert from "node:assert/strict";
import test from "node:test";
import { sceneBandTop } from "../src/lib/scene/panel-window";
import { pagePaintQueue } from "../src/lib/scene/page-paint-queue";

function fixture(spareTime = false, page?: HTMLElement, now = () => 0) {
  let idleTask: IdleRequestCallback | undefined;
  let frame: FrameRequestCallback | undefined;
  let quiet: (() => void) | undefined;
  const paints = pagePaintQueue(
    {
      performance: { now },
      ...(spareTime && {
        requestIdleCallback(callback: IdleRequestCallback) {
          assert.equal(idleTask, undefined);
          idleTask = callback;
          return 0;
        },
        cancelIdleCallback() {
          idleTask = undefined;
        },
      }),
      setTimeout(callback) {
        assert.equal(quiet, undefined);
        quiet = callback as () => void;
        return 0;
      },
      clearTimeout() {
        quiet = undefined;
      },
      requestAnimationFrame(cb) {
        assert.equal(frame, undefined);
        frame = cb;
        return 0;
      },
      cancelAnimationFrame() {
        frame = undefined;
      },
    },
    page,
  );
  return {
    paints,
    spare(ms: number) {
      const callback = idleTask;
      idleTask = undefined;
      callback?.({ timeRemaining: () => ms, didTimeout: false });
    },
    settle() {
      const next = quiet;
      quiet = undefined;
      next?.();
    },
    step() {
      const callback = frame;
      frame = undefined;
      callback?.(0);
    },
    idle: () => frame === undefined,
  };
}

test("a page paints after layout and cancels that delivery when scrolling or closing", () => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, "ResizeObserver");
  const page = {} as HTMLElement;
  let callback: (() => void) | undefined;
  const pending = () => callback;
  class Observer {
    private deliver: () => void;
    constructor(deliver: () => void) {
      this.deliver = deliver;
    }
    observe(target: HTMLElement) {
      assert.equal(target, page);
      callback = this.deliver;
    }
    disconnect() {
      callback = undefined;
    }
  }
  Object.defineProperty(globalThis, "ResizeObserver", { configurable: true, value: Observer });
  try {
    const { paints, step, settle } = fixture(false, page);
    const log: number[] = [];
    paints.add({}, () => log.push(1));
    paints.add({}, () => log.push(2));
    step();
    assert.deepEqual(log, []);
    assert.ok(pending());
    paints.moving();
    assert.equal(pending(), undefined);
    settle();
    step();
    pending()?.();
    assert.deepEqual(log, [1]);
    step();
    assert.ok(pending());
    paints.close();
    assert.equal(pending(), undefined);
  } finally {
    if (previous) Object.defineProperty(globalThis, "ResizeObserver", previous);
    else Reflect.deleteProperty(globalThis, "ResizeObserver");
  }
});

test("scroll frames defer result compilation, coalescing each row and sharing one budget", () => {
  const { paints, step, idle, settle } = fixture();
  const log: number[] = [];
  const first = {},
    second = {};
  paints.add(first, () => log.push(0));
  paints.add(second, () => log.push(2));
  paints.add(first, () => log.push(1));
  paints.moving();
  step();
  assert.ok(idle());
  paints.moving();
  step();
  assert.ok(paints.busy);
  assert.deepEqual(log, []);
  settle();
  assert.ok(!paints.busy);
  step();
  assert.deepEqual(log, [1]);
  step();
  assert.deepEqual(log, [1, 2]);
  assert.ok(idle());
});

test("a warm shelf shares a frame until its first paint or the next row", () => {
  const { paints, step, idle } = fixture();
  const log: number[] = [];
  const a = {},
    b = {};
  const hit = (n: number) => () => {
    log.push(n);
    return true;
  };
  paints.add({}, hit(1), false, a);
  paints.add({}, hit(2), false, a);
  paints.add({}, () => log.push(3), false, a);
  paints.add({}, hit(4), false, a);
  paints.add({}, hit(5), false, b);
  step();
  assert.deepEqual(log, [1, 2, 3]);
  step();
  assert.deepEqual(log, [1, 2, 3, 4]);
  step();
  assert.deepEqual(log, [1, 2, 3, 4, 5]);
  assert.ok(idle());
});

test("a shelf yields after four reuses or three milliseconds, whichever comes first", () => {
  let time = 0;
  const { paints, step, idle } = fixture(false, undefined, () => time);
  const shelf = {};
  let count = 0;
  for (let i = 0; i < 10; i++) {
    paints.add(
      {},
      () => {
        count++;
        if (count === 6) time += 3;
        return true;
      },
      false,
      shelf,
    );
  }
  step();
  assert.equal(count, 4);
  step();
  assert.equal(count, 6);
  step();
  assert.equal(count, 10);
  assert.ok(idle());
});

test("replaced rows and unmounted pages release pending callbacks", () => {
  const { paints, step, idle } = fixture();
  const row = {};
  paints.add(row, () => assert.fail("removed"));
  paints.remove(row);
  paints.add({}, () => paints.close());
  paints.add({}, () => assert.fail("closed"));
  step();
  assert.ok(idle());
  paints.add({}, () => assert.fail("unmounted"));
  paints.close();
  assert.ok(idle());
});

test("the GL band covers native scrolling in both directions without extending the page", () => {
  const viewport = 1000,
    height = 1800;
  let top = 0,
    changes = 0;
  for (let i = 0; i <= 200; i++) {
    const offset = (100 - Math.abs(i - 100)) * 40;
    const next = sceneBandTop(offset, viewport, height, 5000, top);
    assert.ok(next <= offset && next + height >= offset + viewport);
    assert.ok(next + height <= 5000);
    if (next !== top) changes++;
    top = next;
  }
  assert.ok(changes < 40);
  assert.equal(sceneBandTop(3000, viewport, height, 950, top), -800);
  assert.equal(sceneBandTop(0, viewport, height, 1220, 3000), -580);
  assert.equal(sceneBandTop(3025, viewport, height, 5000, 0), 2625);
});

test("scrolling admits one small control with spare time and leaves artwork for later", () => {
  const { paints, spare, step, settle } = fixture(true);
  const log: string[] = [];
  paints.add({}, () => log.push("poster"));
  const label = {};
  paints.add(label, () => log.push("stale"), true);
  paints.moving();
  paints.add(label, () => log.push("heading"), true);
  paints.add({}, () => log.push("chip"), true);
  spare(2);
  assert.deepEqual(log, []);
  paints.moving();
  spare(10);
  spare(11);
  assert.deepEqual(log, ["heading"]);
  paints.moving();
  spare(12);
  assert.deepEqual(log, ["heading", "chip"]);
  settle();
  step();
  assert.deepEqual(log, ["heading", "chip", "poster"]);
  paints.moving();
  paints.add({}, () => assert.fail("unmounted"), true);
  paints.close();
  spare(12);
});
