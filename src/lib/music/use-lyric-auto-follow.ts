import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type RefObject,
  type WheelEvent,
  type TouchEvent,
  type KeyboardEvent,
  type PointerEvent,
} from "react";

/** Manual reading must win over the playback clock. Reset only for a new lyric
 * session, an explicit request, or a manual return to the follow anchor. */
export function useLyricAutoFollow<T extends HTMLElement>(
  scroller: RefObject<T | null>,
  key: string,
  enabled: boolean,
  getFollowTop?: () => number | null,
) {
  const held = useRef(false);
  const [paused, setPaused] = useState(false);
  const followTop = useRef(getFollowTop);
  followTop.current = getFollowTop;
  const settle = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastScroll = useRef(0);
  const cancelSettle = useCallback(() => {
    if (settle.current !== null) clearTimeout(settle.current);
    settle.current = null;
  }, []);
  useEffect(() => {
    held.current = false;
    setPaused(false);
    return cancelSettle;
  }, [key, enabled, cancelSettle]);

  const pause = useCallback(() => {
    const view = scroller.current;
    cancelSettle();
    if (!enabled || held.current || !view || view.scrollHeight <= view.clientHeight) return;
    lastScroll.current = view.scrollTop;
    held.current = true;
    setPaused(true);
    // Stop an in-progress smooth auto-scroll before the browser applies the user's input.
    view.scrollTo({ top: view.scrollTop, behavior: "instant" });
  }, [enabled, scroller, cancelSettle]);

  const resume = useCallback(() => {
    cancelSettle();
    held.current = false;
    setPaused(false);
  }, [cancelSettle]);
  const canFollow = useCallback(() => !held.current, []);
  return {
    paused: enabled && paused,
    resume,
    canFollow,
    handlers: {
      onScroll: () => {
        const view = scroller.current;
        if (!enabled || !held.current || !view || !followTop.current) return;
        if (Math.abs(view.scrollTop - lastScroll.current) < 1) return;
        lastScroll.current = view.scrollTop;
        cancelSettle();
        // Wait for wheel momentum or keyboard scrolling to settle. Playback
        // ticks alone never resume a manually held view.
        settle.current = setTimeout(() => {
          settle.current = null;
          if (!held.current || scroller.current !== view) return;
          const target = followTop.current?.();
          if (target != null && Math.abs(view.scrollTop - target) <= 24) resume();
        }, 180);
      },
      onWheel: (event: WheelEvent<T>) => {
        if (!event.ctrlKey && event.deltaY !== 0) pause();
      },
      onTouchMove: (_event: TouchEvent<T>) => pause(),
      onPointerDown: (event: PointerEvent<T>) => {
        // Native scrollbar dragging or middle-button autoscroll.
        if (
          event.button === 1 ||
          (event.button === 0 &&
            event.target === event.currentTarget &&
            event.pointerType === "mouse")
        )
          pause();
      },
      onKeyDown: (event: KeyboardEvent<T>) => {
        if (event.defaultPrevented || event.altKey || event.metaKey || event.ctrlKey) return;
        if (
          ["ArrowUp", "ArrowDown", "PageUp", "PageDown", "Home", "End"].includes(event.key) ||
          (event.key === " " && event.target === event.currentTarget)
        )
          pause();
      },
    },
  };
}
