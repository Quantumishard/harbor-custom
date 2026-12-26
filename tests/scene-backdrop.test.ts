import assert from "node:assert/strict";
import test from "node:test";
import { JSDOM } from "jsdom";
import { freezeSceneBackdrop, registerSceneCanvas } from "../src/lib/scene/scene-backdrop";

function withBackdrop(run: (button: HTMLButtonElement, idle: () => void) => void, fail = false) {
  const { window } = new JSDOM("<main data-scene-home><canvas></canvas></main><button></button>");
  const { document } = window;
  const canvas = document.querySelector("canvas")!;
  Object.defineProperties(canvas, { offsetWidth: { value: 1920 }, offsetHeight: { value: 1080 } });
  const button = document.querySelector("button")!;
  button.style.backdropFilter = "blur(20px)";
  let pending: (() => void) | undefined;
  const renderer = {
    canvas,
    once: (_: string, draw: () => void) => {
      pending = draw;
    },
    off: (_: string, draw: () => void) => {
      if (pending === draw) pending = undefined;
    },
    requestRender() {},
  };
  registerSceneCanvas(renderer as unknown as Parameters<typeof registerSceneCanvas>[0]);
  const mocks = {
    document,
    innerWidth: 1920,
    innerHeight: 1080,
    getComputedStyle: (el: HTMLElement) =>
      el === button
        ? button.style
        : { filter: el.style.filter || "none", willChange: el.style.willChange || "auto" },
  };
  const saved = Object.getOwnPropertyDescriptors(globalThis);
  try {
    Object.assign(globalThis, mocks);
    Object.defineProperty(window.HTMLCanvasElement.prototype, "getContext", {
      value: () => ({
        filter: "none",
        fillRect() {},
        drawImage(source: HTMLCanvasElement) {
          assert.equal(source, canvas);
          assert.equal(this.filter, "blur(4px)");
          if (fail) throw new Error("context lost");
        },
      }),
    });
    run(button, () => pending?.());
  } finally {
    window.close();
    for (const key of Object.keys(mocks)) {
      if (saved[key]) Object.defineProperty(globalThis, key, saved[key]);
      else Reflect.deleteProperty(globalThis, key);
    }
  }
}

test("search keeps live blur until the scene has a frame and releases the snapshot on close", () => {
  withBackdrop((button, idle) => {
    const close = freezeSceneBackdrop(button);
    assert.ok(close);
    assert.equal(button.dataset.sceneFrozen, undefined);
    idle();
    assert.equal(button.dataset.sceneFrozen, "");
    assert.equal(button.querySelector("canvas")?.getAttribute("aria-hidden"), "true");
    close();
    assert.equal(button.childElementCount, 0);
    assert.equal(button.dataset.sceneFrozen, undefined);
    freezeSceneBackdrop(button)?.();
    idle();
    assert.equal(button.childElementCount, 0);
  });
});

test("failed WebGL copies preserve the original search backdrop", () => {
  withBackdrop((button, idle) => {
    const close = freezeSceneBackdrop(button);
    assert.ok(close);
    idle();
    assert.equal(button.dataset.sceneFrozen, undefined);
    assert.equal(button.childElementCount, 0);
    close();
  }, true);
});

test("search freezes translated scroll pages only where their content is visible", () => {
  withBackdrop((button, idle) => {
    const page = document.querySelector("main")!;
    page.removeAttribute("data-scene-home");
    const port = document.createElement("div");
    port.dataset.sceneScroll = "";
    port.append(page.querySelector("canvas")!);
    page.append(port);
    const row = document.createElement("div");
    row.dataset.sceneRange = "";
    row.append(document.createElement("div"));
    row.firstElementChild!.setAttribute("data-scene-ready", "");
    page.append(row);
    row.getBoundingClientRect = () => ({ top: 1200, bottom: 1750, width: 1500 }) as DOMRect;
    assert.equal(freezeSceneBackdrop(button), undefined);
    row.getBoundingClientRect = () => ({ top: 250, bottom: 1000, width: 1500 }) as DOMRect;
    const release = freezeSceneBackdrop(button);
    assert.ok(release);
    idle();
    assert.equal(button.dataset.sceneFrozen, "");
    release();
    page.dataset.searchOverlay = "";
    assert.equal(freezeSceneBackdrop(button), undefined);
  });
});

test("search blurs a mixed page behind the portal and releases the layer on close", () => {
  withBackdrop((button) => {
    const page = button.previousElementSibling as HTMLElement;
    page.id = "root";
    page.removeAttribute("data-scene-home");
    button.style.backdropFilter = "blur(14px)";
    const release = freezeSceneBackdrop(button);
    assert.equal(page.style.filter, "blur(14px)");
    assert.equal(page.style.willChange, "filter");
    assert.equal(button.dataset.sceneFrozen, "");
    release?.();
    assert.equal(page.style.filter, "");
    assert.equal(page.style.willChange, "");
    assert.equal(button.dataset.sceneFrozen, undefined);
    page.style.filter = "contrast(0.9)";
    assert.equal(freezeSceneBackdrop(button), undefined);
    page.style.filter = "";
    page.append(document.createElement("video"));
    assert.equal(freezeSceneBackdrop(button), undefined);
    page.replaceChildren(button);
    assert.equal(freezeSceneBackdrop(button), undefined);
  });
});

test("search ignores the catalog buffer while the hero still covers the screen", () => {
  withBackdrop((button, idle) => {
    const band = button.previousElementSibling!;
    band.removeAttribute("data-scene-home");
    band.setAttribute("data-scene-range", "");
    const port = document.createElement("div");
    port.dataset.sceneScroll = "";
    port.append(band.querySelector("canvas")!);
    band.before(port);
    const rail = document.createElement("button");
    band.append(rail);
    let top = 910;
    band.getBoundingClientRect = () =>
      ({ top, bottom: top + 1575, width: 1920, height: 1575 }) as DOMRect;
    assert.equal(freezeSceneBackdrop(button), undefined);
    top = -220;
    assert.equal(freezeSceneBackdrop(button), undefined);
    rail.dataset.sceneReady = "true";
    const close = freezeSceneBackdrop(button);
    idle();
    assert.equal(button.dataset.sceneFrozen, "");
    close?.();
  });
});
