import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { JSDOM } from "jsdom";
import ts from "typescript";

function sourceModule(filename, mocks) {
  const js = ts.transpileModule(readFileSync(filename, "utf8"), {
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.CommonJS,
      jsx: ts.JsxEmit.ReactJSX,
    },
  }).outputText;
  const exports = {};
  const require = (id) => {
    if (id.endsWith(".png")) return { default: "test-image" };
    if (id in mocks) return mocks[id];
    throw new Error(`Unexpected module ${id} (${filename})`);
  };
  new Function("require", "exports", js)(require, exports);
  return exports;
}

const errors = sourceModule("src/lib/anilist/errors.ts", {});
const loadRetry = sourceModule("src/lib/anilist/load-retry.ts", { "./errors": errors });
const jsxRuntime = await import("react/jsx-runtime");

const rateLimited = (retryAfterMs) => () => {
  throw new errors.AnilistApiError(429, "rate limited", retryAfterMs);
};
const unreachable = () => {
  throw new Error("network unavailable");
};
const entry = (status) => () => ({ entry: { id: 900, status }, customLists: [] });
const notOnList = () => ({ entry: null, customLists: [] });

/**
 * `resolve` and `fetch` are scripts: one step per call, the last step repeats.
 * Timers are the window's own, replaced by a clock the test moves by hand.
 */
async function harness({
  connected = true,
  title = "kitsu:11459",
  resolve = [() => 21450],
  fetch = [notOnList],
}) {
  let isConnected = connected;
  const dom = new JSDOM("<!doctype html><html><body><div id='app'></div></body></html>", {
    url: "http://localhost/",
  });
  const previous = {
    window: globalThis.window,
    document: globalThis.document,
    HTMLElement: globalThis.HTMLElement,
  };
  globalThis.window = dom.window;
  globalThis.document = dom.window.document;
  globalThis.HTMLElement = dom.window.HTMLElement;
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;

  let now = 0;
  let nextTimer = 1;
  const timers = new Map();
  dom.window.setTimeout = (fn, delay = 0) => {
    const id = nextTimer++;
    timers.set(id, { at: now + delay, fn });
    return id;
  };
  dom.window.clearTimeout = (id) => timers.delete(id);

  const calls = { resolve: 0, fetch: 0 };
  const step = (script, name) => script[Math.min(calls[name]++, script.length - 1)]();
  let version = 0;
  const icon = () => null;
  const { AddToAnilistButton } = sourceModule("src/views/detail/add-to-anilist-button.tsx", {
    react: React,
    "react/jsx-runtime": jsxRuntime,
    "lucide-react": { Check: icon, ChevronDown: icon, Lock: icon, Plus: icon, Trash2: icon },
    "@/components/anchored-menu": { AnchoredMenu: () => null },
    "@/components/hover-tooltip": { HoverTooltip: ({ children }) => children },
    "@/lib/tracker-removal": { confirmTrackerRemoval: async () => true },
    "@/lib/i18n": { useT: () => (key) => key },
    "@/lib/tracker-status-events": {
      useTrackerStatusVersion: () => version,
      notifyTrackerStatusChanged: () => {},
    },
    "@/lib/anilist/provider": { useAnilist: () => ({ isConnected }) },
    "@/lib/anilist/sync": { resolveAnilistMediaIdStrict: async () => step(resolve, "resolve") },
    "@/lib/anilist/mutations": {
      fetchListEntry: async () => step(fetch, "fetch"),
      saveListEntry: async () => ({ id: 900, status: "PLANNING" }),
      deleteListEntry: async () => true,
    },
    "@/lib/anilist/errors": errors,
    "@/lib/anilist/load-retry": loadRetry,
  });

  const element = dom.window.document.getElementById("app");
  const root = createRoot(element);
  let harborId = title;
  const render = () =>
    act(async () => {
      root.render(React.createElement(AddToAnilistButton, { harborId, title: "JoJo" }));
    });
  await render();

  return {
    calls,
    button: () => element.querySelector("button"),
    label: () => element.querySelector("button")?.textContent.trim() ?? null,
    pendingTimers: () => timers.size,
    /** Moves the clock, running every timer that comes due on the way. */
    async advance(ms) {
      const target = now + ms;
      for (;;) {
        const due = [...timers].filter(([, timer]) => timer.at <= target);
        if (due.length === 0) break;
        const [id, timer] = due.sort((a, b) => a[1].at - b[1].at)[0];
        timers.delete(id);
        now = timer.at;
        await act(async () => timer.fn());
      }
      now = target;
    },
    async click() {
      await act(async () => element.querySelector("button").click());
    },
    /** What coming back from the player does: every tracker button reloads. */
    async trackerStatusChanged() {
      version += 1;
      await render();
    },
    /** The AniList account is signed out or back in while the button stays mounted. */
    async setConnected(value) {
      isConnected = value;
      await render();
    },
    /** The same mounted button is pointed at another title. */
    async showTitle(id) {
      harborId = id;
      await render();
    },
    async dispose() {
      await act(async () => root.unmount());
      dom.window.close();
      Object.assign(globalThis, previous);
      delete globalThis.IS_REACT_ACT_ENVIRONMENT;
    },
  };
}

