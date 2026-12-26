import { useCallback, useEffect, useRef, useState } from "react";

const HIDE_AFTER_MS = 2600;

/**
 * Shows the reader's bars and hides them again after a quiet moment. `pinned` keeps them up, for
 * example while a menu that lives inside a bar is open.
 */
export function useReaderChrome(pinned: boolean) {
  const [chromeOpen, setChromeOpen] = useState(true);
  const timer = useRef<number | undefined>(undefined);
  const pinnedRef = useRef(pinned);

  const showChrome = useCallback(() => {
    setChromeOpen(true);
    window.clearTimeout(timer.current);
    if (!pinnedRef.current)
      timer.current = window.setTimeout(() => setChromeOpen(false), HIDE_AFTER_MS);
  }, []);

  useEffect(() => {
    pinnedRef.current = pinned;
    showChrome();
  }, [pinned, showChrome]);

  useEffect(() => {
    window.addEventListener("mousemove", showChrome);
    return () => {
      window.removeEventListener("mousemove", showChrome);
      window.clearTimeout(timer.current);
    };
  }, [showChrome]);

  return { chromeOpen, showChrome };
}
