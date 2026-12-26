import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import test from "node:test";
import { JSDOM } from "jsdom";
import { getBootSplash, setBootSplash } from "../src/lib/boot-splash/handle.ts";
import { BOOT_HINTS_KEY } from "../src/lib/boot-splash/hints.ts";
import { LAUNCH_ANIMATION_KEY } from "../src/lib/boot-splash/preference.ts";
import { ARRIVAL_END_MS, BACKDROP_FADE_MS, LAND_MS } from "../src/lib/boot-splash/timeline.ts";
import { resetStartupTrace, startupSnapshot } from "../src/lib/startup-trace.ts";

// src/boot-splash.ts as the page runs it: the real index.html, its inline scripts, then the module.

const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const zooms: number[] = [];
(globalThis as Record<string, unknown>).__bootTestZooms = zooms;

// Tauri's API, faked: the webview keeps the zoom it is asked for. Unless a test says otherwise the
// main window's shown event fires as soon as its listener is in place and the timeline has no
// show time yet.
const tauri = { event: true, shownUnixMs: null as number | null, os: "windows" };
(globalThis as Record<string, unknown>).__bootTestTauri = tauri;
const module = (source: string) => ({
  url: `data:text/javascript,${encodeURIComponent(source)}`,
  shortCircuit: true,
});
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "@tauri-apps/api/webview") {
      return module(
        "export const getCurrentWebview = () => ({ setZoom: async (scale) => void globalThis.__bootTestZooms.push(scale) });",
      );
    }
    if (specifier === "@tauri-apps/api/event") {
      return module(
        "export const listen = async (event, cb) => { if (globalThis.__bootTestTauri.event) queueMicrotask(cb); return () => {}; };",
      );
    }
    if (specifier === "@tauri-apps/api/core") {
      return module(
        "export const invoke = async () => ({ processStartUnixMs: 0, windowShownUnixMs: globalThis.__bootTestTauri.shownUnixMs, windowShownElapsedMs: null });",
      );
    }
    return nextResolve(specifier, context);
  },
});

type FakeAnimation = {
  el: Element;
  options: KeyframeAnimationOptions;
  startTime: number | null;
  rates: number[];
  playbackRate: number;
  cancelled: boolean;
  onfinish: (() => void) | null;
  cancel(): void;
};

const FRAUNCES = { family: "Fraunces", status: "loaded", weight: "100 900", style: "normal" };
// Waits until `done` holds: the module's dynamic imports go through the test loader's thread,
// which takes longer on a busy machine. The limit only matters when something is broken.
async function settle(done: () => boolean, limitMs = 10_000): Promise<boolean> {
  const end = Date.now() + limitMs;
  while (!done() && Date.now() < end) await new Promise((resolve) => setTimeout(resolve, 5));
  return done();
}
let pages = 0;
const entriesByType = performance.getEntriesByType.bind(performance);

