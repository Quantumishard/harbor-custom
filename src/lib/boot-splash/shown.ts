/** Emitted by the native side right after it shows the main window (`src-tauri/src/lib.rs`). */
export const SHOWN_EVENT = "harbor://main-window-shown";

const POLL_MS = 200;
const POLL_FOR_MS = 4000;

export type ShownDeps = {
  inTauri: boolean;
  listen: (event: string, cb: () => void) => Promise<() => void>;
  timeline: () => Promise<{ windowShownUnixMs: number | null }>;
  visible: () => boolean;
  onVisible: (cb: () => void) => () => void;
  setTimeout: typeof setTimeout;
  nowUnixMs: () => number;
};

/**
 * Resolves with the unix time the window came on screen. In Tauri: the native event or the
 * startup timeline, whichever answers first. The event can fire before its listener exists, so the
 * timeline is asked once the listener is in place and then every 200 ms for 4 s; the event still
 * counts after that. The timeline keeps the first show time, the event comes after every page
 * load: a reloaded page is told apart by its caller. In a browser: the first visible moment.
 * It never answers before the window is on screen: a sail-in started early would be over when the
 * window appears. With no answer nothing starts: index.html fades the still logo in after 3 s, and
 * Home takes over with today's fade.
 */
export function waitForWindowShown(deps: ShownDeps): Promise<number> {
  return new Promise((resolve) => {
    const started = deps.nowUnixMs();
    let done = false;
    let stop = () => {};
    const finish = (unixMs: number) => {
      if (done) return;
      done = true;
      stop();
      resolve(unixMs);
    };
    const keep = (unsubscribe: () => void) => {
      if (done) unsubscribe();
      else stop = unsubscribe;
    };
    if (!deps.inTauri) {
      if (deps.visible()) finish(deps.nowUnixMs());
      else keep(deps.onVisible(() => finish(deps.nowUnixMs())));
      return;
    }

    const next = () => {
      if (!done && deps.nowUnixMs() - started + POLL_MS < POLL_FOR_MS) {
        deps.setTimeout(poll, POLL_MS);
      }
    };
    function poll() {
      if (done) return;
      deps.timeline().then((timeline) => {
        const shown = timeline?.windowShownUnixMs;
        if (typeof shown === "number" && Number.isFinite(shown)) finish(shown);
        else next();
      }, next);
    }
    deps
      .listen(SHOWN_EVENT, () => finish(deps.nowUnixMs()))
      .then((unlisten) => {
        keep(unlisten);
        poll();
      }, poll);
  });
}

/**
 * Applies the saved UI scale as soon as the page runs, so the splash does not jump in size when
 * the settings apply it after React mounts. The zoom is async and can land a few frames after the
 * window shows. Same rule as theirs (settings.tsx): any positive scale.
 */
export function applyEarlyZoom(
  scale: number | undefined,
  setZoom: (scale: number) => Promise<void>,
): void {
  if (typeof scale !== "number" || !Number.isFinite(scale) || scale <= 0 || scale === 1) {
    return;
  }
  try {
    setZoom(scale).catch(() => {});
  } catch {
    // No webview to zoom: the settings apply the scale after mount, as before.
  }
}
