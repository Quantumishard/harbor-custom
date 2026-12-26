import assert from "node:assert/strict";
import test from "node:test";
import { loadModule, readSource } from "../scripts/benchmark-discover.mjs";

function scrollActivity() {
  const timers = new Map();
  const attributes = new Set();
  let id = 0;
  const activity = loadModule(
    readSource("src/lib/scroll-activity.ts"),
    { "@/lib/platform": { isWebOsTv: () => false, isTvBuild: () => false } },
    {
      document: {
        documentElement: {
          hasAttribute: (name) => attributes.has(name),
          setAttribute: (name) => attributes.add(name),
          removeAttribute: (name) => attributes.delete(name),
        },
      },
      window: {
        setTimeout: (task) => (timers.set(++id, task), id),
        clearTimeout: (timer) => timers.delete(timer),
      },
    },
  );
  return {
    ...activity,
    attributes,
    settle: () => {
      const pending = [...timers.values()];
      timers.clear();
      pending.forEach((task) => task());
    },
  };
}

test("only an untouched scrollport can skip its initial position check", () => {
  const { notePagePosition, pagePosition } = scrollActivity();
  const feed = {};
  const restored = {};
  assert.equal(pagePosition(feed), undefined);
  notePagePosition(feed, "initial");
  assert.equal(pagePosition(feed), "initial");
  notePagePosition(restored, "moved");
  assert.equal(pagePosition(restored), "moved");
  assert.equal(pagePosition(feed), "initial");
  notePagePosition(feed, "moved");
  // Reactivating a parked page must not mark it as new.
  notePagePosition(feed, "initial");
  assert.equal(pagePosition(feed), "moved");
});

// The queue of row.tsx with the real scroll activity: how many cards does one frame build?
function cardsPerFrame(isScrollActive, webOS = false) {
  const source = readSource("src/components/row.tsx");
  const start = source.indexOf("const CARD_UPDATES_DURING_SCROLL");
  const end = source.indexOf("export type RowShape", start);
  assert.ok(start >= 0 && end > start);
  const frames = [];
  const { queueRowCardUpdate } = loadModule(
    source.slice(start, end),
    {},
    {
      isScrollActive,
      isWebOsTv: () => webOS,
      isTvBuild: () => webOS,
      startTransition: (task) => {
        if (!webOS || !isScrollActive()) task();
      },
      flushSync: (task) => task(),
      requestAnimationFrame: (task) => frames.push(task),
      cancelAnimationFrame: () => {},
    },
  );
  let built = 0;
  for (let i = 0; i < 20; i++) queueRowCardUpdate(() => built++);
  frames.shift()();
  return built;
}

test("LG prioritizes visible cards without forcing a synchronous commit during scrolling", () => {
  const source = readSource("src/components/row.tsx");
  const frames = [];
  const work = [];
  const { queueRowCardUpdate } = loadModule(
    source.slice(
      source.indexOf("const CARD_UPDATES_DURING_SCROLL"),
      source.indexOf("export type RowShape"),
    ),
    {},
    {
      isScrollActive: () => true,
      isWebOsTv: () => true,
      isTvBuild: () => true,
      startTransition: () => assert.fail("lookahead would starve during a continuous gesture"),
      flushSync: () => assert.fail("scrolling must not flush other React work"),
      requestAnimationFrame: (task) => frames.push(task),
      cancelAnimationFrame: () => {},
    },
  );
  const row = { current: false };
  queueRowCardUpdate(() => work.push("near"), row);
  queueRowCardUpdate(() => work.push("adjacent"), row);
  queueRowCardUpdate(() => work.push("another row"), { current: false });
  queueRowCardUpdate(() => work.push("section"));
  queueRowCardUpdate(() => work.push("visible"), { current: true });
  for (let i = 0; i < 3; i++) frames.shift()();
  assert.deepEqual(work, ["visible", "section", "near", "adjacent"]);
  frames.shift()();
  assert.equal(work.at(-1), "another row");
});

test("LG can mount an upcoming card during a wheel gesture even when transitions are stalled", () => {
  assert.equal(
    cardsPerFrame(() => true, true),
    1,
  );
  assert.equal(
    cardsPerFrame(() => false, true),
    6,
  );
});

