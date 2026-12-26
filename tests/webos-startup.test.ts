import assert from "node:assert/strict";
import test from "node:test";
import {
  firstScreenReady,
  waitForWebOsHome,
  visibleWebOsHome,
  keepWebOsScriptActive,
  needsWebOsScriptKeepAlive,
} from "../src/lib/webos-startup";

test("webOS keeps the main script active on engines with foreground parking", () => {
  for (const major of [87, 94, 108, 120, 129]) {
    assert.equal(
      needsWebOsScriptKeepAlive("Mozilla/5.0 (Web0S) Chrome/" + major + ".0.0.0 Safari/537.36"),
      true,
    );
  }
  for (const ua of ["", "Web0S", "Chrome/79.0", "Chrome/130.0", "Chrome/132.0"]) {
    assert.equal(needsWebOsScriptKeepAlive(ua), false);
  }
});

test("webOS script reads run only once while visible and stop on disposal", () => {
  const page = Object.assign(new EventTarget(), { hidden: true });
  const timers = new Set<number>();
  let next = 0;
  const dispose = keepWebOsScriptActive(page, {
    setInterval(fn, ms) {
      assert.ok(ms !== undefined && ms > 0 && ms < 2000);
      if (typeof fn === "function") fn();
      timers.add(next);
      return next++;
    },
    clearInterval(id) {
      if (id !== undefined) timers.delete(id);
    },
  });
  function visibility(hidden: boolean) {
    page.hidden = hidden;
    page.dispatchEvent(new Event("visibilitychange"));
  }
  assert.equal(timers.size, 0);
  visibility(false);
  visibility(false);
  assert.deepEqual([...timers], [0]);
  visibility(true);
  assert.equal(timers.size, 0);
  visibility(false);
  assert.deepEqual([...timers], [1]);
  dispose();
  visibility(false);
  assert.equal(timers.size, 0);
});

function image(top: number, left: number, complete: boolean, naturalWidth = 240) {
  return {
    complete,
    naturalWidth,
    getBoundingClientRect: () => ({
      top,
      left,
      bottom: top + 300,
      right: left + 200,
      width: 200,
      height: 300,
    }),
  };
}

function ready(...images: ReturnType<typeof image>[]) {
  return firstScreenReady({ querySelectorAll: () => images } as unknown as Element, 1920, 1080);
}

test("the webOS splash waits for first-screen artwork, including partially visible cards", () => {
  assert.equal(ready(), false);
  assert.equal(ready(image(20, 20, true), image(1079, 1919, false)), false);
  assert.equal(ready(image(20, 20, true), image(1080, 0, false), image(0, 1920, false)), true);
});

test("failed posters don't keep the splash up when real artwork is ready", () => {
  assert.equal(ready(image(0, 0, true, 0)), false);
  assert.equal(ready(image(0, 0, true, 0), image(0, 200, true)), true);
});

test("the boot animation follows the live scene even when a DOM hero or parked page comes first", () => {
  const candidate = (scene: boolean, hidden = false) =>
    ({
      offsetWidth: 1920,
      closest: () => (hidden ? {} : null),
      hasAttribute: (name: string) => name === "data-scene-home" && scene,
    }) as unknown as HTMLElement;
  const hero = candidate(false),
    hidden = candidate(true, true),
    scene = candidate(true);
  assert.equal(visibleWebOsHome([hidden, hero, scene]), scene);
  assert.equal(visibleWebOsHome([hidden, hero]), hero);
  assert.equal(visibleWebOsHome([hidden]), undefined);
});

test("Standard launch waits for visible artwork and only the on-screen catalog", () => {
  const hero = image(40, 0, true);
  const range = (y: number, ready = false) => ({
    ...image(y, 0, false),
    dataset: { sceneCatalog: "standard-home", sceneReady: ready ? "true" : undefined },
  });
  assert.equal(ready(hero, range(1300)), true);
  assert.equal(ready(hero, range(970)), false);
  assert.equal(ready(range(150, true)), true);
  assert.equal(ready(image(30, 0, false), range(800, true)), false);
  const main = {
    offsetWidth: 1680,
    closest: () => null,
    hasAttribute: (name: string) => name === "data-home-page",
  };
  const nested = {
    ...main,
    hasAttribute: (name: string) => name === "data-scene-home",
    dataset: range(1300).dataset,
  };
  assert.equal(visibleWebOsHome([main, nested] as unknown as HTMLElement[]), main);
});

test("a player opened during Big Picture boot releases the splash without waiting for Home", () => {
  const saved = Object.getOwnPropertyDescriptors(globalThis);
  let tick: (() => void) | undefined;
  let player = false;
  let ready = 0;
  try {
    Object.assign(globalThis, {
      window: Object.assign(new EventTarget(), {
        setInterval(fn: () => void) {
          tick = fn;
          return 1;
        },
        clearInterval() {
          tick = undefined;
        },
      }),
      document: {
        querySelectorAll: () => [],
        querySelector(selector: string) {
          return selector.includes("[data-bp-root]") ||
            (player && selector.includes("[data-player-video-mount]"))
            ? {}
            : null;
        },
      },
    });
    waitForWebOsHome(() => ready++);
    tick!();
    assert.equal(ready, 0);
    player = true;
    tick!();
    assert.equal(ready, 1);
    assert.equal(tick, undefined);
  } finally {
    for (const key of ["window", "document"] as const) {
      if (saved[key]) Object.defineProperty(globalThis, key, saved[key]);
      else Reflect.deleteProperty(globalThis, key);
    }
  }
});
