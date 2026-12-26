import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";
import { installAbortMethods } from "../src/lib/abort-methods.ts";
import { adjacentPoster } from "../src/lib/keyboard-navigation/poster-grid.ts";
import { bpCatalogWindow, BpRail } from "../src/views/big-picture/bp-rail.tsx";
import { hookHarness } from "./helpers/hook-harness.ts";

import { glideBpTrack, bpTrackGliding } from "../src/views/big-picture/bp-track-glide.ts";
import { bpCardArt, bpHeroArt } from "../src/views/big-picture/bp-art.ts";

test("webOS glides the strip after a single final scroll and cancels on repeat", (t) => {
  const before = globalThis.getComputedStyle;
  t.after(() => {
    globalThis.getComputedStyle = before;
  });
  globalThis.getComputedStyle = () => ({ direction: "ltr" });
  const transforms = [];
  let cancelled = 0;
  const track = {
    firstElementChild: {
      hasAttribute: (name) => name === "data-bp-strip",
      animate: (frames) => {
        transforms.push(frames[0].transform);
        return {
          cancel() {
            cancelled++;
          },
        };
      },
    },
    scrollWidth: 1800,
    clientWidth: 600,
    scrollLeft: 180,
  };
  glideBpTrack(track, 400, false);
  assert.equal(track.scrollLeft, 400);
  assert.equal(bpTrackGliding(track), false);
  assert.deepEqual(transforms, ["translate3d(220px,0,0)"]);
  glideBpTrack(track, 1600, true);
  assert.equal(track.scrollLeft, 1200);
  assert.equal(cancelled, 1);
});

test("a webOS resume tile uses card art without reducing its backdrop", (t) => {
  const before = globalThis.document;
  t.after(() => {
    globalThis.document = before;
  });
  globalThis.document = {
    documentElement: {
      dataset: { harborWebos: "" },
      hasAttribute: (key) => key === "data-harbor-webos",
    },
  };
  const url = "https://images.metahub.space/background/large/tt1/img";
  assert.equal(bpCardArt(url, 442), url.replace("large", "small"));
  assert.equal(bpHeroArt(url), url);
  const banner = "https://media.kitsu.app/anime/cover_images/42/large.jpg?v=3";
  assert.equal(bpCardArt(banner, 576, 324), banner.replace("large", "small"));
  assert.equal(bpCardArt(banner, 576), banner);
  assert.equal(bpCardArt(banner, 576, 420), banner);
  assert.equal(bpCardArt(banner, 1920, 324), banner);
  const other = banner.replace("media.kitsu.app", "example.org");
  assert.equal(bpCardArt(other, 576, 324), other);
  assert.equal(bpHeroArt(banner), banner);
});

test("webOS keeps six populated catalogs each way plus the restore target", () => {
  const entries = Array.from({ length: 60 }, (_, i) => ({
    key: String(i),
    catalogCards: i % 2 === 0,
  }));
  assert.deepEqual(
    [...bpCatalogWindow(entries, 30, 2)].sort((a, b) => a - b),
    [2, 18, 20, 22, 24, 26, 28, 30, 32, 34, 36, 38, 40, 42],
  );
  assert.deepEqual([...bpCatalogWindow(entries, 0, 56)], [0, 56, 2, 4, 6, 8, 10, 12]);
  const short = entries.slice(0, 32);
  assert.ok(bpCatalogWindow(short, 0, 0).has(30));
  assert.ok(bpCatalogWindow(short, 30, 30).has(0));
  const prior = bpCatalogWindow(entries, 30, 2);
  const next = bpCatalogWindow(entries, 32, 2, prior);
  assert.ok(next.has(18));
  assert.ok(next.has(44));
  assert.ok(!bpCatalogWindow(entries, 36, 2, next).has(18));
  assert.deepEqual([...bpCatalogWindow(entries, 58, 58)], [58, 56, 54, 52, 50, 48, 46]);
});

