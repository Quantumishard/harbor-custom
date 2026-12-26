import { useEffect, useRef, type RefObject } from "react";
import { pushBackHandler } from "./back-intercept";
import { advanceFocus } from "./keyboard-navigation";

/**
 * Closes a list that hangs from a button: on a press beside it, and on Back, which would
 * otherwise mean the page behind it. `wrap` holds the button first, then the list.
 */
export function useListDismiss(
  open: boolean,
  close: () => void,
  wrap: RefObject<HTMLElement | null>,
): void {
  const latest = useRef(close);
  latest.current = close;
  useEffect(() => {
    if (!open) return;
    const removeBack = pushBackHandler(() => {
      const root = wrap.current;
      latest.current();
      // A page left by a hotkey stays mounted: its list must not take the Back of the next page.
      if (!root || root.checkVisibility?.() === false) return false;
      const button = root.querySelector("button");
      if (button && root.contains(document.activeElement)) advanceFocus(button);
      return true;
    });
    const onDown = (e: MouseEvent) => {
      if (!wrap.current?.contains(e.target as Node)) latest.current();
    };
    window.addEventListener("mousedown", onDown);
    return () => {
      removeBack();
      window.removeEventListener("mousedown", onDown);
    };
  }, [open, wrap]);
}
