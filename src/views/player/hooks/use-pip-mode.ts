import { isAndroid } from "@/lib/platform";
import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import type { PlayerBridge } from "@/lib/player/bridge";
import {
  giveWindowBack,
  isHarborSmall,
  ownWindowIsGone,
  playsSmall,
  playSmall,
} from "@/lib/player/small-window";
import { useSettings } from "@/lib/settings";
import { makeSafeTauriUnlisten } from "@/lib/tauri-unlisten";

export function usePipMode(params: {
  bridgeRef: RefObject<PlayerBridge | null>;
  setChromeHidden: (hidden: boolean) => void;
  /** Detached PiP hands the window back to the app, so the player stops owning it. */
  onDetach?: () => void;
  /** Leaving detached PiP makes the player the page again. */
  onReattach?: () => void;
  /** The viewer stops the film in its own window. */
  onStop?: () => void;
  /** A broadcast on a page of Harbor. */
  isDocked: boolean;
}) {
  const { bridgeRef, setChromeHidden, onDetach, onReattach, onStop, isDocked } = params;
  const { settings } = useSettings();
  const onDetachRef = useRef(onDetach);
  onDetachRef.current = onDetach;
  const onReattachRef = useRef(onReattach);
  onReattachRef.current = onReattach;
  const onStopRef = useRef(onStop);
  onStopRef.current = onStop;
  const isDockedRef = useRef(isDocked);
  isDockedRef.current = isDocked;
  const isLeaving = useRef(false);
  // Detached moves the live surface into its own window; resize shrinks Harbor itself.
  const detached = settings.pipBehavior === "native";
  const [pipMode, setPipMode] = useState(isHarborSmall);
  const setChromeHiddenRef = useRef(setChromeHidden);
  setChromeHiddenRef.current = setChromeHidden;

  useEffect(() => {
    const isTauri = "__TAURI__" in window || "__TAURI_INTERNALS__" in window;
    if (!isTauri) return;
    let unlistenEntered: (() => void) | null = null;
    let unlistenExited: (() => void) | null = null;
    let unlistenDetached: Array<() => void> = [];
    let cancelled = false;
    const kickLayout = () => {
      const fire = () => {
        try {
          window.dispatchEvent(new Event("resize"));
          window.dispatchEvent(new Event("harbor:mpv-refresh-geom"));
        } catch {}
      };
      requestAnimationFrame(fire);
      window.setTimeout(fire, 60);
      window.setTimeout(fire, 200);
      window.setTimeout(fire, 500);
      window.setTimeout(fire, 900);
    };
    void (async () => {
      const { listen } = await import("@tauri-apps/api/event");
      const onEntered = makeSafeTauriUnlisten(
        await listen("pip://entered", () => {
          setPipMode(true);
          setChromeHiddenRef.current(true);
          kickLayout();
        }),
      );
      const onExited = makeSafeTauriUnlisten(
        await listen("pip://exited", () => {
          setPipMode(false);
          setChromeHiddenRef.current(false);
          kickLayout();
        }),
      );
      // Detached keeps the Harbor window full size, so its chrome stays put and the
      // player closes back to whatever the viewer was on.
      const onDetachedEntered = makeSafeTauriUnlisten(
        await listen("pip://detached-entered", () => {
          setPipMode(true);
          onDetachRef.current?.();
        }),
      );
      const onDetachedExited = makeSafeTauriUnlisten(
        await listen("pip://detached-exited", () => {
          ownWindowIsGone();
          setPipMode(false);
          if (!isLeaving.current) onReattachRef.current?.();
          kickLayout();
        }),
      );
      const onDetachedStop = makeSafeTauriUnlisten(
        await listen("pip://detached-stop", () => {
          isLeaving.current = true;
          onStopRef.current?.();
        }),
      );
      const ofItsOwnWindow = [onDetachedEntered, onDetachedExited, onDetachedStop];
      if (cancelled) {
        for (const off of [onEntered, onExited, ...ofItsOwnWindow]) {
          try {
            off();
          } catch {}
        }
        return;
      }
      unlistenEntered = onEntered;
      unlistenExited = onExited;
      unlistenDetached = ofItsOwnWindow;
    })();
    return () => {
      cancelled = true;
      try {
        unlistenEntered?.();
      } catch {}
      try {
        unlistenExited?.();
      } catch {}
      for (const off of unlistenDetached) {
        try {
          off();
        } catch {}
      }
      unlistenDetached = [];
      unlistenEntered = null;
      unlistenExited = null;
      // Its own window goes with the film. A small Harbor stays for the next episode, see App.tsx,
      // but the page below a broadcast needs the room.
      if (!isHarborSmall() || isDockedRef.current) void giveWindowBack().catch(() => {});
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const togglePipMode = useCallback(async () => {
    const isTauri = "__TAURI__" in window || "__TAURI_INTERNALS__" in window;
    if (isAndroid() && bridgeRef.current?.capabilities().pictureInPicture) {
      await bridgeRef.current
        .requestPiP()
        .catch((error) => console.warn("[player] PiP unavailable", error));
      return;
    }
    if (!isTauri) {
      bridgeRef.current?.requestPiP();
      return;
    }
    try {
      if (playsSmall()) {
        setPipMode(false);
        setChromeHidden(false);
        await giveWindowBack();
      } else {
        await playSmall(detached);
      }
    } catch (e) {
      console.warn("[player] pip toggle failed, reverting", e);
      setPipMode(false);
      setChromeHidden(false);
      bridgeRef.current?.requestPiP();
    }
  }, [setChromeHidden, detached]);

  const exitPip = useCallback(async () => {
    if (!playsSmall()) return;
    setPipMode(false);
    setChromeHidden(false);
    await giveWindowBack().catch(() => {});
  }, [setChromeHidden]);

  /** Before the film goes: it does not become the page once more. */
  const leavePip = useCallback(async () => {
    isLeaving.current = true;
    await exitPip();
  }, [exitPip]);

  return { pipMode, togglePipMode, exitPip, leavePip };
}
