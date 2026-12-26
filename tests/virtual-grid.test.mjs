import assert from "node:assert/strict";
import test from "node:test";
import { JSDOM } from "jsdom";
import * as React from "react";
import * as jsx from "react/jsx-runtime";
import { createRoot } from "react-dom/client";
import * as virtual from "@tanstack/react-virtual";
import * as ranges from "../src/lib/virtual-grid-range.ts";
import { loadModule, readSource } from "../scripts/benchmark-discover.mjs";

test("TV grids measure the scroller from layout without reading the dirty page on attachment", () => {
  let deliver;
  let disconnected = false;
  const scroller = {
    get offsetWidth() {
      throw new Error("forced width read");
    },
    get offsetHeight() {
      throw new Error("forced height read");
    },
  };
  const measured = [];
  const instance = {
    scrollElement: scroller,
    targetWindow: {
      ResizeObserver: class {
        constructor(notify) {
          deliver = notify;
        }
        observe(el, options) {
          assert.equal(el, scroller);
          assert.equal(options.box, "border-box");
        }
        disconnect() {
          disconnected = true;
        }
      },
    },
  };
  const stop = ranges.observeGridRect(instance, (size) => measured.push(size));
  assert.deepEqual(measured, []);
  const report = () => deliver([{ borderBoxSize: [{ inlineSize: 805.75, blockSize: 439.1 }] }]);
  report();
  instance.scrollElement = null;
  report();
  stop();
  assert.equal(disconnected, true);
  assert.deepEqual(measured, [{ width: 806, height: 439 }]);
});

test("the TV grid samples the latest offset once after layout and stops on disposal", (t) => {
  let deliver,
    observed = 0,
    reads = 0,
    top = 20;
  const el = new EventTarget();
  Object.defineProperty(el, "scrollTop", {
    get() {
      reads++;
      return top;
    },
  });
  const previous = globalThis.IntersectionObserver;
  globalThis.IntersectionObserver = class {
    constructor(callback) {
      deliver = callback;
    }
    observe() {
      observed++;
    }
    unobserve() {}
    disconnect() {}
  };
  t.after(() => {
    if (previous) globalThis.IntersectionObserver = previous;
    else delete globalThis.IntersectionObserver;
  });
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const updates = [];
  const grid = {};
  const emit = () =>
    deliver([
      {
        target: grid,
        boundingClientRect: { top: 134 - top, width: 600 },
        rootBounds: { top: 34 },
      },
    ]);
  const stop = ranges.observeGridOffset({ current: grid })(
    { scrollElement: el, options: { isScrollingResetDelay: 100, scrollMargin: 100 } },
    (...args) => updates.push(args),
  );
  el.dispatchEvent(new Event("scroll"));
  top = 90;
  el.dispatchEvent(new Event("scroll"));
  assert.equal(reads, 0);
  assert.equal(observed, 1);
  emit();
  assert.equal(reads, 0);
  t.mock.timers.tick(100);
  assert.deepEqual(updates, [
    [90, true],
    [90, false],
  ]);
  el.dispatchEvent(new Event("scroll"));
  emit();
  stop();
  el.dispatchEvent(new Event("scroll"));
  emit();
  t.mock.timers.tick(100);
  assert.equal(reads, 0);
  assert.equal(observed, 2);
  assert.deepEqual(updates, [
    [90, true],
    [90, false],
    [90, true],
  ]);
});

test("a grid joining a scrolled page preserves its offset and rebinds only one row per step", async (t) => {
  const { window } = new JSDOM("<main><div></div></main>", { pretendToBeVisual: true });
  const { document } = window;
  class Observer {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  window.ResizeObserver = Observer;
  const previous = {
    window: globalThis.window,
    document: globalThis.document,
    IS_REACT_ACT_ENVIRONMENT: globalThis.IS_REACT_ACT_ENVIRONMENT,
  };
  Object.assign(globalThis, { window, document, IS_REACT_ACT_ENVIRONMENT: true });
  const scroller = document.querySelector("main");
  scroller.scrollTop = 1020;
  scroller.scrollTo = ({ top }) => {
    if (top !== undefined) scroller.scrollTop = top;
  };
  Object.defineProperties(window.HTMLElement.prototype, {
    clientWidth: { get: () => 400 },
    clientHeight: { get: () => 300 },
    offsetWidth: { get: () => 400 },
    offsetHeight: { get: () => 300 },
  });
  window.HTMLElement.prototype.getBoundingClientRect = function () {
    return new window.DOMRect(0, this === scroller ? 0 : -scroller.scrollTop, 400, 300);
  };
  const { VirtualGrid } = loadModule(
    readSource("src/components/virtual-grid.tsx"),
    {
      react: React,
      "react/jsx-runtime": jsx,
      "@tanstack/react-virtual": virtual,
      "@/lib/page-virtualizer": loadModule(readSource("src/lib/page-virtualizer.ts"), {
        react: React,
        "@tanstack/react-virtual": virtual,
      }),
      "@/lib/platform": { isWebOsTv: () => false, isTvBuild: () => false },
      "@/lib/virtual-grid-range": ranges,
      "@/lib/scene/artwork-queue": {},
      "@/lib/visibility": {
        observeWithin: (_el, _margin, cb) => {
          cb({ isIntersecting: true });
          return () => {};
        },
      },
    },
    {
      ResizeObserver: Observer,
      cancelAnimationFrame: window.cancelAnimationFrame,
      requestAnimationFrame: window.requestAnimationFrame,
    },
  );
  const root = createRoot(scroller.firstElementChild);
  t.after(async () => {
    await React.act(async () => root.unmount());
    window.close();
    Object.assign(globalThis, previous);
  });
  const calls = [];
  const props = {
    items: Array.from({ length: 200 }, (_, i) => i),
    minColumnWidth: 200,
    gapX: 0,
    gapY: 0,
    overscan: 1,
    uniformHeight: () => 100,
    scrollRef: { current: scroller },
    renderItem: (item, index, columnWidth) => {
      assert.equal(item, index);
      assert.equal(columnWidth, 200);
      calls.push(item);
      return React.createElement("button", null, String(item));
    },
  };
  await React.act(async () => root.render(React.createElement(VirtualGrid, props)));
  const rows = () => Array.from(scroller.querySelectorAll("[data-virtual-grid-row]"));
  assert.equal(scroller.scrollTop, 1020);
  const before = rows();
  assert.equal(before.length, 6);
  calls.length = 0;
  await React.act(async () => {
    scroller.scrollTop = 1120;
    scroller.dispatchEvent(new window.Event("scroll"));
  });
  assert.deepEqual(calls, [30, 31]);
  assert.ok(rows().every((node, i) => node === before[i]));
  assert.equal(scroller.querySelector('[data-index="15"] button').textContent, "30");
});
