import type { Settings } from "@/lib/settings/types";
import { DEFAULT } from "@/lib/settings/defaults";
import { readActiveSettingsRaw } from "@/lib/settings/profile-store";

export const WATCHED_THRESHOLD_OPTIONS = [50, 55, 60, 65, 70, 75, 80, 85, 90, 95, 100] as const;

type WatchedThresholdSettings = Pick<
  Settings,
  "animeWatchedThreshold" | "nonAnimeWatchedThreshold"
>;

let currentThresholds: WatchedThresholdSettings | null = null;
let cachedRaw: string | null | undefined;
let cachedRawThresholds: WatchedThresholdSettings | null = null;

export function setCurrentWatchedThresholds(settings: WatchedThresholdSettings): void {
  currentThresholds = settings;
}

function readWatchedThresholds(): WatchedThresholdSettings {
  if (currentThresholds) return currentThresholds;
  try {
    const raw = readActiveSettingsRaw();
    if (raw === cachedRaw && cachedRawThresholds) return cachedRawThresholds;
    cachedRaw = raw;
    const parsed = raw ? (JSON.parse(raw) as Partial<WatchedThresholdSettings>) : {};
    cachedRawThresholds = {
      animeWatchedThreshold: parsed.animeWatchedThreshold ?? DEFAULT.animeWatchedThreshold,
      nonAnimeWatchedThreshold: parsed.nonAnimeWatchedThreshold ?? DEFAULT.nonAnimeWatchedThreshold,
    };
    return cachedRawThresholds;
  } catch {
    return {
      animeWatchedThreshold: DEFAULT.animeWatchedThreshold,
      nonAnimeWatchedThreshold: DEFAULT.nonAnimeWatchedThreshold,
    };
  }
}

/** The percentage the user picked, or null while each service keeps its own cut-off. */
export function configuredWatchedThreshold(
  settings: WatchedThresholdSettings,
  isAnime: boolean,
): number | null {
  const value = isAnime ? settings.animeWatchedThreshold : settings.nonAnimeWatchedThreshold;
  return typeof value === "number" && Number.isFinite(value)
    ? Math.min(100, Math.max(50, value))
    : null;
}

/** The user's threshold in percent, or the caller's own cut-off `defaultPct` while none is picked. */
export function watchedThreshold(
  settings: WatchedThresholdSettings,
  isAnime: boolean,
  defaultPct: number,
): number {
  return configuredWatchedThreshold(settings, isAnime) ?? defaultPct;
}

export function watchedThresholdForId(
  id: string,
  isAnime: boolean | undefined,
  defaultPct: number,
): number {
  return watchedThreshold(
    readWatchedThresholds(),
    isAnime ?? /^(?:kitsu|mal|anilist|anidb):/.test(id),
    defaultPct,
  );
}

export function configuredWatchedThresholdForId(
  id: string,
  isAnime: boolean | undefined,
): number | null {
  return configuredWatchedThreshold(
    readWatchedThresholds(),
    isAnime ?? /^(?:kitsu|mal|anilist|anidb):/.test(id),
  );
}

export function isAnimePlayback(src: {
  meta: { type: string; id: string };
  isAnime?: boolean;
  episode?: { kitsuStreamId?: string } | null;
}): boolean {
  return (
    src.meta.type === "anime" ||
    src.isAnime === true ||
    !!src.episode?.kitsuStreamId ||
    /^(?:kitsu|mal|anilist|anidb):/.test(src.meta.id)
  );
}