test("a title with no AniList entry shows no button and never asks again", async () => {
  const h = await harness({ resolve: [() => null] });
  try {
    assert.equal(h.label(), null);
    assert.equal(h.pendingTimers(), 0);
    await h.advance(120_000);
    assert.deepEqual(h.calls, { resolve: 1, fetch: 0 });
    assert.equal(h.label(), null);
  } finally {
    await h.dispose();
  }
});

test("a rate limited load keeps loading and reloads once AniList's block has passed", async () => {
  const h = await harness({ fetch: [rateLimited(40_000), entry("CURRENT")] });
  try {
    assert.equal(h.label(), "Loading AniList...");
    assert.equal(h.button().disabled, true);
    await h.advance(40_000);
    assert.equal(h.calls.fetch, 1, "no request while AniList is still refusing");
    assert.equal(h.label(), "Loading AniList...");
    await h.advance(1_000);
    assert.equal(h.calls.fetch, 2);
    assert.equal(h.label(), "Watching");
  } finally {
    await h.dispose();
  }
});

test("a rate limited id lookup waits the same way", async () => {
  // Only a MyAnimeList id is looked up through AniList itself.
  const h = await harness({ title: "mal:31240", resolve: [rateLimited(20_000), () => 21450] });
  try {
    assert.equal(h.label(), "Loading AniList...");
    await h.advance(20_000);
    assert.equal(h.calls.resolve, 1);
    await h.advance(1_000);
    assert.equal(h.label(), "Add to AniList");
  } finally {
    await h.dispose();
  }
});

test("a list entry AniList answers 'not found' for hides the button like any missing match", async () => {
  const h = await harness({
    fetch: [
      () => {
        throw new errors.AnilistApiError(404, '{"errors":[{"message":"Not Found."}]}');
      },
    ],
  });
  try {
    assert.equal(h.label(), null);
    assert.equal(h.pendingTimers(), 0);
    assert.deepEqual(h.calls, { resolve: 1, fetch: 1 });
  } finally {
    await h.dispose();
  }
});

test("a load that stays rate limited ends on the retry button, which still works", async () => {
  const h = await harness({
    fetch: [rateLimited(60_000), rateLimited(60_000), rateLimited(60_000), entry("COMPLETED")],
  });
  try {
    await h.advance(61_000);
    assert.equal(h.calls.fetch, 2);
    assert.equal(h.label(), "Loading AniList...");
    await h.advance(61_000);
    assert.equal(h.calls.fetch, 3);
    assert.equal(h.label(), "Retry AniList");
    assert.equal(h.button().disabled, false);
    assert.equal(h.pendingTimers(), 0);
    await h.advance(600_000);
    assert.equal(h.calls.fetch, 3, "automatic reloads are bounded");
    await h.click();
    assert.equal(h.label(), "Completed");
  } finally {
    await h.dispose();
  }
});

