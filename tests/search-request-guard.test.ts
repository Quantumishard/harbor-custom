// @ts-expect-error Node test types are intentionally outside the browser-only tsconfig.
import assert from "node:assert/strict";
// @ts-expect-error Node test types are intentionally outside the browser-only tsconfig.
import test from "node:test";
import { searchPaintQueue, settleSearchSource } from "../src/lib/search-request-guard.ts";

test("stops waiting on an obsolete query even if its transport has no cancellation", async () => {
  const old = new AbortController();
  let resolveOld!: (value: string) => void;
  const request = new Promise<string>((resolve) => {
    resolveOld = resolve;
  });
  const pending = settleSearchSource(request, "discarded", 8000, old.signal);
  old.abort();
  assert.equal(await pending, "discarded");
  resolveOld("late result");
  assert.equal(
    await settleSearchSource(Promise.resolve("new result"), "discarded", 8000),
    "new result",
  );
});

test("TV search combines partial answers without delaying the first or losing the last", () => {
  let frame: FrameRequestCallback | undefined;
  let timer: (() => void) | undefined;
  let count = 0;
  let now = 0;
  const queue = searchPaintQueue(() => ++count > 1, {
    performance: { now: () => now } as Performance,
    requestAnimationFrame(cb) {
      assert.equal(frame, undefined);
      frame = cb;
      return 0;
    },
    cancelAnimationFrame() {
      frame = undefined;
    },
    setTimeout(cb: TimerHandler) {
      assert.equal(timer, undefined);
      timer = cb as () => void;
      return 0;
    },
    clearTimeout() {
      timer = undefined;
    },
  });
  function tick() {
    const cb = frame;
    frame = undefined;
    assert.ok(cb);
    cb(now);
  }
  queue.schedule();
  tick();
  queue.schedule();
  queue.schedule();
  tick();
  assert.equal(count, 2);
  now += 10;
  queue.schedule();
  queue.schedule();
  assert.equal(frame, undefined);
  assert.ok(timer);
  const fire = timer;
  timer = undefined;
  now += 200;
  fire();
  tick();
  assert.equal(count, 3);
  queue.schedule();
  assert.equal(queue.cancel(), true);
  assert.equal(timer, undefined);
  assert.equal(queue.cancel(), false);
  now += 200;
  queue.schedule();
  assert.equal(queue.cancel(), true);
  assert.equal(frame, undefined);
});