test("Discover mounts the visible bands and a returning viewer's destination before focus", (t) => {
  const original = Object.getOwnPropertyDescriptor(globalThis, "document");
  t.after(() => {
    if (original) Object.defineProperty(globalThis, "document", original);
    else delete globalThis.document;
  });
  globalThis.document = { documentElement: { dataset: { harborWebos: "" } } };
  const entries = Array.from({ length: 13 }, (_, i) => ({ key: String(i), node: `band-${i}!` }));
  function firstPaint(restoreIndex, independentFocus = false) {
    return renderToStaticMarkup(
      createElement(BpRail, {
        entries,
        activeRow: 0,
        railShift: 0,
        lookahead: 4,
        railRef: { current: null },
        restoreIndex,
        independentFocus,
      }),
    );
  }
  const fresh = firstPaint(-1);
  assert.ok(fresh.includes("band-2!"));
  assert.ok(!fresh.includes("band-3!"));
  assert.ok(firstPaint(9).includes("band-9!"));
  assert.ok(firstPaint(undefined).includes("band-6!"));
  // Discover still needs its heading to follow focus after the last row mounts.
  assert.ok(!firstPaint(12).includes("data-bp-resident"));
  assert.ok(firstPaint(12, true).includes('data-bp-resident="true"'));
});

function webOsArtwork(clock = { setTimeout() {}, clearTimeout() {} }) {
  const { outputText } = ts.transpileModule(
    readFileSync("src/views/big-picture/bp-ring-motion.ts", "utf8"),
    {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    },
  );
  const api = {};
  const frames = new Map();
  let id = 0;
  const run = new Function(
    "require",
    "exports",
    "window",
    "document",
    "requestAnimationFrame",
    "cancelAnimationFrame",
    outputText,
  );
  run(
    () => ({
      isWebOsTv: () => true,
      isTvBuild: () => true,
      bpArtSweep: () => ({ distance: (image) => image.distance ?? 0, done() {} }),
    }),
    api,
    clock,
    { querySelector: () => null },
    (fn) => {
      frames.set(++id, fn);
      return id;
    },
    (key) => frames.delete(key),
  );
  const next = () => {
    assert.equal(frames.size, 1);
    const [key, fn] = frames.entries().next().value;
    frames.delete(key);
    fn(key * 16);
  };
  return { api, next, frames };
}

