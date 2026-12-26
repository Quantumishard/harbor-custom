import { useEffect, useState, type CSSProperties } from "react";
import {
  enhancedHdrFilter,
  nightReadingActive,
  nightReadingFilter,
  normalizeNightReading,
  type NightReadingPrefs,
} from "./night-reading";

export function useNightReading(key: string, hdr: { whiteNits: number | null } | null = null) {
  const [prefs, setPrefs] = useState(() => {
    try {
      return normalizeNightReading(JSON.parse(localStorage.getItem(key) || "{}"));
    } catch {
      return normalizeNightReading(null);
    }
  });
  const [minute, setMinute] = useState(() => Math.floor(Date.now() / 60000));
  useEffect(() => {
    if (prefs.mode !== "scheduled") return;
    const refresh = () => setMinute(Math.floor(Date.now() / 60000));
    refresh();
    // A hidden tab or sleeping machine may skip a minute; resume checks use
    // the actual local time rather than counting ticks.
    const timer = window.setInterval(refresh, 1000);
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [prefs.mode]);
  const active = nightReadingActive(prefs, new Date(minute * 60000));
  const update = (patch: Partial<NightReadingPrefs>) => {
    setMinute(Math.floor(Date.now() / 60000));
    setPrefs((previous) => {
      const next = normalizeNightReading({ ...previous, ...patch });
      try {
        localStorage.setItem(key, JSON.stringify(next));
      } catch {
        // Keep the current session usable if storage is unavailable.
      }
      return next;
    });
  };
  const toggle = () => update({ mode: active ? "off" : "on" });
  const style = {
    "--manga-night-filter": nightReadingFilter(prefs, active),
    "--manga-enhanced-hdr-filter": hdr
      ? enhancedHdrFilter(prefs, active, hdr.whiteNits)
      : undefined,
  } as CSSProperties;
  return { prefs, active, update, toggle, style, hdr };
}
export type NightReadingState = ReturnType<typeof useNightReading>;