test("a click on the retry button gets automatic retries of its own", async () => {
  const h = await harness({
    fetch: [unreachable, unreachable, unreachable, rateLimited(30_000), entry("DROPPED")],
  });
  try {
    await h.advance(30_000);
    assert.equal(h.calls.fetch, 3);
    assert.equal(h.pendingTimers(), 0);
    await h.click();
    assert.equal(h.label(), "Loading AniList...");
    await h.advance(31_000);
    assert.equal(h.label(), "Dropped");
  } finally {
    await h.dispose();
  }
});

test("an unreachable service shows the retry button and reloads twice on its own", async () => {
  const h = await harness({ resolve: [unreachable] });
  try {
    assert.equal(h.label(), "Retry AniList");
    assert.equal(h.button().disabled, false);
    await h.advance(14_999);
    assert.equal(h.calls.resolve, 1);
    await h.advance(1);
    assert.equal(h.calls.resolve, 2);
    await h.advance(15_000);
    assert.equal(h.calls.resolve, 3);
    await h.advance(600_000);
    assert.equal(h.calls.resolve, 3);
    assert.equal(h.label(), "Retry AniList");
    assert.equal(h.calls.fetch, 0);
  } finally {
    await h.dispose();
  }
});

test("a failed list entry request shows the retry button, and a click reloads at once", async () => {
  const h = await harness({ fetch: [unreachable, entry("PLANNING")] });
  try {
    assert.equal(h.label(), "Retry AniList");
    await h.click();
    assert.equal(h.label(), "Plan to Watch");
    assert.equal(h.pendingTimers(), 0, "the pending automatic reload is dropped");
  } finally {
    await h.dispose();
  }
});

test("a reload after a successful load gets its own automatic retries", async () => {
  const h = await harness({
    fetch: [unreachable, unreachable, entry("CURRENT"), unreachable, entry("COMPLETED")],
  });
  try {
    await h.advance(30_000);
    assert.equal(h.label(), "Watching");
    await h.trackerStatusChanged();
    assert.equal(h.label(), "Retry AniList");
    await h.advance(15_000);
    assert.equal(h.label(), "Completed");
  } finally {
    await h.dispose();
  }
});

test("a title that was hidden for having no AniList entry stays hidden while it is rechecked", async () => {
  const h = await harness({ resolve: [() => null, () => null, () => 21450] });
  try {
    await h.trackerStatusChanged();
    assert.equal(h.label(), null);
    await h.trackerStatusChanged();
    assert.equal(h.label(), "Add to AniList");
  } finally {
    await h.dispose();
  }
});

test("another title starts loading again instead of inheriting the hidden state", async () => {
  const h = await harness({ resolve: [() => null, () => new Promise(() => {})] });
  try {
    assert.equal(h.label(), null);
    await h.showTitle("kitsu:42");
    assert.equal(h.label(), "Loading AniList...");
  } finally {
    await h.dispose();
  }
});

test("another title gets its own automatic retries", async () => {
  const h = await harness({ resolve: [unreachable] });
  try {
    await h.advance(30_000);
    assert.equal(h.calls.resolve, 3);
    assert.equal(h.pendingTimers(), 0);
    await h.showTitle("kitsu:42");
    const afterSwitch = h.calls.resolve;
    assert.equal(h.pendingTimers(), 1);
    await h.advance(15_000);
    assert.equal(h.calls.resolve, afterSwitch + 1);
  } finally {
    await h.dispose();
  }
});

test("signing in again starts with fresh automatic retries", async () => {
  const h = await harness({ resolve: [unreachable] });
  try {
    await h.advance(30_000);
    assert.equal(h.calls.resolve, 3);
    await h.setConnected(false);
    assert.equal(h.label(), null);
    await h.setConnected(true);
    assert.equal(h.calls.resolve, 4);
    await h.advance(15_000);
    assert.equal(h.calls.resolve, 5);
  } finally {
    await h.dispose();
  }
});

test("a signed out AniList account shows nothing and asks nothing", async () => {
  const h = await harness({ connected: false });
  try {
    assert.equal(h.label(), null);
    assert.deepEqual(h.calls, { resolve: 0, fetch: 0 });
  } finally {
    await h.dispose();
  }
});
