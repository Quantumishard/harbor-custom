import { invoke } from "@tauri-apps/api/core";
import { useEffect, useRef, type RefObject } from "react";
import { isAndroid, isMobilePhoneLayout } from "@/lib/platform";

const LOCK_PX = 8;
const SETTLE_MS = 300;

export type PanelSide = "left" | "right";

/** Whether a released panel ends up open. A flick decides by direction, a slow drag by distance. */
export function settlesOpen(shown: number, velocity: number): boolean {
  if (Math.abs(velocity) > 0.35) return velocity > 0;
  return shown > 0.5;
}

/** A control or a sideways scroller under the finger keeps the gesture. */
function claimsSwipe(target: Element, within: Element | null): boolean {
  if (target.closest("input, [role='slider']")) return true;
  for (let el: Element | null = target; el && el !== within; el = el.parentElement) {
    if (
      el.scrollWidth > el.clientWidth + 1 &&
      /auto|scroll/.test(getComputedStyle(el).overflowX) &&
      el.clientWidth > 0
    )
      return true;
  }
  return false;
}

/**
 * Pulls the Up Next panel out from its edge and pushes it back with a finger. The panel follows
 * the touch directly, so React only hears about the result.
 */
export function usePanelSwipe({
  panel,
  scrim,
  handle,
  side,
  open,
  handleVisible,
  onOpen,
  onClose,
}: {
  panel: RefObject<HTMLElement | null>;
  scrim: RefObject<HTMLElement | null>;
  handle: RefObject<HTMLElement | null>;
  side: PanelSide;
  open: boolean;
  handleVisible: boolean;
  onOpen: () => void;
  onClose: () => void;
}): void {
  const latest = useRef({ side, open, handleVisible, onOpen, onClose });
  latest.current = { side, open, handleVisible, onOpen, onClose };

  useEffect(() => {
    if (!isMobilePhoneLayout()) return;
    let start: { x: number; y: number; wasOpen: boolean } | null = null;
    let dragging = false;
    let shown = 0;
    let velocity = 0;
    let last = { x: 0, t: 0 };
    let clearTimer: number | undefined;

    const paint = (animate: boolean) => {
      const el = panel.current;
      if (!el) return;
      const away = (1 - shown) * (latest.current.side === "left" ? -100 : 100);
      el.style.transition = animate ? "" : "none";
      el.style.translate = `${away}% 0`;
      if (scrim.current) {
        scrim.current.style.transition = animate ? "" : "none";
        scrim.current.style.opacity = String(shown);
      }
    };
    const clear = () => {
      for (const el of [panel.current, scrim.current]) {
        el?.style.removeProperty("transition");
        el?.style.removeProperty("translate");
        el?.style.removeProperty("opacity");
      }
    };
    const stop = () => {
      start = null;
      dragging = false;
      window.removeEventListener("touchmove", move);
      window.removeEventListener("touchend", end);
      window.removeEventListener("touchcancel", cancel);
    };
    const settle = (toOpen: boolean) => {
      const wasOpen = latest.current.open;
      stop();
      shown = toOpen ? 1 : 0;
      paint(true);
      clearTimer = window.setTimeout(clear, SETTLE_MS + 50);
      if (toOpen !== wasOpen) (toOpen ? latest.current.onOpen : latest.current.onClose)();
    };
    const move = (event: TouchEvent) => {
      const touch = event.touches[0];
      const el = panel.current;
      if (!start || !touch || !el) return;
      if (event.touches.length > 1) return dragging ? settle(start.wasOpen) : stop();
      const inward = latest.current.side === "left" ? 1 : -1;
      const dx = (touch.clientX - start.x) * inward;
      const dy = touch.clientY - start.y;
      if (!dragging) {
        if (Math.hypot(dx, dy) < LOCK_PX) return;
        // Only the way that changes something, and only when it is mostly sideways.
        if (Math.abs(dx) <= Math.abs(dy) || dx > 0 === start.wasOpen) return stop();
        dragging = true;
        last = { x: touch.clientX, t: event.timeStamp };
      }
      event.preventDefault();
      const dt = event.timeStamp - last.t;
      if (dt > 0) {
        velocity = velocity * 0.4 + (((touch.clientX - last.x) * inward) / dt) * 0.6;
        last = { x: touch.clientX, t: event.timeStamp };
      }
      shown = Math.max(0, Math.min(1, (start.wasOpen ? 1 : 0) + dx / el.offsetWidth));
      paint(false);
    };
    const end = (event: TouchEvent) => {
      if (!dragging) return stop();
      // A finger that rested before letting go has no speed left.
      if (event.timeStamp - last.t > 80) velocity = 0;
      settle(settlesOpen(shown, velocity));
    };
    const cancel = () => (dragging && start ? settle(start.wasOpen) : stop());
    const begin = (event: TouchEvent) => {
      const target = event.target;
      if (event.touches.length !== 1 || !(target instanceof Element)) return;
      const { open: wasOpen, handleVisible: pullable } = latest.current;
      const from = wasOpen ? panel.current : pullable ? handle.current : null;
      if (!from?.contains(target) || claimsSwipe(target, from)) return;
      window.clearTimeout(clearTimer);
      start = { x: event.touches[0].clientX, y: event.touches[0].clientY, wasOpen };
      velocity = 0;
      window.addEventListener("touchmove", move, { passive: false });
      window.addEventListener("touchend", end);
      window.addEventListener("touchcancel", cancel);
    };
    window.addEventListener("touchstart", begin, { passive: true });
    return () => {
      window.removeEventListener("touchstart", begin);
      window.clearTimeout(clearTimer);
      stop();
      clear();
    };
  }, [panel, scrim, handle]);

  // The handle sits where Android's own back gesture starts, which would leave the player instead.
  useEffect(() => {
    if (!isAndroid() || !isMobilePhoneLayout() || !handleVisible) return;
    const reserve = (rect: { left: number; top: number; right: number; bottom: number } | null) =>
      void invoke("android_system", {
        request: { action: "swipe-area", scale: window.devicePixelRatio, ...rect },
      }).catch(() => {});
    const update = () => {
      const box = handle.current?.getBoundingClientRect();
      if (box) reserve({ left: box.left, top: box.top, right: box.right, bottom: box.bottom });
    };
    update();
    window.addEventListener("resize", update);
    return () => {
      window.removeEventListener("resize", update);
      reserve(null);
    };
  }, [handle, handleVisible, side]);
}
