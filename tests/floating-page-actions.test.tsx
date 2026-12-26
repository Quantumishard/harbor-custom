// @ts-expect-error Node test types are intentionally outside the browser-only tsconfig.
import assert from "node:assert/strict";
// @ts-expect-error Node test types are intentionally outside the browser-only tsconfig.
import test from "node:test";
// @ts-expect-error jsdom has no types here.
import { JSDOM } from "jsdom";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { FloatingPageActions } from "../src/components/floating-page-actions.tsx";
import { consumeBack, hasBackHandlers } from "../src/lib/back-intercept.ts";

test("Back ends an editing mode, and only on the page that is showing", async () => {
  const dom = new JSDOM("<main></main>", { url: "http://localhost/" });
  let width = 400;
  Object.assign(dom.window.HTMLElement.prototype, {
    getBoundingClientRect: () => ({ left: 0, right: width, width }),
    getClientRects: () => (width ? [{}] : []),
  });
  Object.assign(globalThis, {
    window: dom.window,
    document: dom.window.document,
    MutationObserver: dom.window.MutationObserver,
    ResizeObserver: class {
      observe() {}
      disconnect() {}
    },
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  const root = createRoot(dom.window.document.querySelector("main")!);
  let left = 0;
  const show = (onBack?: () => void) =>
    act(async () => root.render(<FloatingPageActions onBack={onBack}>Done</FloatingPageActions>));

  await show();
  assert.equal(hasBackHandlers(), false, "a bar without a mode leaves Back alone");
  await show(() => (left += 1));
  assert.equal(consumeBack(), true);
  assert.equal(left, 1);
  width = 0;
  assert.equal(consumeBack(), false);
  assert.equal(left, 1);
  await act(async () => root.unmount());
  assert.equal(hasBackHandlers(), false);
});
