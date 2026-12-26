import { useCallback, useEffect, useRef, useState } from "react";
import type { BpChromePhase } from "./bp-player-context";

const IDLE_UP_MS = 4600;
const PEEK_MS = 1800;
const FADE_MS = 320;

function reducedMotion(): boolean {
  if (typeof window === "undefined") return false;
  return window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
}

export type BpPlayerChrome = {
  phase: BpChromePhase;
  /** Stays true through the fade-out so the chrome does not cut to black. */
  mounted: boolean;
  wakeChrome: () => void;
  peekChrome: () => void;
  hideChrome: () => void;
  holdChrome: (held: boolean) => void;
};

/**
 * The 10-foot chrome has its own timer so a keyboard pause keeps the
 * controls visible and a Magic Remote can switch between keys and pointer.
 */
export function useBpPlayerChrome(params: {
  playing: boolean;
  pinned: boolean;
  retain?: boolean;
}): BpPlayerChrome {
  const { playing, pinned, retain = false } = params;
  const [phase, setPhase] = useState<BpChromePhase>("up");
  const [mounted, setMounted] = useState(true);
  const [held, setHeld] = useState(false);
  const lastNote = useRef(0);
  const phaseRef = useRef(phase);
  phaseRef.current = phase;

  // Pointer motion and D-pad repeats only extend the deadline. They do
  // not change the controls shown or need another React commit.
  const noteActivity = useCallback(() => {
    lastNote.current = performance.now();
  }, []);

  const wakeChrome = useCallback(() => {
    setMounted(true);
    setPhase("up");
    noteActivity();
  }, [noteActivity]);

  const peekChrome = useCallback(() => {
    setMounted(true);
    if (phaseRef.current !== "up") setPhase("peek");
    noteActivity();
  }, [noteActivity]);

  const hideChrome = useCallback(() => setPhase("down"), []);

  useEffect(() => {
    const pointer = () => {
      if (phaseRef.current === "up") noteActivity();
      else wakeChrome();
    };
    window.addEventListener("pointermove", pointer, true);
    window.addEventListener("pointerdown", pointer, true);
    return () => {
      window.removeEventListener("pointermove", pointer, true);
      window.removeEventListener("pointerdown", pointer, true);
    };
  }, [noteActivity, wakeChrome]);

  useEffect(() => {
    if (phase === "down" || (phase === "up" && (!playing || pinned || held))) return;
    const delay = phase === "peek" ? PEEK_MS : IDLE_UP_MS;
    noteActivity();
    function expire() {
      const remaining = delay - (performance.now() - lastNote.current);
      if (remaining > 0) id = window.setTimeout(expire, Math.ceil(remaining));
      else setPhase("down");
    }
    let id = window.setTimeout(expire, delay);
    return () => window.clearTimeout(id);
  }, [phase, playing, pinned, held, noteActivity]);

  useEffect(() => {
    if (phase !== "down" || retain) return;
    if (reducedMotion()) {
      setMounted(false);
      return;
    }
    const id = window.setTimeout(() => setMounted(false), FADE_MS);
    return () => window.clearTimeout(id);
  }, [phase, retain]);

  // Capture phase, and it never reads or consumes the key. The shell's spatial
  // listener calls stopPropagation, which would starve a bubble listener here
  // but leaves other capture listeners on the same object alone.
  useEffect(() => {
    if (phase !== "up") return;
    window.addEventListener("keydown", noteActivity, true);
    return () => window.removeEventListener("keydown", noteActivity, true);
  }, [phase, noteActivity]);

  return { phase, mounted, wakeChrome, peekChrome, hideChrome, holdChrome: setHeld };
}