async function bootPage({
  label = null as string | null,
  hints = { bigPicture: false } as Record<string, unknown>,
  fonts = [] as unknown[],
  late = false,
  launch = "on",
  reduceMotion = false,
  /** The page was reloaded: what the browser's navigation entry says. */
  reloaded = false,
  hidden = false,
  /** The page cannot say how it was opened: the setup throws after the splash was handed over. */
  brokenNavigation = false,
} = {}) {
  const dom = new JSDOM(html, {
    url: "http://localhost/",
    runScripts: "outside-only",
    pretendToBeVisual: true,
  });
  const { window } = dom;
  // The page's timers run on a clock the test moves, never on real time.
  let clock = 0;
  let lastTimer = 0;
  const timers = new Map<number, { at: number; fn: () => void }>();
  window.setTimeout = ((fn: () => void, ms = 0) => {
    timers.set(++lastTimer, { at: clock + Math.max(0, ms), fn });
    return lastTimer;
  }) as never;
  window.clearTimeout = ((id: number) => void timers.delete(id)) as never;
  window.localStorage.setItem(BOOT_HINTS_KEY, JSON.stringify(hints));
  // Saved as on, so these tests do not lean on the switch's default.
  window.localStorage.setItem(LAUNCH_ANIMATION_KEY, launch);
  window.matchMedia = ((query: string) => ({
    media: query,
    matches: reduceMotion && query === "(prefers-reduced-motion: reduce)",
  })) as never;
  (window as unknown as { CSS: unknown }).CSS = { supports: () => true };
  if (label !== null) {
    (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {
      metadata: { currentWindow: { label } },
    };
    (window as unknown as Record<string, unknown>).__TAURI_OS_PLUGIN_INTERNALS__ = {
      platform: tauri.os,
    };
  }
  for (const script of window.document.querySelectorAll("script:not([src])")) {
    window.eval(script.textContent ?? "");
  }
  // Every listener the page puts on its window, and which of them it has taken off again.
  const listening = new Set<string>();
  const add = window.addEventListener.bind(window);
  const remove = window.removeEventListener.bind(window);
  window.addEventListener = ((type: string, listener: never, capture?: boolean) => {
    listening.add(`${type}${capture ? " (capture)" : ""}`);
    add(type, listener, capture);
  }) as never;
  window.removeEventListener = ((type: string, listener: never, capture?: boolean) => {
    listening.delete(`${type}${capture ? " (capture)" : ""}`);
    remove(type, listener, capture);
  }) as never;
  if (hidden) {
    Object.defineProperty(window.document, "visibilityState", {
      configurable: true,
      value: "hidden",
    });
  }
  performance.getEntriesByType = ((type: string) => {
    if (type !== "navigation") return entriesByType(type);
    if (brokenNavigation) throw new Error("no navigation entry");
    return [{ type: reloaded ? "reload" : "navigate" }];
  }) as never;
  const animations: FakeAnimation[] = [];
  window.Element.prototype.animate = function (
    this: Element,
    _keyframes: unknown,
    options: KeyframeAnimationOptions,
  ) {
    const animation: FakeAnimation = {
      el: this,
      options,
      startTime: null,
      rates: [],
      set playbackRate(rate: number) {
        this.rates.push(rate);
      },
      cancelled: false,
      onfinish: null,
      cancel() {
        this.cancelled = true;
      },
    };
    animations.push(animation);
    return animation as unknown as Animation;
  } as never;
  Object.defineProperty(window.document, "fonts", { configurable: true, value: fonts });
  for (const [name, value] of Object.entries({
    window,
    document: window.document,
    localStorage: window.localStorage,
    KeyboardEvent: window.KeyboardEvent,
    Event: window.Event,
    getComputedStyle: window.getComputedStyle.bind(window),
  })) {
    Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
  }
  if (late) {
    // The window showed after 3 s: index.html's fallback has faded the still logo in.
    for (const id of ["hb-mark-template", "hb-word-template"]) {
      window.document.getElementById(id)!.style.opacity = "1";
    }
  }
  resetStartupTrace();
  performance.clearMarks();
  setBootSplash(null);
  pages += 1;
  await import(`../src/boot-splash.ts?page=${pages}`);
  const splash = window.document.getElementById("harbor-boot")!;
  // A sail-in starts once the window is shown; a visible browser page counts as shown at once.
  if (!hidden) {
    const started = await settle(
      () =>
        splash.getAttribute("data-boot-mode") !== "sail" || getBootSplash()?.state !== "waiting",
    );
    assert.ok(started, "the sail-in started");
  }

  const body = window.document.body;
  return {
    window,
    animations,
    splash,
    listening: () => [...listening].sort(),
    show: () => {
      Object.defineProperty(window.document, "visibilityState", {
        configurable: true,
        value: "visible",
      });
      window.document.dispatchEvent(new window.Event("visibilitychange"));
    },
    /** Moves the page's clock on, running every timer that falls due, in order. */
    advance: (ms: number) => {
      const end = clock + ms;
      for (;;) {
        const next = [...timers]
          .filter(([, timer]) => timer.at <= end)
          .sort(([a, x], [b, y]) => x.at - y.at || a - b)[0];
        if (!next) break;
        timers.delete(next[0]);
        clock = Math.max(clock, next[1].at);
        next[1].fn();
      }
      clock = end;
    },
    arrival: () => animations.filter((a) => a.options.duration === ARRIVAL_END_MS),
    /** Every animation started so far reports its end, as Chromium's finish event does. */
    finishAll: () => {
      for (const animation of animations.slice()) animation.onfinish?.();
    },
    key: (key: string) =>
      body.dispatchEvent(new window.KeyboardEvent("keydown", { key, bubbles: true })),
    dockEvent: () => startupSnapshot().events.find((event) => event.name === "splash.dock"),
    /** The sidebar's logo, laid out as Chromium would: a mark and the Fraunces word. */
    chrome: () => {
      body.insertAdjacentHTML(
        "beforeend",
        '<aside><svg id="m" viewBox="0 0 700 642.88" data-boot-dock="mark"></svg><span id="w" data-boot-dock="word">Harbor</span></aside>',
      );
      const boxes = new Map<Element, { x: number; y: number; width: number; height: number }>([
        [window.document.getElementById("m")!, { x: 28, y: 20, width: 40, height: 40 }],
        [window.document.getElementById("w")!, { x: 70, y: 18, width: 143.68, height: 44 }],
      ]);
      window.Element.prototype.getBoundingClientRect = function (this: Element) {
        const box = boxes.get(this) ?? { x: 0, y: 0, width: 0, height: 0 };
        return {
          ...box,
          left: box.x,
          top: box.y,
          right: box.x + box.width,
          bottom: box.y + box.height,
        } as DOMRect;
      };
      window.document.elementFromPoint = (x: number, y: number) =>
        [...boxes].find(
          ([, b]) => x >= b.x && x <= b.x + b.width && y >= b.y && y <= b.y + b.height,
        )?.[0] ?? null;
    },
  };
}

const hooks = { revealHome: () => {}, backdropGone: () => {}, dockEnded: () => {} };

test("the boot module hands main.tsx a sail-in that has started", async () => {
  await bootPage();
  const splash = getBootSplash();
  assert.ok(splash, "main.tsx finds the running splash");
  assert.equal(splash.state, "arriving");
});

test("a key the app's own navigation stops still skips the sail-in", async () => {
  const p = await bootPage();
  // keyboard-navigation listens on the window in the capture phase and may stop a key there.
  p.window.addEventListener("keydown", (event) => event.stopPropagation(), true);
  p.key("ArrowDown");
  assert.ok(p.arrival().length > 0);
  for (const animation of p.arrival()) assert.equal(animation.rates.length, 1, "folded once");
});

test("a modifier key on its own is no skip", async () => {
  // Alt+Tab, or a focus hand-over that taps Alt, sends bare modifier keydowns to the window.
  const p = await bootPage();
  for (const key of ["Alt", "AltGraph", "Control", "Meta", "Shift"]) p.key(key);
  for (const animation of p.arrival()) assert.deepEqual(animation.rates, []);
  p.key("a");
  assert.ok(p.arrival().length > 0);
  for (const animation of p.arrival()) assert.equal(animation.rates.length, 1);
});

test("a lock, volume or media key, or a held key repeating, is no skip", async () => {
  // The volume is often turned while Harbor opens, and the Enter that launched it may still be
  // held. The lock keys and Fn, Hyper, Super and Symbol are modifiers in UI Events' list, and OS
  // is an older name for the Windows key.
  const p = await bootPage();
  for (const key of [
    "CapsLock",
    "NumLock",
    "ScrollLock",
    "Fn",
    "FnLock",
    "Hyper",
    "Super",
    "Symbol",
    "SymbolLock",
    "OS",
    "AudioVolumeUp",
    "AudioVolumeDown",
    "AudioVolumeMute",
    "MediaPlayPause",
    "MediaTrackNext",
  ]) {
    p.key(key);
  }
  for (const key of ["Enter", "ArrowDown"]) {
    p.window.document.body.dispatchEvent(
      new p.window.KeyboardEvent("keydown", { key, repeat: true, bubbles: true }),
    );
  }
  for (const animation of p.arrival()) assert.deepEqual(animation.rates, []);
  p.key("Enter");
  assert.ok(p.arrival().length > 0);
  for (const animation of p.arrival()) assert.equal(animation.rates.length, 1);
});

test("the sail-in runs on the page's own clock", async () => {
  const p = await bootPage();
  assert.ok(p.arrival().length > 0);
  for (const animation of p.arrival()) {
    assert.equal(typeof animation.startTime, "number");
    assert.ok(animation.startTime! <= performance.now(), `${animation.startTime}`);
    assert.ok(animation.startTime! > performance.now() - 60_000, `${animation.startTime}`);
  }
});

test("a click skips the sail-in", async () => {
  const p = await bootPage();
  p.window.document.body.dispatchEvent(new p.window.Event("pointerdown", { bubbles: true }));
  assert.ok(p.arrival().length > 0);
  for (const animation of p.arrival()) assert.equal(animation.rates.length, 1);
});

test("a controller or phone-remote press skips the sail-in", async () => {
  // dispatchTvNav moves the focus itself and sends no key, only harbor:user-activity.
  const p = await bootPage();
  p.window.dispatchEvent(new p.window.Event("harbor:user-activity"));
  assert.ok(p.arrival().length > 0);
  for (const animation of p.arrival()) assert.equal(animation.rates.length, 1);
});

test("a key pressed during the sail-in reaches the app once", async () => {
  // The app's own key handling runs during the sail-in and takes the press itself: the splash
  // neither swallows it nor sends it again, or the focus would move twice.
  const p = await bootPage();
  const seen: string[] = [];
  p.window.addEventListener("keydown", (event) => seen.push(event.key));
  p.key("ArrowDown");
  p.finishAll();
  getBootSplash()!.dock(hooks);
  // No dock target here: today's 280 ms fade.
  p.advance(BACKDROP_FADE_MS);
  assert.equal(getBootSplash()!.state, "done");
  assert.deepEqual(seen, ["ArrowDown"]);
});

test("the page's listeners are gone once the sail-in is over", async () => {
  const p = await bootPage();
  assert.deepEqual(p.listening(), [
    "harbor:user-activity",
    "keydown (capture)",
    "pointerdown (capture)",
  ]);
  p.finishAll();
  assert.equal(getBootSplash()!.state, "resting");
  assert.deepEqual(p.listening(), []);
});

test("a setup that throws leaves main.tsx no splash to dock", async () => {
  const p = await bootPage({ brokenNavigation: true });
  // Today's boat comes back: sail mode hides it, and the still logo waits 3 s to fade in.
  assert.equal(p.splash.getAttribute("data-boot-mode"), "classic");
  const boat = p.window.document.querySelector("#harbor-boot > svg")!;
  assert.notEqual(p.window.getComputedStyle(boat).display, "none");
  assert.equal(getBootSplash(), null);
  assert.equal(p.animations.length, 0);
});

test("today's splash starts no sail-in: switched off, or with reduce motion", async () => {
  for (const options of [{ launch: "off" }, { reduceMotion: true }]) {
    const p = await bootPage(options);
    assert.notEqual(p.splash.getAttribute("data-boot-mode"), "sail");
    assert.equal(getBootSplash(), null, JSON.stringify(options));
    assert.equal(p.animations.length, 0);
    assert.deepEqual(p.listening(), []);
  }
});

test("a hidden browser page waits until it is visible", async () => {
  const p = await bootPage({ hidden: true });
  assert.equal(getBootSplash()!.state, "waiting");
  assert.equal(p.animations.length, 0);
  p.show();
  assert.ok(await settle(() => getBootSplash()!.state === "arriving"));
});

test("a window shown before this page loaded starts at rest: a reload", async () => {
  // The native timeline keeps the first launch's show time, which lies before a reloaded page.
  tauri.event = false;
  tauri.shownUnixMs = performance.timeOrigin - 60_000;
  try {
    await bootPage({ label: "main" });
    assert.equal(getBootSplash()!.state, "resting");
    const atRest = startupSnapshot().events.find((event) => event.name === "splash.at-rest");
    assert.deepEqual(atRest?.detail, { why: "reload" });
  } finally {
    tauri.event = true;
    tauri.shownUnixMs = null;
  }
});

test("a phone, which never sends the shown event, sails in as soon as its page shows", async () => {
  Object.assign(tauri, { event: false, os: "android" });
  try {
    await bootPage({ label: "main" });
    assert.notEqual(getBootSplash()!.state, "waiting");
  } finally {
    Object.assign(tauri, { event: true, os: "windows" });
  }
});

test("a reload starts at rest even when the shown event answers before the timeline", async () => {
  // The native side sends the event after every page load, so on a reload it can come first.
  await bootPage({ label: "main", reloaded: true });
  assert.equal(getBootSplash()!.state, "resting");
  const atRest = startupSnapshot().events.find((event) => event.name === "splash.at-rest");
  assert.deepEqual(atRest?.detail, { why: "reload" });
});

test("a window shown after the still logo faded in starts at rest", async () => {
  await bootPage({ late: true });
  assert.equal(getBootSplash()!.state, "resting");
  const atRest = startupSnapshot().events.find((event) => event.name === "splash.at-rest");
  assert.deepEqual(atRest?.detail, { why: "late" });
});

test("the saved UI scale is applied early in the main window only", async () => {
  zooms.length = 0;
  // The small window first: had it asked for a zoom, its answer would come in before the main
  // window's, as both wait on the same module.
  await bootPage({ label: "harbor-pip", hints: { bigPicture: false, uiScale: 1.5 } });
  await bootPage({ label: "main", hints: { bigPicture: false, uiScale: 1.25 } });
  assert.ok(await settle(() => zooms.includes(1.25)), "the main window is zoomed");
  assert.deepEqual(zooms, [1.25], "a small window keeps its own size");
});

test("every copy of the logo draws index.html's glyphs and is hidden from screen readers", async () => {
  const p = await bootPage({ fonts: [FRAUNCES] });
  p.chrome();
  // A sidebar logo in another color: the landing fades in tinted copies as well.
  for (const id of ["m", "w"]) p.window.document.getElementById(id)!.style.color = "rgb(255, 0, 0)";
  p.finishAll();
  getBootSplash()!.dock(hooks);
  const doc = p.window.document;
  assert.equal(doc.querySelectorAll("#harbor-boot .hb-tint").length, 2, "a tinted mark and word");
  const uses = [...doc.querySelectorAll("#harbor-boot use")];
  assert.ok(uses.length >= 5, "the mark template, the sail-in's mark and word, and the tints");
  for (const use of uses) {
    const href = use.getAttribute("href") ?? "";
    assert.ok(doc.querySelector(href)?.querySelector("path"), `${href} has paths`);
    assert.equal(use.closest("[aria-hidden]")?.getAttribute("aria-hidden"), "true", href);
  }
});

test("the word docks only once its Fraunces face has loaded", async () => {
  for (const [fonts, outcome, why] of [
    [[], "mark-only", "word-font"],
    [[FRAUNCES], "ok", "ok"],
  ] as const) {
    const p = await bootPage({ fonts: [...fonts] });
    p.chrome();
    p.finishAll();
    getBootSplash()!.dock(hooks);
    p.finishAll();
    p.advance(LAND_MS);
    assert.deepEqual(
      p.dockEvent()?.detail,
      { outcome, why, skipped: false },
      `fonts: ${fonts.length}`,
    );
  }
});