test("webOS bounds idle GL probes while another surface renders", () => {
  const src = readFileSync(new URL("../src/lib/lightning-engine.ts", import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(src, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  });
  const api = {},
    pending = new Map();
  let now = 0,
    probes = 0,
    moving = false,
    memory = 0,
    sweeps = 0,
    id = 0;
  class Renderer {
    warmNext() {
      return true;
    }
    on(_event, fn) {
      this.render = fn;
    }
    off() {}
    destroy() {}
    maintain() {
      probes++;
    }
    memoryInfo() {
      return { memUsed: memory, criticalThreshold: 100 };
    }
    cleanup() {
      sweeps++;
    }
  }
  const clock = {
    setTimeout(run, ms) {
      pending.set(++id, { run, ms });
      return id;
    },
    clearTimeout(key) {
      pending.delete(key);
    },
  };
  new Function("require", "exports", "window", "performance", outputText)(
    () => ({ Renderer, isPageMoving: () => moving }),
    api,
    clock,
    { now: () => now },
  );
  const options = { renderEngine: api.WebGlCoreRenderer, fontEngines: [api.SdfTextRenderer] };
  const strip = new api.RendererMain(options),
    rail = new api.RendererMain(options);
  assert.equal(strip.warmNext(), false, "CSS surfaces need no speculative font shader");
  function fire(busy, step = false) {
    assert.equal(pending.size, 1);
    const [key, { run, ms }] = pending.entries().next().value;
    pending.delete(key);
    now += ms;
    if (busy) rail.render();
    if (step) api.noteSceneTransition();
    run();
  }
  strip.maintain();
  fire(true);
  assert.equal(probes, 0);
  fire(false);
  assert.equal(probes, 1);
  strip.render();
  assert.equal(pending.size, 0);
  strip.maintain();
  const start = now;
  while (probes === 1 && now - start < 2500) fire(true);
  assert.ok(now - start <= 2500);
  assert.equal(probes, 2);
  moving = true;
  fire(false);
  assert.equal(sweeps, 0);
  moving = false;
  fire(false);
  assert.equal(sweeps, 1);
  moving = true;
  strip.maintain();
  for (let i = 0; i < 15; i++) fire(false);
  assert.equal(probes, 2);
  moving = false;
  fire(false);
  assert.equal(probes, 2);
  memory = 100;
  fire(false);
  assert.equal(probes, 3);
  memory = 0;
  moving = false;
  strip.maintain();
  api.noteSceneTransition();
  fire(false);
  assert.equal(probes, 3);
  fire(false);
  assert.equal(probes, 4);
  // A D-pad glide does not dispatch a scroll event. The idle strip must
  // yield to it even when the delayed texture sweep is already queued.
  fire(true, true);
  assert.equal(sweeps, 1);
  for (let i = 0; i < 4 && pending.size; i++) fire(false);
  assert.equal(sweeps, 2);
  strip.maintain();
  for (let i = 0; i < 4; i++) fire(true, true);
  assert.equal(probes, 4);
  memory = 100;
  fire(true, true);
  assert.equal(probes, 5);
  memory = 0;
  strip.maintain();
  rail.maintain();
  const due = Array.from(pending);
  assert.equal(due.length, 2);
  now += 1000;
  for (const [key, { run }] of due) {
    pending.delete(key);
    run();
  }
  assert.equal(probes, 6);
  strip.destroy();
  fire(false);
  assert.equal(probes, 7);
  rail.destroy();
  assert.equal(pending.size, 0);
});
test("webOS only commits the latest hero and band after the last remote move", () => {
  const timers = new Map();
  let id = 0;
  const { api } = webOsArtwork({
    setTimeout(fn) {
      timers.set(++id, fn);
      return id;
    },
    clearTimeout(token) {
      timers.delete(token);
    },
  });
  const target = { closest: () => null };
  const changes = [];
  const hero = api.bpSettledUpdate(() => changes.push("hero"));
  const band = api.bpSettledUpdate(() => changes.push("band"));
  const closed = api.bpSettledUpdate(() => changes.push("closed"));
  api.markBpRingMoved(target);
  hero.schedule(420);
  band.schedule(440);
  closed.schedule(440);
  api.markBpRingMoved(target);
  hero.schedule(420);
  closed.dispose();
  assert.equal(timers.size, 1);
  assert.deepEqual(changes, []);
  for (const run of timers.values()) run();
  assert.deepEqual(changes, ["hero", "band"]);
  hero.dispose();
  band.dispose();
});

test("webOS paces new search art and never installs a superseded result", async () => {
  const { api, next, frames } = webOsArtwork();
  const images = Array.from({ length: 10 }, (_, index) => ({
    dataset: {},
    isConnected: true,
    distance: index === 9 ? 1 : 0,
  }));
  images.forEach((image, index) => api.bpArtSrc(image, String(index)));
  await Promise.resolve();
  const loaded = () => images.filter((image) => image.src).length;
  assert.ok(loaded() <= 3);
  next();
  assert.equal(loaded(), 3);
  api.bpArtSrc(images[7], "replacement");
  images[8].isConnected = false;
  for (let i = 0; i < 6 && frames.size; i++) next();
  assert.equal(loaded(), 8);
  assert.equal(images[7].src, "replacement");
  assert.equal(images[9].src, undefined);
  assert.equal(frames.size, 0);
});

test("webOS starts the focused poster first and stops loading neighbours on a new move", () => {
  const { api, next, frames } = webOsArtwork();
  function tile() {
    const image = { isConnected: true, dataset: {} };
    return {
      image,
      isConnected: true,
      closest: () => true,
      hasAttribute: () => true,
      querySelector: () => image,
    };
  }
  const first = tile(),
    neighbour = tile(),
    other = tile();
  first.nextElementSibling = neighbour;
  api.markBpRingMoved(first);
  api.bpArtSrc(first.image, "first");
  api.bpArtSrc(neighbour.image, "neighbour");
  api.bpArtSrc(other.image, "other");
  api.markBpRingMoved(first);
  next();
  assert.equal(first.image.src, "first");
  assert.equal(neighbour.image.src, undefined);
  api.markBpRingMoved(other);
  next();
  assert.equal(other.image.src, "other");
  assert.equal(neighbour.image.src, undefined);
  api.markBpRingMoved(first);
  next();
  assert.equal(neighbour.image.src, "neighbour");
  assert.equal(neighbour.image.loading, "eager");
  assert.equal(frames.size, 0);
});

function bootWebOs(nativeAspect, posters = [], walls = []) {
  class Style {
    properties = new Map();
    setProperty(key, value) {
      this.properties.set(key, value);
    }
    getPropertyValue(key) {
      return this.properties.get(key) ?? "";
    }
    removeProperty(key) {
      this.properties.delete(key);
    }
  }
  const sources = ["../src/lib/older-engines.ts", "../src/main-webos.ts"].map(
    (file) =>
      ts.transpileModule(readFileSync(new URL(file, import.meta.url), "utf8"), {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
      }).outputText,
  );
  const run = new Function(
    "require",
    "exports",
    "CSS",
    "CSSStyleDeclaration",
    "window",
    "crypto",
    "document",
    "Image",
    sources
      .map((source) => `{${source}}`)
      .join("\n")
      .replaceAll("import.meta.hot", "undefined"),
  );
  run(
    () => ({
      installAbortMethods,
      prefetchCustomThemes: () => {},
      watchRemovedImages: () => () => {},
      bpIntroPoolLoad: () => posters,
      bpCardArt: (url, width) => url.replace("original", "w" + width),
    }),
    {},
    { supports: () => nativeAspect },
    Style,
    { addEventListener() {} },
    { randomUUID() {} },
    {
      getElementById: (id) =>
        id === "harbor-boot" ? { prepend: (wall) => walls.push(wall) } : null,
      createElement: () => ({
        children: [],
        append(img) {
          this.children.push(img);
        },
      }),
    },
    class Image {},
  );
  return new Style();
}

test("webOS launch reuses a bounded set of thumbnails and skips an empty cache", () => {
  const walls = [];
  bootWebOs(false, [], walls);
  assert.equal(walls.length, 0);
  const posters = Array.from({ length: 96 }, (_, i) => "https://example.org/original/" + i);
  bootWebOs(false, ["http://example.org/insecure", ...posters], walls);
  assert.equal(walls.length, 1);
  assert.equal(walls[0].children.length, 15);
  assert.equal(walls[0].children[0].src, "https://example.org/w180/0");
});

test("legacy webOS reserves focusable boxes before artwork loads", () => {
  const style = bootWebOs(false);
  style.width = "clamp(268px, 23vw, 452px)";
  style.aspectRatio = "16 / 9";
  assert.equal(
    style.getPropertyValue("--ratio-card-height"),
    "calc(clamp(268px, 23vw, 452px) * 0.5625)",
  );
  style.width = "100%";
  style.aspectRatio = "2 / 3";
  assert.equal(style.getPropertyValue("--ratio-card-height"), "");
  assert.equal(style.getPropertyValue("--ratio-height"), "150%");
  style.aspectRatio = "";
  assert.equal(style.properties.size, 0);
});

test("modern webOS leaves native card sizing untouched", () => {
  const style = bootWebOs(true);
  style.width = "220px";
  style.aspectRatio = "2 / 3";
  assert.equal(style.properties.size, 0);
  assert.equal(
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(style), "aspectRatio"),
    undefined,
  );
});

