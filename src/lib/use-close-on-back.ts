import { useEffect, useRef } from "react";
import { pushBackHandler } from "./back-intercept";

/** Back and Escape close this menu before they leave the page under it. */
export function useCloseOnBack(open: boolean, close: () => void): void {
  const latest = useRef(close);
  latest.current = close;
  useEffect(() => {
    if (!open) return;
    return pushBackHandler(() => {
      latest.current();
      return true;
    });
  }, [open]);
}
