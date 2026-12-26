/**
 * Pure helpers behind the episode heatmap. They hold no React or provider
 * state so the parsing, thresholds and watched mapping can be unit tested.
 */

export type HeatmapEpisode = {
  season: number;
  episode: number;
  rating: number;
};

export type RatingFilter = "all" | "high" | "low";

export type RatingThresholds = { low: number; high: number };

/** Parses `season:episode` -> rating pairs, dropping malformed entries. */
export function parseRatings(ratings: ReadonlyMap<string, number>): HeatmapEpisode[] {
  const entries: HeatmapEpisode[] = [];
  for (const [coordinate, rating] of ratings) {
    const [seasonText, episodeText] = coordinate.split(":");
    const season = Number(seasonText);
    const episode = Number(episodeText);
    if (
      !Number.isInteger(season) ||
      season < 0 ||
      !Number.isInteger(episode) ||
      episode < 1 ||
      !Number.isFinite(rating) ||
      rating <= 0 ||
      rating > 10
    ) {
      continue;
    }
    entries.push({ season, episode, rating });
  }
  return entries.sort((a, b) => a.season - b.season || a.episode - b.episode);
}

/** Whole minutes for a runtime given as minutes or as text such as "45", "1h 30m" or "1h30m". */
export function runtimeMinutes(runtime: number | string | null | undefined): number | null {
  let minutes = typeof runtime === "number" ? runtime : Number.NaN;
  if (typeof runtime === "string") {
    const hours = /(\d+)\s*h/i.exec(runtime)?.[1];
    const remainder = /(\d+)\s*m/i.exec(runtime)?.[1];
    minutes = (hours ? Number(hours) * 60 : 0) + (remainder ? Number(remainder) : 0);
    if (!hours && !remainder) minutes = Number.parseInt(runtime, 10);
  }
  if (!Number.isFinite(minutes) || minutes <= 0) return null;
  return Math.round(minutes);
}

const unitFormats = new Map<string, Intl.NumberFormat>();

function unitText(value: number, unit: "hour" | "minute", locale: string): string {
  const options: Intl.NumberFormatOptions = {
    style: "unit",
    unit,
    unitDisplay: "narrow",
    numberingSystem: "latn",
  };
  const key = `${locale}|${unit}`;
  let format = unitFormats.get(key);
  if (!format) {
    try {
      format = new Intl.NumberFormat(locale, options);
    } catch {
      format = new Intl.NumberFormat("en", options);
    }
    unitFormats.set(key, format);
  }
  return format.format(value);
}

/** "45m", "1h" or "1h 30m", with the hour and minute units written in the UI language. */
export function formatRuntime(
  runtime: number | string | null | undefined,
  locale = "en",
): string | null {
  const minutes = runtimeMinutes(runtime);
  if (minutes === null) return null;
  const hours = Math.floor(minutes / 60);
  const remainder = minutes % 60;
  if (hours === 0) return unitText(minutes, "minute", locale);
  if (remainder === 0) return unitText(hours, "hour", locale);
  return `${unitText(hours, "hour", locale)} ${unitText(remainder, "minute", locale)}`;
}

export function firstKnownRuntime(
  ...candidates: Array<number | string | null | undefined>
): number | string | null {
  return candidates.find((candidate) => runtimeMinutes(candidate) !== null) ?? null;
}

/** The 25th and 75th percentile of the ratings; they drive the "low" and "high" filters. */
export function ratingThresholds(ratings: readonly number[]): RatingThresholds {
  const sorted = [...ratings].sort((a, b) => a - b);
  return {
    low: sorted[Math.floor((sorted.length - 1) * 0.25)] ?? 0,
    high: sorted[Math.ceil((sorted.length - 1) * 0.75)] ?? 10,
  };
}

export function meetsRatingFilter(
  rating: number,
  filter: RatingFilter,
  thresholds: RatingThresholds,
): boolean {
  if (filter === "high") return rating >= thresholds.high;
  if (filter === "low") return rating <= thresholds.low;
  return true;
}

export type ManualWatchedKeys = {
  watched: ReadonlySet<string>;
  unwatched: ReadonlySet<string>;
};

/** One anime episode row: where it is watched (`owner` + provider coordinate) and where IMDb files it. */
export type AnimeWatchedRow = {
  owner: string;
  season: number;
  episode: number;
  imdbSeason: number;
  imdbEpisode: number;
  /** True when the provider supplied the IMDb coordinate rather than falling back to its own. */
  imdbMapped: boolean;
};

function keyState(keys: ManualWatchedKeys | undefined, key: string): boolean | undefined {
  if (!keys) return undefined;
  if (keys.unwatched.has(key)) return false;
  return keys.watched.has(key) ? true : undefined;
}

/**
 * Watched anime episodes in IMDb numbering, which is what the heatmap cells use.
 *
 * Marking a row writes its provider key, its IMDb key and a compatibility
 * `1:<number>` key. Reading every raw key would light IMDb season 1 for a
 * watched episode of a later season, so each row is checked on its own
 * provider key (then its explicit IMDb key) and reported under its IMDb key.
 */
export function animeWatchedImdbKeys(
  rows: readonly AnimeWatchedRow[],
  manualByOwner: ReadonlyMap<string, ManualWatchedKeys>,
): Set<string> {
  const watched = new Set<string>();
  for (const row of rows) {
    const keys = manualByOwner.get(row.owner);
    const imdbKey = `${row.imdbSeason}:${row.imdbEpisode}`;
    const state =
      keyState(keys, `${row.season}:${row.episode}`) ??
      (row.imdbMapped ? keyState(keys, imdbKey) : undefined);
    if (state) watched.add(imdbKey);
  }
  return watched;
}

const numberFormats = new Map<string, Intl.NumberFormat>();
const dateFormats = new Map<string, Intl.DateTimeFormat>();

function cachedFormat<T>(cache: Map<string, T>, key: string, make: () => T, fallback: () => T): T {
  let format = cache.get(key);
  if (!format) {
    try {
      format = make();
    } catch {
      format = fallback();
    }
    cache.set(key, format);
  }
  return format;
}

/** One decimal in the UI language's separator. Digits stay Latin like the rest of Harbor's UI. */
export function formatRating(rating: number, locale: string): string {
  const options: Intl.NumberFormatOptions = {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
    numberingSystem: "latn",
  };
  return cachedFormat(
    numberFormats,
    locale,
    () => new Intl.NumberFormat(locale, options),
    () => new Intl.NumberFormat("en", options),
  ).format(rating);
}

/** A numeric day/month/year in the UI language. ISO dates are read as calendar dates, not instants. */
export function formatReleaseDate(
  released: string | null | undefined,
  locale: string,
): string | null {
  if (!released) return null;
  const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(released);
  const date = iso
    ? new Date(Date.UTC(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3])))
    : new Date(released);
  if (Number.isNaN(date.getTime())) return released;
  const options: Intl.DateTimeFormatOptions = {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    numberingSystem: "latn",
    ...(iso ? { timeZone: "UTC" } : {}),
  };
  const key = `${locale}|${iso ? "utc" : "local"}`;
  return cachedFormat(
    dateFormats,
    key,
    () => new Intl.DateTimeFormat(locale, options),
    () => new Intl.DateTimeFormat("en", options),
  ).format(date);
}

/**
 * Keeps a number, date or sign together in left-to-right order inside right-to-left text, so
 * "08/08/2011" or "8.5-" is not reshuffled by the surrounding Arabic.
 */
export function isolateLtr<T extends string | null | undefined>(text: T): T {
  return text ? (`\u2066${text}\u2069` as T) : text;
}
