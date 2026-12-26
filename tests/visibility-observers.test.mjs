import assert from "node:assert/strict";
import { Session } from "node:inspector/promises";
import test from "node:test";
import { setImmediate } from "node:timers/promises";
import { loadModule, readSource } from "../scripts/benchmark-discover.mjs";

test("the shared resize observer releases the first page while another page stays subscribed", async () => {
  const targets = new Set();
  let notify;
  class Observer {
    constructor(deliver) {
      assert.equal(notify, undefined);
      notify = deliver;
    }
    observe(target) {
      targets.add(target);
    }
    unobserve(target) {
      targets.delete(target);
    }
  }
  const { observeResize } = loadModule(
    readSource("src/lib/visibility.ts"),
    {
      react: {},
      "./window-away": { isWindowAway: () => false, onWindowAwayChange: () => () => {} },
    },
    { ResizeObserver: Observer },
  );
  function firstPage() {
    const row = { parentElement: {} };
    const released = new WeakRef(row.parentElement);
    const stop = observeResize(row, () => assert.fail("stale resize"));
    stop();
    notify([{ target: row }]);
    return released;
  }
  const released = firstPage();
  const current = {};
  let width;
  const stop = observeResize(current, (rect) => {
    width = rect.width;
  });
  assert.equal(targets.size, 1);
  // WeakRef holds the target through the current job. Force collection in
  // the next job so the assertion is independent of V8's allocation budget.
  await setImmediate();
  const session = new Session();
  session.connect();
  try {
    await session.post("HeapProfiler.collectGarbage");
    assert.equal(released.deref(), undefined);
    notify([{ target: current, contentRect: { width: 50 } }]);
    assert.equal(width, 50);
  } finally {
    session.disconnect();
    stop();
  }
  assert.equal(targets.size, 0);
});
