// @ts-expect-error Node test types are intentionally outside the browser-only tsconfig.
import assert from "node:assert/strict";
// @ts-expect-error Node test types are intentionally outside the browser-only tsconfig.
import test from "node:test";
// @ts-expect-error jsdom has no types here.
import { JSDOM } from "jsdom";
import { act } from "react";
import { createRoot } from "react-dom/client";

test("the old backdrop stays under the new one until its fade is over", async () => {
  const dom = new JSDOM("<main></main>", { url: "http://localhost/" });
  Object.assign(globalThis, {
    window: dom.window,
    document: dom.window.document,
    localStorage: dom.window.localStorage,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  const { HeroBackdrop } = await import("../src/components/hero-backdrop.tsx");
  const main = dom.window.document.querySelector("main")!;
  const root = createRoot(main);
  const shows = (name: string) => main.querySelector(`img[src*="${name}"]`) !== null;
  const wait = (ms: number) => act(async () => new Promise<void>((r) => setTimeout(r, ms)));

  await act(async () => root.render(<HeroBackdrop url="https://art.test/old.jpg" />));
  await act(async () => root.render(<HeroBackdrop url="https://art.test/new.jpg" />));
  const next = main.querySelector('img[src*="new"]')!;
  Object.defineProperties(next, {
    naturalWidth: { value: 1920 },
    naturalHeight: { value: 1080 },
  });
  await act(async () => next.dispatchEvent(new dom.window.Event("load")));
  await wait(100);
  assert.ok(shows("old") && shows("new"), "both are drawn during the fade");
  await wait(900);
  assert.ok(!shows("old") && shows("new"), "the old one is dropped afterwards");
  await act(async () => root.unmount());
});
