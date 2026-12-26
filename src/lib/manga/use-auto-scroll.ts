import { useEffect, useRef, useState, type RefObject } from "react";

export type AutoScroll = { running: boolean; speed: number; interval: number };
export const DEFAULT_AUTO_SCROLL: AutoScroll = { running: false, speed: 35, interval: 8 };

export function useAutoScrollState(key: string) {
  const [state, setState] = useState<AutoScroll>(() => {
    try {
      const v = JSON.parse(localStorage.getItem(key) ?? "{}");
      return {
        running: false,
        speed: clamp(v.speed, 5, 150, 35),
        interval: clamp(v.interval, 2, 30, 8),
      };
    } catch {
      return DEFAULT_AUTO_SCROLL;
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem(key, JSON.stringify({ speed: state.speed, interval: state.interval }));
    } catch {
      /* optional */
    }
  }, [key, state.speed, state.interval]);
  return {
    state,
    update: (patch: Partial<AutoScroll>) =>
      setState((s) => ({
        running: typeof patch.running === "boolean" ? patch.running : s.running,
        speed: clamp(patch.speed, 5, 150, s.speed),
        interval: clamp(patch.interval, 2, 30, s.interval),
      })),
  };
}
function clamp(n: unknown, lo: number, hi: number, fallback: number) {
  return typeof n === "number" && Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : fallback;
}

/** Continuous scrolling accumulates fractional pixels instead of rounding each frame. */
export function useAutoScrollMotion({
  running,
  speed,
  horizontal,
  rtl,
  root,
  onStop,
}: {
  running: boolean;
  speed: number;
  horizontal: boolean;
  rtl: boolean;
  root: RefObject<HTMLDivElement | null>;
  onStop: () => void;
}) {
  const stop = useRef(onStop);
  stop.current = onStop;
  useEffect(() => {
    const el = root.current;
    if (!running || !el) return;
    let frame = 0,
      last = 0,
      remainder = 0;
    const sign = horizontal && rtl ? -1 : 1;
    const tick = (now: number) => {
      if (document.visibilityState !== "visible") {
        stop.current();
        return;
      }
      if (!last) last = now;
      remainder += (Math.min(100, now - last) * speed) / 1000;
      last = now;
      const amount = Math.floor(remainder);
      remainder -= amount;
      const limit = horizontal
        ? el.scrollWidth - el.clientWidth
        : el.scrollHeight - el.clientHeight;
      const pos = horizontal ? el.scrollLeft * sign : el.scrollTop;
      if (limit > 0 && pos >= limit - 1) {
        stop.current();
        return;
      }
      if (amount > 0) {
        if (horizontal) el.scrollLeft += amount * sign;
        else el.scrollTop += amount;
      }
      frame = requestAnimationFrame(tick);
    };
    const pause = () => stop.current();
    el.addEventListener("wheel", pause, { passive: true });
    el.addEventListener("pointerdown", pause);
    document.addEventListener("visibilitychange", pause);
    frame = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(frame);
      el.removeEventListener("wheel", pause);
      el.removeEventListener("pointerdown", pause);
      document.removeEventListener("visibilitychange", pause);
    };
  }, [running, speed, horizontal, rtl, root]);
}

export function useAutoPageTurn(
  running: boolean,
  interval: number,
  scope: string,
  turn: () => void,
  stop: () => void,
) {
  const action = useRef(turn);
  action.current = turn;
  const pause = useRef(stop);
  pause.current = stop;
  useEffect(() => {
    if (!running) return;
    const id = window.setInterval(() => {
      if (document.visibilityState !== "visible") pause.current();
      else action.current();
    }, interval * 1000);
    const hidden = () => {
      if (document.hidden) pause.current();
    };
    document.addEventListener("visibilitychange", hidden);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", hidden);
    };
  }, [running, interval, scope]);
}
