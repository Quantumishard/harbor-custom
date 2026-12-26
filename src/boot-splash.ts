import { setBootSplash } from "./lib/boot-splash/handle";
import { readBootHints } from "./lib/boot-splash/hints";
import { canvasPainter, readInk } from "./lib/boot-splash/ink";
import { createBootSplash, type SplashEnv } from "./lib/boot-splash/runner";
import { applyEarlyZoom, waitForWindowShown } from "./lib/boot-splash/shown";
import { findDockTargets, isWordFontReady } from "./lib/boot-splash/targets";
import { type NativeStartupTimeline, startupEvent, startupMark } from "./lib/startup-trace";
import { setWebviewZoom } from "./lib/webview-zoom";

// Runs between boot-artwork.ts and main.tsx. The inline script in index.html has already picked
// the splash (data-boot-mode) and told the main window apart (data-boot-window).
const boot = document.getElementById("harbor-boot");
const inTauri = "__TAURI_INTERNALS__" in window;
// Phones have no window to wait for and send no shown event: the page is on screen as it loads.
const { platform: os } =
  (window as { __TAURI_OS_PLUGIN_INTERNALS__?: { platform?: string } })
    .__TAURI_OS_PLUGIN_INTERNALS__ ?? {};
const hasWindow = inTauri && os !== "android" && os !== "ios";
// A modifier or a lock key on its own is no press: Alt+Tab and focus hand-overs send those to the
// window. These are UI Events' modifier keys, and OS, an older name for the Windows key.
const MODIFIER_KEYS = new Set([
  "Alt",
  "AltGraph",
  "CapsLock",
  "Control",
  "Fn",
  "FnLock",
  "Hyper",
  "Meta",
  "NumLock",
  "OS",
  "ScrollLock",
  "Shift",
  "Super",
  "Symbol",
  "SymbolLock",
]);
// Volume and media keys work the system, not the app, and a key repeating was held from before.
const notAPress = (event: KeyboardEvent) =>
  event.repeat || MODIFIER_KEYS.has(event.key) || /^(Audio|Media)/.test(event.key);

if (inTauri && boot?.getAttribute("data-boot-window") === "main") {
  applyEarlyZoom(readBootHints().uiScale, setWebviewZoom);
}

if (boot?.getAttribute("data-boot-mode") === "sail") {
  try {
    const splash = createBootSplash(domEnv(boot));
    setBootSplash(splash);
    // The native side sends its shown event after every page load, so on a reload it can answer
    // before the timeline does. A reloaded page's window was on screen before the page was.
    const [navigation] = performance.getEntriesByType("navigation");
    const reloaded = (navigation as PerformanceNavigationTiming | undefined)?.type === "reload";
    void waitForWindowShown({
      inTauri: hasWindow,
      listen: (event, cb) =>
        import("@tauri-apps/api/event").then(({ listen }) => listen(event, () => cb())),
      timeline: () =>
        import("@tauri-apps/api/core").then(({ invoke }) =>
          invoke<NativeStartupTimeline>("startup_timeline"),
        ),
      visible: () => document.visibilityState === "visible",
      onVisible: (cb) => {
        const onChange = () => {
          if (document.visibilityState === "visible") cb();
        };
        document.addEventListener("visibilitychange", onChange);
        return () => document.removeEventListener("visibilitychange", onChange);
      },
      setTimeout: window.setTimeout.bind(window),
      nowUnixMs: () => performance.timeOrigin + performance.now(),
    }).then((shownUnixMs) => {
      const shownAt = shownUnixMs - performance.timeOrigin;
      splash.start(reloaded ? Math.min(shownAt, -1) : shownAt);
    });
  } catch (error) {
    // main.tsx finds no splash to dock and fades today's way, from today's boat.
    setBootSplash(null);
    boot.setAttribute("data-boot-mode", "classic");
    startupEvent("splash.error", { at: "boot", message: String(error) });
  }
}

function domEnv(root: HTMLElement): SplashEnv {
  const paint = canvasPainter(document);
  return {
    root,
    animate: (el, frames, opts) => el.animate(frames, opts),
    now: () => performance.now(),
    setTimeout: (fn, ms) => window.setTimeout(fn, ms),
    findTargets: () =>
      findDockTargets(document, { wordFontReady: isWordFontReady(document.fonts ?? []) }),
    rect: (el) => {
      const r = el.getBoundingClientRect();
      return { x: r.x, y: r.y, width: r.width, height: r.height };
    },
    ink: (el) => readInk(el, getComputedStyle, paint),
    restingShown: () => {
      const still = document.getElementById("hb-mark-template");
      return !!still && Number(getComputedStyle(still).opacity) > 0;
    },
    // A key press (see notAPress) or a click skips, and so does a controller or the phone remote,
    // which move the focus without a key and announce themselves with harbor:user-activity
    // (dispatchTvNav). Nothing is swallowed.
    onPress: (listener) => {
      const skip = () => listener();
      const key = (event: KeyboardEvent) => {
        if (!notAPress(event)) listener();
      };
      window.addEventListener("keydown", key, true);
      window.addEventListener("pointerdown", skip, true);
      window.addEventListener("harbor:user-activity", skip);
      return () => {
        window.removeEventListener("keydown", key, true);
        window.removeEventListener("pointerdown", skip, true);
        window.removeEventListener("harbor:user-activity", skip);
      };
    },
    mark: startupMark,
    event: startupEvent,
  };
}
