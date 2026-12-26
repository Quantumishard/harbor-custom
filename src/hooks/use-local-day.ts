import { useEffect, useState } from "react";
import { msUntilNextLocalDay } from "@/lib/local-day";

/** The local date, read again at midnight and when the window comes back; a day keeps its value. */
export function useLocalDay(active: boolean): Date {
  const [today, setToday] = useState(() => new Date());
  useEffect(() => {
    if (!active) return;
    let timer: ReturnType<typeof setTimeout>;
    const check = () => {
      clearTimeout(timer);
      const now = new Date();
      // The same day keeps the same value, so a window coming back does not redraw every row.
      setToday((shown) => (shown.toDateString() === now.toDateString() ? shown : now));
      timer = setTimeout(check, msUntilNextLocalDay(now));
    };
    check();
    document.addEventListener("visibilitychange", check);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", check);
    };
  }, [active]);
  return today;
}
