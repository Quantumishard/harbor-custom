import { isAndroid, isTvBuild, isTvDevice } from "@/lib/platform";

export const SYNC_PLATFORMS = ["desktop", "phone", "tv"] as const;
export type SyncPlatform = (typeof SYNC_PLATFORMS)[number];
export type PrefsSection = "prefs.shared" | `prefs.${SyncPlatform}`;

/** The browser app shares the desktop interface, so it shares the desktop settings too. */
export function syncPlatform(): SyncPlatform {
  if (isTvBuild() || isTvDevice()) return "tv";
  if (isAndroid()) return "phone";
  if (typeof navigator !== "undefined" && /\b(iPhone|iPod|iPad)\b/.test(navigator.userAgent)) {
    return "phone";
  }
  return "desktop";
}

export function prefsSection(platform: SyncPlatform): PrefsSection {
  return `prefs.${platform}`;
}
