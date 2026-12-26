const homeSelector = "[data-scene-home], [data-bp-home-hero], [data-home-page]";

// LG's webOS 22–25 engines can park scripts in the foreground. Chromium
// 130 enabled LessAggressiveParkableString by default, pausing that work
// while visible. Avoid retaining the bundle on those newer engines.
export function needsWebOsScriptKeepAlive(userAgent: string) {
  const major = Number(/\bChrome\/(\d+)\./.exec(userAgent)?.[1]);
  return major >= 87 && major < 130;
}

// Keep this function in the main bundle. Older Chromium ages idle script
// sources every two seconds. Unparking ours to compile a small callback
// took 129 ms on the LG. V8 shares the backing source with this function's
// substring. Reading one character resets its age without copying the file.
export function keepWebOsScriptActive(
  page: Pick<Document, "hidden" | "addEventListener" | "removeEventListener"> = document,
  clock: Pick<Window, "setInterval" | "clearInterval"> = window,
) {
  const source = Function.prototype.toString.call(keepWebOsScriptActive);
  let offset = 0;
  let timer: number | undefined;
  function touch() {
    offset = (offset + source.charCodeAt(offset)) % source.length;
  }
  function stop() {
    if (timer !== undefined) clock.clearInterval(timer);
    timer = undefined;
  }
  function sync() {
    if (page.hidden) stop();
    else if (timer === undefined) {
      touch();
      timer = clock.setInterval(touch, 1500);
    }
  }
  page.addEventListener("visibilitychange", sync);
  sync();
  return () => {
    stop();
    page.removeEventListener("visibilitychange", sync);
  };
}

// Only the first screen gates launch. Lazy artwork farther down a catalog
// might never start loading until the user actually navigates there.
export function firstScreenReady(root: Element, width: number, height: number) {
  let loaded = 0;
  const artwork = root.querySelectorAll<HTMLElement>(
    "[data-bp-rail-row] img, .harbor-row-track img.harbor-poster-img, .harbor-hero-stage img, " +
      "[data-continue-card-trigger] .harbor-poster > img.object-cover, [data-scene-catalog=standard-home]",
  );
  for (const image of artwork) {
    const { top, left, bottom, right, width: w, height: h } = image.getBoundingClientRect();
    if (w < 64 || h < 64 || bottom <= 0 || right <= 0 || top >= height || left >= width) continue;
    if (image.dataset?.sceneCatalog === "standard-home") {
      if (image.dataset.sceneReady !== "true") return false;
      loaded++;
    } else {
      const poster = image as HTMLImageElement;
      if (!poster.complete) return false;
      if (poster.naturalWidth > 1) loaded++;
    }
  }
  return loaded > 0;
}

// The hero and the scene are siblings on Big Picture. Selector lists return
// document order, so taking the first match always chose the DOM hero.
export function visibleWebOsHome(candidates: Iterable<HTMLElement>) {
  let fallback: HTMLElement | undefined;
  for (const el of candidates) {
    if (el.closest("[inert],[hidden],[data-layer-inactive]") || !el.offsetWidth) continue;
    // Standard Home can start with a carousel and Continue Watching. A
    // separate catalog lower down the same page cannot gate their reveal.
    if (el.hasAttribute("data-scene-home") && el.dataset?.sceneCatalog !== "standard-home")
      return el;
    fallback ??= el;
  }
  return fallback;
}

export function waitForWebOsHome(done: () => void) {
  let stableSince: number | undefined;
  const start = performance.now();
  const interval = window.setInterval(() => {
    const now = performance.now();
    const home = visibleWebOsHome(document.querySelectorAll<HTMLElement>(homeSelector));
    const root = home?.hasAttribute("data-bp-home-hero") ? home.parentElement : home;
    if (
      root &&
      (home?.hasAttribute("data-scene-home")
        ? home.dataset.sceneReady === "true"
        : firstScreenReady(root, window.innerWidth, window.innerHeight))
    ) {
      stableSince ??= now;
    } else stableSince = undefined;
    // Never hold setup, offline/error screens or empty profiles indefinitely.
    // The shell signals ready before lazy Big Picture code has mounted.
    // Do not mistake that interval for setup or an empty profile.
    const waiting = home || document.querySelector("[data-webos-starting-home],[data-bp-root]");
    // A deep link can start playback before the Home shelves finish loading.
    const foreground = document.querySelector(
      "[data-bp-onboard-frame],[data-bp-who-tile],[data-bp-dialog],[data-player-video-mount]",
    );
    if (
      foreground ||
      (stableSince && now - stableSince >= 400) ||
      now - start >= (waiting ? 24000 : 1000)
    )
      finish();
  }, 200);
  function stop() {
    window.clearInterval(interval);
    window.removeEventListener("keydown", finish, true);
    window.removeEventListener("pointerdown", finish, true);
  }
  function finish() {
    stop();
    done();
  }
  window.addEventListener("keydown", finish, true);
  window.addEventListener("pointerdown", finish, true);
  return stop;
}