test("webOS animates deliberate row changes but compensates a late resize immediately", () => {
  let resize, focus;
  let reduce = false;
  class Cell {
    closest() {
      return row;
    }
  }
  const cell = new Cell();
  const row = { dataset: { bpRailRow: "1" }, offsetTop: 500 };
  const moves = [];
  const rail = {
    parentElement: {
      hasAttribute: (name) => name === "data-bp-viewport",
      scrollHeight: 2900,
      clientHeight: 900,
      scrollTo: (options) => moves.push(options),
    },
    style: {},
    querySelector: () => cell,
    querySelectorAll: () => [row],
    addEventListener(_, fn) {
      focus = fn;
    },
    removeEventListener() {},
  };
  const hook = hookHarness(
    "src/views/big-picture/use-bp-rail.ts",
    "useBpRail",
    {
      "@/lib/keyboard-navigation/webos-scroll": {
        scrollWebOsRow: (page, top, behavior) => page.scrollTo({ top, behavior }),
      },
      "@/lib/platform": { isWebOsTv: () => true, isTvBuild: () => true },
      "./bp-focus-core": {},
      "./bp-ring-motion": {},
      "./use-bp-sections": { publishBpBand() {} },
    },
    {
      HTMLElement: Cell,
      window: { matchMedia: () => ({ matches: reduce }) },
      ResizeObserver: class {
        constructor(fn) {
          resize = fn;
        }
        observe() {}
        disconnect() {}
      },
    },
  );
  hook.render("empty").railRef.current = rail;
  hook.render("loaded");
  const move = (index, top) => {
    row.dataset.bpRailRow = String(index);
    row.offsetTop = top;
    focus({ target: cell });
    assert.deepEqual(moves.at(-1), { top, behavior: "smooth" });
  };
  move(2, 900);
  const count = moves.length;
  resize();
  assert.equal(moves.length, count);
  row.offsetTop += 190;
  resize();
  assert.deepEqual(moves.at(-1), { top: 1090, behavior: "auto" });
  move(3, 1500);
  rail.dataset = { bpResident: "true" };
  move(4, 1700);
  assert.equal(hook.render("loaded").activeRow, 3);
  rail.dataset = {};
  reduce = true;
  row.offsetTop = 1800;
  row.dataset.bpRailRow = "5";
  focus({ target: cell });
  assert.deepEqual(moves.at(-1), { top: 1800, behavior: "auto" });
  rail.parentElement.scrollHeight = 1219;
  resize();
  assert.deepEqual(moves.at(-1), { top: 319, behavior: "auto" });
  rail.parentElement.scrollHeight = 2900;
  resize();
  assert.deepEqual(moves.at(-1), { top: 1800, behavior: "auto" });
  hook.unmount();
});

