import { useCallback, useEffect, useRef, useState } from "react";

type FullscreenDocument = Document & {
  webkitFullscreenElement?: Element | null;
  webkitExitFullscreen?: () => void | Promise<void>;
};
type FullscreenRoot = HTMLElement & {
  webkitRequestFullscreen?: () => void | Promise<void>;
};

/** Reader immersion works even when the browser rejects or lacks the Fullscreen API. */
export function useReaderFullscreen(enabled: boolean, setChromeHidden: (hidden: boolean) => void) {
  const [fullscreen, setFullscreen] = useState(false);
  const active = useRef(false);
  const owned = useRef(false);
  const pending = useRef(false);
  const generation = useRef(0);
  const doc = typeof document === "undefined" ? null : (document as FullscreenDocument);
  const current = () => doc?.fullscreenElement ?? doc?.webkitFullscreenElement ?? null;

  const exit = useCallback(() => {
    generation.current++;
    active.current = false;
    setFullscreen(false);
    setChromeHidden(false);
    if (owned.current && doc && (doc.fullscreenElement || doc.webkitFullscreenElement)) {
      try {
        const leave = doc.exitFullscreen ?? doc.webkitExitFullscreen;
        void Promise.resolve(leave?.call(doc)).catch(() => {});
      } catch {
        /* Browser may already have exited. */
      }
    }
    owned.current = false;
  }, [doc, setChromeHidden]);

  const toggle = useCallback(() => {
    if (!doc || !enabled || pending.current) return;
    if (active.current) {
      exit();
      return;
    }
    active.current = true;
    setFullscreen(true);
    setChromeHidden(true);
    if (doc.fullscreenElement || doc.webkitFullscreenElement) return;
    const root = doc.documentElement as FullscreenRoot;
    const request = root.requestFullscreen ?? root.webkitRequestFullscreen;
    if (!request) return;
    const ticket = ++generation.current;
    pending.current = true;
    // Call directly in the click handler to retain transient user activation.
    try {
      void Promise.resolve(request.call(root))
        .then(() => {
          if (ticket !== generation.current || !active.current) {
            if (doc.fullscreenElement === root || doc.webkitFullscreenElement === root) {
              const leave = doc.exitFullscreen ?? doc.webkitExitFullscreen;
              void Promise.resolve(leave?.call(doc)).catch(() => {});
            }
            return;
          }
          owned.current = doc.fullscreenElement === root || doc.webkitFullscreenElement === root;
        })
        .catch(() => {
          // Immersive app layout remains available (e.g. iPhone Safari).
        })
        .finally(() => {
          pending.current = false;
        });
    } catch {
      pending.current = false;
    }
  }, [doc, enabled, exit, setChromeHidden]);

  useEffect(() => {
    if (!doc) return;
    const changed = () => {
      if (owned.current && !current()) {
        owned.current = false;
        exit();
      }
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape" && active.current && !current()) exit();
    };
    doc.addEventListener("fullscreenchange", changed);
    doc.addEventListener("webkitfullscreenchange", changed);
    doc.addEventListener("keydown", key);
    return () => {
      doc.removeEventListener("fullscreenchange", changed);
      doc.removeEventListener("webkitfullscreenchange", changed);
      doc.removeEventListener("keydown", key);
      exit();
    };
    // current reads the stable document.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc, exit]);

  useEffect(() => {
    if (!enabled && active.current) exit();
  }, [enabled, exit]);

  return { fullscreen, toggleFullscreen: toggle, exitFullscreen: exit };
}
