import assert from "node:assert/strict";
import test from "node:test";
import { JSDOM } from "jsdom";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { consumeBack, hasBackHandlers } from "../src/lib/back-intercept";
import {
  enterBigPicture,
  exitBigPicture,
  isBigPictureActive,
  useBigPictureReturn,
  visitFromBigPicture,
} from "../src/lib/big-picture";

const dom = new JSDOM('<div id="app"></div>');
Object.assign(globalThis, {
  window: dom.window,
  document: dom.window.document,
  IS_REACT_ACT_ENVIRONMENT: true,
});

function Standard({ view }: { view: string }) {
  useBigPictureReturn(view);
  return null;
}

test("Back from a Standard page opened in Big Picture returns there", async () => {
  const root = createRoot(document.getElementById("app")!);
  const show = (view: string) => act(async () => root.render(createElement(Standard, { view })));
  await act(async () => enterBigPicture());
  await show("home");
  await act(async () => visitFromBigPicture("music"));
  assert.equal(isBigPictureActive(), false);
  assert.equal(hasBackHandlers(), false);

  await show("music");
  await act(async () => assert.equal(consumeBack(), true));
  assert.equal(isBigPictureActive(), true);
  assert.equal(hasBackHandlers(), false);

  // The page stays open underneath. Leaving for good must not lead back.
  await act(async () => exitBigPicture());
  assert.equal(hasBackHandlers(), false);
  await act(async () => root.unmount());
});