test("flat webOS rows step in reading order and fall back for unavailable tiles", () => {
  class Tile {
    hasAttribute(name) {
      return name === "data-bp-tile";
    }
    closest() {
      return null;
    }
  }
  const noop = () => {};
  const track = { hasAttribute: (name) => name === "data-bp-linear" };
  const before = new Tile(),
    after = new Tile();
  const ring = Object.assign(new Tile(), {
    parentElement: track,
    previousElementSibling: before,
    nextElementSibling: after,
  });
  let direction = "ltr",
    measured = 0;
  const moves = [];
  const hook = hookHarness(
    "src/views/big-picture/use-bp-focus.ts",
    "useBpFocusRoot",
    {
      "@/lib/keyboard-navigation/poster-grid": { adjacentPoster },
      "@/lib/platform": { isWebOsTv: () => true, isTvBuild: () => true },
      "@/lib/sfx": {},
      "./bp-restore": { restoreKeyOf: () => "" },
      "./bp-guide-key": {},
      "./bp-logic": {},
      "./bp-press": {},
      "./bp-row-see-all": { isBpRowSeeAll: () => false },
      "./onboarding/bp-onboard-key": {},
      "./queue/bp-queue-key": {},
      "./bp-focus-core": {
        NO_REVERT: noop,
        bpFocusScope: (r) => r,
        markBpInteracted: noop,
        currentBpFocus: () => ring,
        isBpMeasurable: (el) => !el.hidden,
        bpTrackScope: () => track,
        bpInSelfRail: () => true,
        applyBpFocus: (tile, opts) => {
          assert.ok(opts.adjacent);
          moves.push(tile);
          return true;
        },
        setBpAnchorFrom: noop,
        measureFocusables: () => {
          measured++;
          return [];
        },
        candidatesFor: () => [after],
        focusFirstOf: () => after,
      },
    },
    { HTMLElement: Tile, getComputedStyle: () => ({ direction }) },
  );
  const { move } = hook.render({ rootRef: { current: track }, enabled: false });
  move("right");
  direction = "rtl";
  move("right");
  assert.equal(moves[0], after);
  assert.equal(moves[1], before);
  assert.equal(measured, 0);
  before.hidden = true;
  move("right");
  assert.equal(measured, 1);
  hook.unmount();
});

