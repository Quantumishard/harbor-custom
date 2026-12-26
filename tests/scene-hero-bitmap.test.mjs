import assert from "node:assert/strict";
import test from "node:test";
import { JSDOM } from "jsdom";
import { heroBitmaps } from "../src/lib/scene/hero-bitmap.ts";

test("backdrops reuse only a detached matching image and expire on the clock or visibility change", async () => {
  const { window } = new JSDOM("<main></main>", { pretendToBeVisual: true });
  const { document } = window;
  const prior = { document: globalThis.document, window: globalThis.window };
  const target = document.querySelector("main");
  let expire;
  let count = 0;
  let presented = 0;
  const loaded = [];
  try {
    Object.assign(globalThis, { document, window });
    window.setTimeout = (fn) => {
      expire = fn;
      return 1;
    };
    window.clearTimeout = () => {
      expire = undefined;
    };
    window.HTMLCanvasElement.prototype.getContext = () => ({
      transferFromImageBitmap() {
        presented++;
      },
    });
    const attach = heroBitmaps(() => {
      count++;
      return { bitmap: async () => ({ width: 1920, height: 1080 }), cancel() {} };
    });
    const show = async (id = "one") => {
      const dispose = attach(
        target,
        "same",
        id,
        (w, h) => loaded.push([w, h]),
        () => assert.fail("unexpected fallback"),
      );
      await Promise.resolve();
      assert.deepEqual(loaded.at(-1), [1920, 1080]);
      return dispose;
    };
    const hide = await show();
    const old = target.firstChild;
    hide();
    assert.equal(target.firstChild, null);
    const again = await show();
    assert.equal(target.firstChild, old);
    assert.equal(expire, undefined);
    assert.equal(presented, 1);
    again();
    const other = await show("two");
    assert.equal(old.width, 0);
    other();
    assert.equal(count, 2);
    document.dispatchEvent(new window.Event("visibilitychange"));
    assert.equal(expire, undefined);
    (await show("two"))();
    assert.equal(count, 3);
    expire();
    (await show("two"))();
    assert.equal(count, 4);
  } finally {
    Object.assign(globalThis, prior);
    window.close();
  }
});

test("a detached hero cannot display a late bitmap and an unavailable bitmap uses the image fallback", async () => {
  const prior = globalThis.document;
  let cancelled = 0,
    failures = 0;
  try {
    globalThis.document = {
      createElement: () => ({
        style: {},
        getContext: () => ({
          transferFromImageBitmap() {
            assert.fail("late paint");
          },
        }),
      }),
    };
    const host = {
      append() {
        assert.fail("late mount");
      },
    };
    const mount = heroBitmaps((url) => ({
      bitmap: async () => (url === "late" ? { width: 1, height: 1 } : null),
      cancel() {
        cancelled++;
      },
    }));
    const start = (url) =>
      mount(
        host,
        url,
        "a",
        () => assert.fail("late success"),
        () => failures++,
      );
    start("late")();
    await Promise.resolve();
    assert.equal(cancelled, 1);
    assert.equal(failures, 0);
    const release = start("missing");
    await Promise.resolve();
    assert.equal(failures, 1);
    release();
    assert.equal(cancelled, 2);
  } finally {
    globalThis.document = prior;
  }
});