test("cards are held back while the user scrolls, not while a page puts its saved position back", () => {
  const activity = scrollActivity();
  assert.equal(cardsPerFrame(activity.isScrollActive), 6);
  activity.noteScrollActivity(false);
  assert.equal(cardsPerFrame(activity.isScrollActive), 6);
  activity.noteScrollActivity();
  assert.equal(cardsPerFrame(activity.isScrollActive), 1);
  activity.settle();
  assert.equal(cardsPerFrame(activity.isScrollActive), 6);
  activity.noteScrollActivity(false);
  assert.equal(cardsPerFrame(activity.isScrollActive), 6, "the gesture before it is over");
});

test("a page that moves by itself still counts as moving for everything else", () => {
  const activity = scrollActivity();
  const ran = [];
  activity.noteScrollActivity(false);
  assert.equal(activity.isPageMoving(), true);
  assert.ok(activity.attributes.has("data-scrolling"));
  activity.runAfterScroll(() => ran.push("rating"));
  assert.deepEqual(ran, []);
  activity.settle();
  assert.deepEqual(ran, ["rating"]);
  assert.equal(activity.isPageMoving(), false);
  assert.equal(activity.attributes.size, 0);
});

// useScrollMemory on a page of the given height, with the saved position it opens at.
function openPage(saved, tv = false) {
  const { notePagePosition, pagePosition } = scrollActivity();
  const source = readSource("src/lib/view.tsx");
  const start = source.indexOf("function entranceShift(");
  const end = source.indexOf("\n}", source.indexOf("export function useScrollMemory", start));
  assert.ok(start >= 0 && end > start);
  const listeners = new Map();
  const keys = new Map();
  const notes = [];
  let resets = 0;
  const pending = { current: null };
  const cleanups = [];
  let close;
  let now = 5000;
  const scroller = {
    style: {},
    scrollTop: 0,
    scrollTo({ top }) {
      resets++;
      this.scrollTop = top;
    },
    clientHeight: 800,
    scrollHeight: 6000,
    closest: () => null,
    querySelectorAll: () => [],
    querySelector: () => null,
    addEventListener: (event, handler) => listeners.set(event, handler),
    removeEventListener: (event) => listeners.delete(event),
  };
  const { useScrollMemory } = loadModule(
    source.slice(start, end + 2),
    {},
    {
      isWebOsTv: () => tv,
      isTvBuild: () => tv,
      useViewActions: () => ({
        rememberScroll: () => {},
        recallScroll: () => saved,
        registerScrollSave: () => () => {},
      }),
      useSettings: () => ({ settings: { smoothScroll: false } }),
      useSmoothWheel: () => {},
      useRef: () => pending,
      useEffect: (effect) => cleanups.push(effect()),
      useScenePort: () => {},
      useLayoutEffect: (effect) => (close = effect()),
      notePagePosition,
      pagePosition,
      noteScrollActivity: (gesture) => notes.push(gesture),
      performance: { now: () => now },
      ResizeObserver: class {
        observe() {}
        unobserve() {}
        disconnect() {}
      },
      CSS: { escape: (value) => value },
      window: {
        setTimeout: () => 1,
        addEventListener: (event, handler) => keys.set(event, handler),
        removeEventListener: (event) => keys.delete(event),
      },
      clearTimeout: () => {},
    },
  );
  useScrollMemory("home", { current: scroller });
  return {
    scroller,
    position: () => pagePosition(scroller),
    listeners,
    keys,
    resets: () => resets,
    reactivate() {
      close();
      for (const cleanup of cleanups.splice(0)) cleanup?.();
      useScrollMemory("home", { current: scroller });
    },
    close() {
      close();
      for (const cleanup of cleanups) cleanup?.();
    },
    scrollEventAfter: (ms) => {
      now = 5000 + ms;
      listeners.get("scroll")();
      return notes.at(-1);
    },
  };
}

test("TV sidebar resets skip fresh layout and still reset scrolled and restored pages", () => {
  const page = openPage(null, true);
  assert.equal(page.position(), "initial");
  const reset = (p) => p.keys.get("harbor:scroll-top")({ detail: { view: "home" } });
  reset(page);
  reset(page);
  assert.equal(page.resets(), 0);
  page.scroller.scrollTop = 400;
  page.scrollEventAfter(40);
  assert.equal(page.position(), "moved");
  reset(page);
  assert.equal(page.scroller.scrollTop, 0);
  const restored = openPage({ fallback: 500, delta: 0 }, true);
  assert.equal(restored.position(), "moved");
  reset(restored);
  assert.equal(restored.scroller.scrollTop, 0);
  const desktop = openPage(null);
  assert.equal(desktop.position(), undefined);
  reset(desktop);
  assert.equal(desktop.resets(), 1);
});

