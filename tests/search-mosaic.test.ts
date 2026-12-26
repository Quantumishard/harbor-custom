import test from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import { prepareSearchMosaic } from "../src/views/big-picture/search/search-mosaic";
import { flushPromises } from "./helpers/hook-harness";

test("returning to Search reuses only a fully decoded mosaic with the same posters, profile and page color", async (t) => {
  const { window } = new JSDOM("", { pretendToBeVisual: true, url: "https://example.org" });
  const { document } = window;
  let count = 0;
  class Image {
    src = "";
    naturalWidth = 1;
    async decode() {
      count++;
      if (this.src === "missing") throw Error("missing");
    }
  }
  const mocks = {
    Image,
    document,
    window,
    localStorage: window.localStorage,
    getComputedStyle: window.getComputedStyle.bind(window),
  };
  const descriptors = Object.getOwnPropertyDescriptors(globalThis);
  t.after(() => {
    document.dispatchEvent(new window.Event("visibilitychange"));
    window.close();
    for (const key of Object.keys(mocks)) {
      if (descriptors[key]) Object.defineProperty(globalThis, key, descriptors[key]);
      else Reflect.deleteProperty(globalThis, key);
    }
  });
  Object.assign(globalThis, mocks);
  const noop = () => {};
  Object.defineProperty(window.HTMLCanvasElement.prototype, "getContext", {
    value: () => ({
      save: noop,
      restore: noop,
      translate: noop,
      rotate: noop,
      scale: noop,
      fillRect: noop,
      drawImage: noop,
      createRadialGradient: () => ({ addColorStop: noop }),
    }),
  });
  const open = async (posters = ["a", "b"], color = "black") => {
    const wall = document.createElement("div");
    wall.style.setProperty("--bp-page", color);
    document.body.append(wall);
    const close = prepareSearchMosaic(wall, false, posters);
    await flushPromises();
    const canvas = wall.firstElementChild;
    assert.ok(canvas);
    close?.();
    wall.remove();
    return canvas;
  };
  const first = await open();
  assert.equal(await open(), first);
  assert.equal(count, 2);
  assert.notEqual(await open(["a", "b"], "white"), first);
  const changed = await open(["a", "c"]);
  window.localStorage.setItem(
    "harbor.profiles.v1",
    JSON.stringify({ profiles: [{ id: "other" }], activeId: "other" }),
  );
  assert.notEqual(await open(["a", "c"]), changed);
  const partial = await open(["a", "missing"]);
  assert.notEqual(await open(["a", "missing"]), partial);
});