test("late TV focus retries wait for layout and stop after the user navigates", () => {
  let mutate;
  let retry;
  let seq = 0;
  let marked = null;
  const pending = new Set();
  const focus = [];
  const noop = () => {};
  const root = { querySelector: () => marked };
  const listeners = { addEventListener: noop, removeEventListener: noop };
  const hook = hookHarness(
    "src/views/big-picture/use-bp-focus.ts",
    "useBpFocusRoot",
    {
      "@/lib/keyboard-navigation/poster-grid": {},
      "@/lib/platform": { isWebOsTv: () => true, isTvBuild: () => true },
      "@/lib/sfx": {},
      "./bp-restore": { readBpPosition: noop },
      "./bp-guide-key": {},
      "./bp-logic": {},
      "./bp-press": { bpPressOff: noop },
      "./bp-row-see-all": {},
      "./onboarding/bp-onboard-key": {},
      "./queue/bp-queue-key": {},
      "./bp-focus-core": {
        bpOverlayOpen: () => false,
        bpInteractionSeq: () => seq,
        bpFocusScope: (r) => r,
        currentBpFocus: () => null,
        bpFirstFocusable: () => null,
        resetBpAnchor: noop,
        setBpRailRoute: noop,
        setBpFocus: (el) => focus.push(el),
        afterBpLayout: (target, fn) => {
          assert.equal(target, root);
          pending.add(fn);
          return () => pending.delete(fn);
        },
      },
    },
    {
      window: {
        ...listeners,
        setInterval: (fn) => {
          retry = fn;
        },
        clearInterval: noop,
        clearTimeout: noop,
        requestAnimationFrame: () => assert.fail("focus measured before layout"),
      },
      document: listeners,
      MutationObserver: class {
        constructor(fn) {
          mutate = fn;
        }
        observe() {}
        disconnect() {}
      },
    },
  );
  const flush = () => {
    assert.equal(pending.size, 1);
    const [fn] = pending;
    pending.clear();
    fn();
  };
  hook.render({ enabled: true, rootRef: { current: root }, routeKey: "detail" });
  flush();
  marked = {};
  mutate();
  retry();
  assert.equal(focus.length, 0);
  flush();
  assert.deepEqual(focus, [marked]);
  mutate();
  seq++;
  flush();
  assert.equal(focus.length, 1);
  retry();
  assert.equal(pending.size, 0);
  hook.unmount();
});

test("late webOS backdrop work waits through repeat inputs and follows the final selection", () => {
  const timers = new Map();
  let id = 0;
  const { api } = webOsArtwork({
    setTimeout(fn) {
      timers.set(++id, fn);
      return id;
    },
    clearTimeout(token) {
      timers.delete(token);
    },
  });
  const target = { closest: () => null };
  let selected = "first";
  const frames = [];
  const publish = (title) =>
    api.bpBackdropHandoff(
      title,
      () => selected,
      () => frames.push(title),
    );
  publish("first");
  assert.deepEqual(frames, ["first"]);
  api.markBpRingMoved(target);
  publish("first");
  selected = "second";
  const cancel = publish("second");
  cancel();
  api.markBpRingMoved(target);
  publish("second");
  assert.deepEqual(frames, ["first"]);
  assert.equal(timers.size, 1);
  for (const run of timers.values()) run();
  assert.deepEqual(frames, ["first", "second"]);
  api.markBpRingMoved(target);
  for (const run of timers.values()) run();
  assert.deepEqual(frames, ["first", "second"]);
});
