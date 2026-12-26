import { useRef, useState, type KeyboardEvent } from "react";
import { isTvDevice, isWebOsTv } from "@/lib/platform";

/**
 * Holds a text field read-only on a TV until OK is pressed. Both TV systems open their own
 * keyboard as soon as a writable field has focus, and LG's then keeps the arrow keys to itself,
 * so the remote could not leave the field.
 */
export function useTvField(tv = isTvDevice()) {
  const [armed, setArmed] = useState(false);
  const arming = useRef(false);
  const locked = tv && !armed;

  function arm(input: HTMLInputElement) {
    if (!locked) return;
    setArmed(true);
    arming.current = true;
    requestAnimationFrame(() => {
      // LG only opens the keyboard on a fresh focus.
      if (isWebOsTv()) input.blur();
      input.focus({ preventScroll: true });
      arming.current = false;
    });
  }

  return {
    locked,
    /** Returns true when the press was used to start typing. */
    onKeyDown(e: KeyboardEvent<HTMLInputElement>): boolean {
      if (!locked || e.key !== "Enter") return false;
      e.preventDefault();
      e.stopPropagation();
      arm(e.currentTarget);
      return true;
    },
    props: {
      readOnly: locked,
      onClick: (e: { currentTarget: HTMLInputElement }) => arm(e.currentTarget),
      onBlur: () => {
        if (!arming.current) setArmed(false);
      },
    },
  };
}
