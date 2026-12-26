import assert from "node:assert/strict";
import test, { mock } from "node:test";
import * as React from "react";
import { evaluateModule, withDomPage } from "./helpers/module-dom";

type Activity = { focused: boolean; minimized: boolean };

/** The window as the desktop reports it, with the two modules that answer "is anybody looking". */
async function withWindow(
  run: (page: {
    shown: () => string;
    state: { minimized: boolean; visible: boolean };
    activity: (payload: Activity) => Promise<void>;
    resized: () => Promise<void>;
    wait: (ms: number) => Promise<void>;
    asked: () => number;
  }) => Promise<void>,
  label = "main",
) {
  mock.timers.enable({ apis: ["setTimeout"] });
  try {
    await withDomPage(async (page) => {
      Object.assign(page.window, { __TAURI_INTERNALS__: {} });
      const state = { minimized: false, visible: true };
      let onActivity: (event: { payload: Activity }) => void = () => {};
      let onResize = () => {};
      let asked = 0;
      const away = evaluateModule("src/lib/window-away.ts", {
        "@tauri-apps/api/event": {
          listen: async (_name: string, fn: typeof onActivity) => {
            onActivity = fn;
            return () => {};
          },
        },
        "@tauri-apps/api/window": {
          getCurrentWindow: () => ({
            label,
            isMinimized: async () => {
              asked++;
              return state.minimized;
            },
            isVisible: async () => state.visible,
            onResized: async (fn: () => void) => {
              onResize = fn;
              return () => {};
            },
          }),
        },
      });
      const visibility = evaluateModule("src/lib/visibility.ts", { "./window-away": away });
      const Trailer = () => (visibility.usePageVisible() ? "plays" : "waits");
      const settle = () =>
        page.act(async () => {
          for (let i = 0; i < 12; i++) await Promise.resolve();
        });
      await page.render(React.createElement(Trailer));
      await settle();
      await run({
        shown: () => page.document.getElementById("root")!.textContent ?? "",
        state,
        activity: async (payload) => {
          await page.act(() => onActivity({ payload }));
          await settle();
        },
        resized: async () => {
          await page.act(() => onResize());
          await settle();
        },
        wait: async (ms) => {
          await page.act(() => mock.timers.tick(ms));
          await settle();
        },
        asked: () => asked,
      });
    });
  } finally {
    mock.timers.reset();
  }
}

test("a trailer waits while the window is minimised and goes on when it is back", async () => {
  await withWindow(async (w) => {
    assert.equal(w.shown(), "plays");
    await w.activity({ focused: false, minimized: true });
    assert.equal(w.shown(), "waits");
    await w.activity({ focused: true, minimized: false });
    assert.equal(w.shown(), "plays");
  });
});

test("a window that only lost the focus still plays", async () => {
  await withWindow(async (w) => {
    await w.activity({ focused: false, minimized: false });
    await w.wait(20000);
    assert.equal(w.shown(), "plays");
  });
});

test("closing to the tray counts, though the event comes before the window is gone", async () => {
  await withWindow(async (w) => {
    await w.activity({ focused: false, minimized: false });
    w.state.visible = false;
    await w.wait(300);
    assert.equal(w.shown(), "waits");
  });
});

test("a window without the focus is noticed when it is minimised and when it comes back", async () => {
  await withWindow(async (w) => {
    await w.activity({ focused: false, minimized: false });
    await w.wait(300);
    w.state.minimized = true;
    await w.resized();
    await w.wait(300);
    assert.equal(w.shown(), "waits");
    w.state.minimized = false;
    await w.resized();
    await w.wait(300);
    assert.equal(w.shown(), "plays");
  });
});

test("a window that goes to the tray later, without a word, is noticed too", async () => {
  await withWindow(async (w) => {
    await w.activity({ focused: false, minimized: false });
    await w.wait(300);
    w.state.visible = false;
    await w.wait(6000);
    assert.equal(w.shown(), "waits");
  });
});

test("nothing is asked again and again while the window is in front", async () => {
  await withWindow(async (w) => {
    await w.activity({ focused: false, minimized: false });
    await w.wait(300);
    await w.activity({ focused: true, minimized: false });
    await w.resized();
    await w.wait(300);
    const before = w.asked();
    await w.wait(6000);
    await w.wait(6000);
    assert.equal(w.asked(), before);
  });
});

test("another window of the app does not follow the main one", async () => {
  await withWindow(async (w) => {
    await w.activity({ focused: false, minimized: true });
    assert.equal(w.shown(), "plays");
  }, "pip");
});
