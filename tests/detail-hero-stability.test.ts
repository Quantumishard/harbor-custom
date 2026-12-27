import assert from "node:assert/strict";
import test from "node:test";
import { JSDOM } from "jsdom";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { HeroBackdrop } from "../src/components/hero-backdrop";

test("detail artwork accepts normalized TMDB images, skips poor replacements and recovers from errors", async () => {
  const dom = new JSDOM('<div id="hero"></div>', { url: "http://localhost" });
  const scope = globalThis as unknown as Record<string, unknown>;
  const old = new Map(
    ["window", "document", "IS_REACT_ACT_ENVIRONMENT"].map((key) => [
      key,
      Object.getOwnPropertyDescriptor(scope, key),
    ]),
  );
  Object.assign(scope, {
    window: dom.window,
    document: dom.window.document,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  const host = dom.window.document.getElementById("hero")!;
  const root = createRoot(host);
  const show = async (url: string, fallbacks: string[], fullQuality = false) =>
    act(async () => {
      root.render(createElement(HeroBackdrop, { key: url, url, fallbacks, fullQuality }));
    });
  const find = (url: string) =>
    Array.from(host.querySelectorAll("img")).find((im) => im.src === url);
  const load = async (url: string, width: number, height: number) => {
    const image = find(url);
    assert.ok(image, url);
    Object.defineProperties(image, {
      naturalWidth: { value: width },
      naturalHeight: { value: height },
    });
    await act(async () => {
      image.dispatchEvent(new dom.window.Event("load"));
    });
    return image;
  };
  try {
    const tmdb = "https://image.tmdb.org/t/p/w1280/rung.jpg";
    const [first, second, third, valid, broken] = ["a", "b", "c", "d", "e"].map(
      (name) => "https://example.test/" + name + ".jpg",
    );
    await show(tmdb, [first, second]);
    assert.match((await load(tmdb, 1280, 720)).className, /opacity-100/);
    assert.equal(find(first), undefined);
    await show(first, [second, third, valid]);
    await load(first, 900, 500);
    assert.match((await load(second, 800, 450)).className, /opacity-0\b/);
    assert.match((await load(third, 900, 400)).className, /opacity-0\b/);
    assert.match((await load(valid, 1920, 1080)).className, /opacity-100/);
    await show(broken, [valid]);
    await act(async () => {
      find(broken)!.dispatchEvent(new dom.window.Event("error"));
    });
    assert.match((await load(valid, 1920, 1080)).className, /opacity-100/);
  } finally {
    await act(async () => root.unmount());
    dom.window.close();
    for (const [key, desc] of old) {
      if (desc) Object.defineProperty(scope, key, desc);
      else Reflect.deleteProperty(scope, key);
    }
  }
});
