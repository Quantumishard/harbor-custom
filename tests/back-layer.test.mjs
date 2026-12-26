import assert from "node:assert/strict";
import test from "node:test";
import { JSDOM } from "jsdom";

const dom = new JSDOM("<!doctype html><body></body>", { pretendToBeVisual: true });
for (const key of [
  "window",
  "document",
  "KeyboardEvent",
  "Event",
  "HTMLElement",
  "HTMLDialogElement",
  "MutationObserver",
  "getComputedStyle",
]) {
  globalThis[key] = key === "window" ? dom.window : dom.window[key];
}
dom.window.HTMLElement.prototype.getBoundingClientRect = () => ({ width: 10, height: 10 });
dom.window.HTMLElement.prototype.getClientRects = () => [{}];
const { closeTopBackLayer, isRelayedEscape, topBackLayer } =
  await import("../src/lib/back-layer.ts");

const open = (html) => {
  const host = document.createElement("div");
  host.innerHTML = html;
  document.body.append(host);
  return host;
};
const never = () => assert.fail("the page must stay");
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

test("Back closes the dialog on top and leaves the page alone", () => {
  assert.equal(closeTopBackLayer(never), false);
  const host = open(
    '<div style="position:fixed"><div role="dialog" aria-modal="true"></div></div>',
  );
  const seen = [];
  const onKey = (event) => {
    seen.push(event.key, isRelayedEscape(event));
    host.remove();
  };
  window.addEventListener("keydown", onKey);
  assert.equal(closeTopBackLayer(never), true);
  window.removeEventListener("keydown", onKey);
  assert.deepEqual(seen, ["Escape", true]);
  assert.equal(topBackLayer(), null);
});

test("a dialog's own close button is preferred", () => {
  const host = open(
    '<div role="dialog" style="position:fixed"><button data-tv-modal-close></button></div>',
  );
  let clicked = 0;
  host.querySelector("button").addEventListener("click", () => {
    clicked += 1;
    host.remove();
  });
  assert.equal(closeTopBackLayer(never), true);
  assert.equal(clicked, 1);
});

test("a panel that ignores Escape does not trap Back", async () => {
  const host = open('<div data-back-layer style="position:fixed"></div>');
  let left = 0;
  assert.equal(
    closeTopBackLayer(() => (left += 1)),
    true,
  );
  assert.equal(left, 0);
  await wait(450);
  assert.equal(left, 1, "the page answers once the panel has not closed");
  assert.equal(closeTopBackLayer(never), false, "and at once from then on");
  host.remove();
});

test("a menu that is part of the page is not a layer", () => {
  const host = open('<div role="menu"></div>');
  assert.equal(topBackLayer(), null);
  host.remove();
});
