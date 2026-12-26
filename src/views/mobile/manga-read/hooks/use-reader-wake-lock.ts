import { useEffect } from "react";
import fallbackVideo from "@/assets/reader-keep-awake.mp4";
import { markAmbientVideo } from "@/lib/ambient-video";

type WakeSentinel = EventTarget & { released: boolean; release(): Promise<void> };
type WakeNavigator = Navigator & { wakeLock?: { request(type: "screen"): Promise<WakeSentinel> } };

const RETRY_MS = 5000;

/** Keep the foreground reader awake automatically. HTTP LAN remotes cannot use
 * the secure-context Wake Lock API, so use a best-effort ambient video instead. */
export function useReaderWakeLock(readerActive: boolean) {
  useEffect(() => {
    if (!readerActive) return;

    let disposed = false;
    let pageHidden = false;
    let generation = 0;
    let acquiring = false;
    let lock: WakeSentinel | null = null;
    let video: HTMLVideoElement | null = null;
    const visible = () => !disposed && !pageHidden && document.visibilityState === "visible";

    const clearVideo = () => {
      const prev = video;
      video = null;
      if (!prev) return;
      prev.pause();
      prev.removeAttribute("src");
      prev.load();
      prev.remove();
    };

    const release = () => {
      generation++;
      acquiring = false;
      const prev = lock;
      lock = null;
      if (prev && !prev.released) void prev.release().catch(() => {});
      clearVideo();
    };

    const acquire = async () => {
      if (!visible() || acquiring || (lock && !lock.released)) return;
      if (video?.error) clearVideo();
      if (video && !video.paused && !video.ended) return;
      const ticket = ++generation;
      const current = () => ticket === generation && visible();
      acquiring = true;
      try {
        const api = (navigator as WakeNavigator).wakeLock;
        // If autoplay was blocked or the fallback was paused, retry play directly
        // in the next gesture instead of losing user activation to an API await.
        if (api && !video) {
          try {
            const sentinel = await api.request("screen");
            if (!current() || sentinel.released) {
              if (!sentinel.released) await sentinel.release().catch(() => {});
              if (!current()) return;
            } else {
              lock = sentinel;
              sentinel.addEventListener(
                "release",
                () => {
                  if (lock === sentinel) lock = null;
                  // A visible reader can lose its lock (e.g. battery saver).
                  // The bounded retry interval reacquires without a tight loop.
                },
                { once: true },
              );
              return;
            }
          } catch {
            // Unavailable or denied native lock: try the LAN fallback.
          }
        }
        if (!current()) return;
        if (!video) {
          const v = document.createElement("video");
          v.muted = true;
          v.defaultMuted = true;
          v.loop = true;
          v.playsInline = true;
          v.disablePictureInPicture = true;
          v.disableRemotePlayback = true;
          v.tabIndex = -1;
          v.setAttribute("aria-hidden", "true");
          v.setAttribute("data-reader-wake-fallback", "");
          markAmbientVideo(v);
          // Chromium excludes tiny muted videos from display wake locks.
          // Render an unobtrusive, silent ambient surface in the viewport;
          // it must not affect layout, touch input, or reader media controls.
          Object.assign(v.style, {
            position: "fixed",
            inset: "0",
            width: "100%",
            height: "100%",
            objectFit: "fill",
            opacity: "0.01",
            pointerEvents: "none",
          });
          v.src = fallbackVideo;
          document.body.appendChild(v);
          video = v;
        }
        try {
          await video.play();
        } catch {
          // Retain the paused element so the next real gesture can retry it.
          // A successful play is not proof that the OS granted a screen lock.
        }
      } finally {
        if (ticket === generation) acquiring = false;
      }
    };

    const retry = () => void acquire();
    const sync = () => {
      if (visible()) retry();
      else release();
    };
    const hide = () => {
      pageHidden = true;
      release();
    };
    const show = () => {
      pageHidden = false;
      sync();
    };

    document.addEventListener("visibilitychange", sync);
    window.addEventListener("pagehide", hide);
    window.addEventListener("pageshow", show);
    document.addEventListener("pointerup", retry, true);
    document.addEventListener("click", retry, true);
    document.addEventListener("keydown", retry, true);
    document.addEventListener("fullscreenchange", sync);
    const interval = window.setInterval(retry, RETRY_MS);
    sync();
    return () => {
      disposed = true;
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", sync);
      window.removeEventListener("pagehide", hide);
      window.removeEventListener("pageshow", show);
      document.removeEventListener("pointerup", retry, true);
      document.removeEventListener("click", retry, true);
      document.removeEventListener("keydown", retry, true);
      document.removeEventListener("fullscreenchange", sync);
      release();
    };
  }, [readerActive]);
}
