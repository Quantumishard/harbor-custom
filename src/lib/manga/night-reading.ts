export type NightReadingMode = "off" | "on" | "scheduled";
export type NightReadingPrefs = {
  mode: NightReadingMode;
  brightness: number;
  hdrWhiteNits: number;
  warmth: number;
  inverted: boolean;
  start: string;
  end: string;
};

export const DEFAULT_NIGHT_READING: NightReadingPrefs = {
  mode: "off",
  brightness: 65,
  hdrWhiteNits: 220,
  warmth: 0,
  inverted: false,
  start: "21:00",
  end: "07:00",
};

function percent(value: unknown, fallback: number, min: number): number {
  return typeof value === "number" && Number.isFinite(value)
    ? Math.max(min, Math.min(100, Math.round(value)))
    : fallback;
}

function time(value: unknown, fallback: string): string {
  return typeof value === "string" && /^([01][0-9]|2[0-3]):[0-5][0-9]$/.test(value)
    ? value
    : fallback;
}

export function normalizeNightReading(value: unknown): NightReadingPrefs {
  const p = (value && typeof value === "object" ? value : {}) as Partial<NightReadingPrefs>;
  return {
    mode: p.mode === "on" || p.mode === "scheduled" ? p.mode : "off",
    brightness: percent(p.brightness, DEFAULT_NIGHT_READING.brightness, 20),
    hdrWhiteNits:
      typeof p.hdrWhiteNits === "number" && Number.isFinite(p.hdrWhiteNits)
        ? Math.max(80, Math.min(480, Math.round(p.hdrWhiteNits)))
        : DEFAULT_NIGHT_READING.hdrWhiteNits,
    warmth: percent(p.warmth, 0, 0),
    inverted: p.inverted === true,
    start: time(p.start, DEFAULT_NIGHT_READING.start),
    end: time(p.end, DEFAULT_NIGHT_READING.end),
  };
}

function minutes(value: string): number {
  const [h, m] = value.split(":").map(Number);
  return h * 60 + m;
}

/** Local wall-clock time; an overnight schedule spans midnight. Equal times
 * mean no scheduled period, not an unexpected all-day filter. */
export function nightReadingActive(prefs: NightReadingPrefs, now: Date): boolean {
  if (prefs.mode !== "scheduled") return prefs.mode === "on";
  const start = minutes(prefs.start),
    end = minutes(prefs.end);
  const current = now.getHours() * 60 + now.getMinutes();
  return start < end
    ? current >= start && current < end
    : start > end && (current >= start || current < end);
}

export function nightReadingFilter(prefs: NightReadingPrefs, active: boolean): string {
  if (!active) return "none";
  const filters: string[] = [];
  // Invert first, so white paper becomes black before warming/dimming it.
  if (prefs.inverted) filters.push("invert(1)");
  if (prefs.warmth) filters.push(`sepia(${prefs.warmth / 100})`);
  if (prefs.brightness !== 100) filters.push(`brightness(${prefs.brightness / 100})`);
  return filters.join(" ") || "none";
}

// Windows reference white is linear luminance. CSS brightness scales encoded
// sRGB channels, so convert the ratio before applying the filter.
export function hdrBrightnessLimit(whiteNits: number | null, targetNits: number): number {
  if (whiteNits === null || !Number.isFinite(whiteNits) || whiteNits <= 0) return 96;
  if (whiteNits <= targetNits) return 100;
  const ratio = targetNits / whiteNits;
  const srgb = ratio <= 0.0031308 ? 12.92 * ratio : 1.055 * ratio ** (1 / 2.4) - 0.055;
  return Math.round(srgb * 100);
}

export function enhancedHdrFilter(
  prefs: NightReadingPrefs,
  active: boolean,
  whiteNits: number | null,
): string {
  const base = active ? prefs : DEFAULT_NIGHT_READING;
  const limit = hdrBrightnessLimit(whiteNits, prefs.hdrWhiteNits);
  return nightReadingFilter(
    { ...base, brightness: Math.min(active ? prefs.brightness : 100, limit) },
    true,
  );
}
