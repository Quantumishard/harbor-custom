import { useEffect, useState, type KeyboardEvent } from "react";
import { dispatchTvNav, takeUpTvFocus } from "@/lib/keyboard-navigation";

/** How long the keys wait for a better source once there is one. */
const WAIT_MS = 2000;

/**
 * Puts the keys on the source Harbor would take, or back on the one they left. Not on the first
 * one that comes in: the focus would move under the finger with every add-on that answers.
 */
export function usePickerKeys(listed: boolean, settled: boolean): void {
  const [waited, setWaited] = useState(false);
  useEffect(() => {
    if (!listed) return;
    const id = window.setTimeout(() => setWaited(true), WAIT_MS);
    return () => {
      window.clearTimeout(id);
      setWaited(false);
    };
  }, [listed]);
  useEffect(() => {
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key !== "Backspace" || event.repeat || event.defaultPrevented) return;
      const at = event.target;
      if (
        at instanceof HTMLElement &&
        (at.isContentEditable || at.matches("input, textarea, select"))
      )
        return;
      event.preventDefault();
      dispatchTvNav("back");
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  const ready = listed && (settled || waited);
  useEffect(() => {
    if (!ready) return;
    // A list opened again gets its old scroll position back at the end of the first frame.
    let id = window.requestAnimationFrame(() => {
      id = window.requestAnimationFrame(takeUpTvFocus);
    });
    return () => window.cancelAnimationFrame(id);
  }, [ready]);
}

/** A key that is held down presses a button again and again. */
export function oncePerPress(event: KeyboardEvent): void {
  if (event.key === "Enter" && event.repeat) event.preventDefault();
}