test("the first scroll events of a page that opens at its saved position are not a gesture", () => {
  const page = openPage({ fallback: 1500, delta: 0 });
  assert.equal(page.scroller.scrollTop, 1500);
  assert.equal(page.scrollEventAfter(90), false, "the position that was put back");
  assert.equal(
    page.scrollEventAfter(600),
    false,
    "the anchor kept while rows replace placeholders",
  );
  assert.equal(page.scrollEventAfter(1500), true, "a gesture later on");
});

test("the first input of the user makes every scroll a gesture again", () => {
  for (const type of ["wheel", "pointerdown", "touchstart", "keydown"]) {
    const page = openPage({ fallback: 1500, delta: 0 });
    assert.equal(page.scrollEventAfter(90), false);
    (page.listeners.get(type) ?? page.keys.get(type))();
    assert.equal(page.scrollEventAfter(120), true, type);
    page.close();
    assert.equal(page.listeners.size + page.keys.size, 0);
  }
});

test("a page that opens at the top has nothing to put back, so every scroll is a gesture", () => {
  assert.equal(openPage(undefined).scrollEventAfter(90), true);
  assert.equal(openPage({ fallback: 0, delta: 0 }).scrollEventAfter(90), true);
});

test("hover previews ignore a page that moves, whoever moves it", () => {
  const source = readSource("src/lib/hover-preview/store.ts");
  assert.match(source, /hoverPreviewEnter\([\s\S]*?if \(isPageMoving\(\)\) return;/);
  assert.doesNotMatch(source, /isScrollActive/);
});

test("LG preview dwell requires movement on newly mounted cards and still honors remote focus", () => {
  class Card extends EventTarget {
    isConnected = true;
    matches() {
      return true;
    }
    querySelector() {
      return null;
    }
  }
  const timers = new Set();
  const api = loadModule(
    readSource("src/lib/hover-preview/store.ts"),
    {
      "../platform": { isWebOsTv: () => true, isTvBuild: () => true },
      "../scroll-activity": { isPageMoving: () => false },
      "./dismiss-listeners": { createDismissListeners: () => () => {} },
      "./preview-data": {},
      "./resume-index": {},
      "./timing": { DWELL_MS: 450 },
    },
    {
      document: { visibilityState: "visible", documentElement: { getAttribute: () => null } },
      HTMLElement: Card,
      window: {
        setTimeout: (fn) => {
          timers.add(fn);
          return fn;
        },
        clearTimeout: (fn) => timers.delete(fn),
        addEventListener: () => {},
      },
    },
  );
  api.setHoverPreviewGates({
    enabled: true,
    finePointer: true,
    viewClear: true,
    searchClosed: true,
    menuClosed: true,
  });
  const card = new Card();
  const move = () => card.dispatchEvent(Object.assign(new Event("pointermove"), { buttons: 0 }));
  api.hoverPreviewEnter({}, card);
  assert.equal(timers.size, 0);
  api.hoverPreviewLeave(card);
  move();
  assert.equal(timers.size, 0);
  api.hoverPreviewEnter({}, card);
  move();
  move();
  assert.equal(timers.size, 1);
  api.hoverPreviewLeave(card);
  assert.equal(timers.size, 0);
  api.hoverPreviewFocus({}, card);
  assert.equal(timers.size, 1);
  api.hoverPreviewBlur(card);
  assert.equal(timers.size, 0);
});

test("a sidebar reset waits for the inactive TV page to return to layout", () => {
  const page = openPage(null, true);
  page.scroller.scrollTop = 420;
  page.scrollEventAfter(50);
  page.scroller.closest = () => ({});
  for (let i = 0; i < 3; i++) page.keys.get("harbor:scroll-top")({ detail: { view: "home" } });
  assert.equal(page.resets(), 0);
  page.scroller.closest = () => null;
  page.reactivate();
  assert.equal(page.scroller.scrollTop, 0);
  assert.equal(page.resets(), 1);
  page.reactivate();
  assert.equal(page.resets(), 1);
  page.close();
});
