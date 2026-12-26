import assert from "node:assert/strict";
import test from "node:test";
import { JSDOM } from "jsdom";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";

const dom = new JSDOM('<div id="root"></div>', { url: "http://localhost/" });
class FakeImage {
  static made: FakeImage[] = [];
  onload?: () => void;
  onerror?: () => void;
  src = "";
  constructor() {
    FakeImage.made.push(this);
  }
}
for (const [name, value] of Object.entries({
  window: dom.window,
  document: dom.window.document,
  localStorage: dom.window.localStorage,
  Image: FakeImage,
  requestAnimationFrame: () => 0,
  cancelAnimationFrame: () => {},
  IS_REACT_ACT_ENVIRONMENT: true,
})) {
  Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
}

test("the title changes together with its picture, and a picture that fails is skipped", async (t) => {
  const { AmbientOverlay } = await import("../src/components/screensaver/ambient-overlay.tsx");
  const ticks: (() => void)[] = [];
  t.mock.method(dom.window, "setInterval", (run: () => void, ms: number) => {
    if (ms === 13000) ticks.push(run);
    return 0;
  });
  const root = createRoot(document.getElementById("root")!);
  const items = ["One", "Two", "Three"].map((title) => ({ bg: `/${title}.jpg`, title, sub: "" }));
  const props = { items, reduce: true, visible: true, onDismiss: () => {}, neverDeep: true };
  await act(async () => root.render(createElement(AmbientOverlay, props)));
  const shows = (title: string) => document.body.textContent!.includes(title);
  const rotate = () => act(async () => ticks.at(-1)!());

  await rotate();
  assert.equal(FakeImage.made.at(-1)!.src, "/Two.jpg");
  assert.equal(shows("One"), true);
  await act(async () => FakeImage.made.at(-1)!.onerror!());
  assert.equal(shows("One"), true);

  await rotate();
  await act(async () => FakeImage.made.at(-1)!.onload!());
  assert.equal(shows("Three"), true);
  assert.equal(shows("One"), false);
  await act(async () => root.unmount());
});
