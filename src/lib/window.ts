import { openUrl as tauriOpenUrl } from "@tauri-apps/plugin-opener";
import { getCurrentWindow, type Window } from "@tauri-apps/api/window";
import { invoke } from "@tauri-apps/api/core";
import { useEffect, useState } from "react";
import {
  exitWindowFullscreen,
  getWindowFullscreen,
  setNativeFullscreen,
  subscribeFullscreen,
} from "@/lib/fullscreen-state";
import { isAndroid, isMacDesktop } from "@/lib/platform";
import {
  openExternalUrlStrict as dispatchExternalUrlStrict,
  type ExternalUrlOpenAdapter,
} from "@/lib/social/external-system-opener";

export type { ExternalUrlOpenAdapter } from "@/lib/social/external-system-opener";

const win: Window | null = isTauri() && !isAndroid() ? getCurrentWindow() : null;

const IS_MAC = isMacDesktop();

function isTauri() {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

export const minimize = () => win?.minimize();

export const toggleMaximize = async () => {
  if (!win) return;
  if (IS_MAC) {
    await setNativeFullscreen(!(await readMacFullscreen())).catch(() => {});
    return;
  }
  // Maximizing a fullscreen window leaves the OS/fullscreen styles fighting
  // (a dead strip where the taskbar belongs), so leave fullscreen first.
  if (getWindowFullscreen() || (await win.isFullscreen().catch(() => false))) {
    await exitWindowFullscreen();
    return;
  }
  await win.toggleMaximize().catch(() => {});
};

// After a refused or interrupted exit AppKit keeps the window fullscreen while
// tao reports windowed; calling tao's setter then leaves the window stuck with
// a notch-sized strip and can abort on macOS 26 (tao-apps/tao#1414). The native
// commands read and drive AppKit directly.
async function readMacFullscreen(): Promise<boolean> {
  return invoke<boolean>("window_fullscreen_query").catch(
    () => win?.isFullscreen().catch(() => false) ?? false,
  );
}

export const close = () => win?.close();

export async function focusWindow(): Promise<void> {
  if (!win) {
    try {
      window.focus();
    } catch {
      /* no window to focus (e.g. non-browser context) */
    }
    return;
  }
  await win.show().catch(() => {});
  await win.unminimize().catch(() => {});
  await win.setFocus().catch(() => {});
}

export const setWindowFullscreen = async (fs: boolean): Promise<boolean> => {
  if (!win) return false;
  // Native placement persistence must ignore OS fullscreen resize events.
  await invoke("window_geometry_pause", { recordBefore: fs }).catch(() => {});
  try {
    if (IS_MAC) await setNativeFullscreen(fs);
    else await win.setFullscreen(fs);
    return true;
  } catch {
    return false;
  }
};

export const readWindowFullscreen = async (): Promise<boolean> => {
  if (!win) return false;
  if (IS_MAC) return readMacFullscreen();
  return win.isFullscreen().catch(() => false);
};

export type ResizeDir =
  | "East"
  | "North"
  | "NorthEast"
  | "NorthWest"
  | "South"
  | "SouthEast"
  | "SouthWest"
  | "West";

export function startResize(direction: ResizeDir) {
  if (getWindowFullscreen()) return;
  win?.startResizeDragging(direction).catch(() => {});
}

export function useMaximized(): boolean {
  const [maxed, setMaxed] = useState(false);
  useEffect(() => {
    if (!win) return;
    let cancelled = false;
    let timer: number | null = null;
    const check = () => {
      const state = IS_MAC
        ? readWindowFullscreen()
        : win
            .isFullscreen()
            .catch(() => false)
            .then((fs) => fs || getWindowFullscreen() || win.isMaximized().catch(() => false));
      state.then((v) => {
        if (!cancelled) setMaxed(Boolean(v));
      });
    };
    check();
    const schedule = () => {
      if (timer != null) return;
      timer = window.setTimeout(() => {
        timer = null;
        check();
      }, 150);
    };
    const unsubscribe = subscribeFullscreen(schedule);
    const unlisten = win.onResized(schedule);
    return () => {
      cancelled = true;
      unsubscribe();
      if (timer != null) window.clearTimeout(timer);
      void unlisten
        .then((fn) => {
          try {
            void Promise.resolve(fn()).catch(() => {});
          } catch {
            /* listener already torn down */
          }
        })
        .catch(() => {});
    };
  }, []);
  return maxed;
}

export function openUrl(url: string) {
  if (!url) return;
  if (isTauri()) {
    tauriOpenUrl(url).catch(() => {
      void invoke("browser_open", { url }).catch(() => {});
    });
    return;
  }
  try {
    window.open(url, "_blank", "noopener,noreferrer");
  } catch {
    /* swallow */
  }
}

function defaultExternalUrlOpenAdapter(): ExternalUrlOpenAdapter {
  return {
    isTauri: isTauri(),
    openTauri: tauriOpenUrl,
    openWeb: (href, target, features) => {
      window.open(href, target, features);
    },
  };
}

export async function openExternalUrlStrict(
  rawUrl: string,
  adapter: ExternalUrlOpenAdapter = defaultExternalUrlOpenAdapter(),
): Promise<void> {
  return dispatchExternalUrlStrict(rawUrl, adapter);
}

// Hosts that aggressively block iframe embedding (X-Frame-Options DENY,
// bot/captcha challenges, etc.). For these, skip the viewport — open
// in the user's real browser instead, like a normal link.
const IFRAME_HOSTILE_HOSTS = [
  "imdb.com",
  "www.imdb.com",
  "m.imdb.com",
  "youtube.com",
  "www.youtube.com",
  "accounts.google.com",
  "github.com",
  "x.com",
  "twitter.com",
];

function isIframeHostile(url: string): boolean {
  try {
    const host = new URL(url).hostname.toLowerCase();
    return IFRAME_HOSTILE_HOSTS.some((h) => host === h || host.endsWith(`.${h}`));
  } catch {
    return false;
  }
}

export function openInAppBrowser(url: string, title?: string) {
  if (!url) return;
  if (isIframeHostile(url)) {
    openUrl(url);
    return;
  }
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent("harbor:open-embed-viewport", { detail: { url, title } }));
  }
}
