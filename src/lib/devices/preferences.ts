import { BUFFER_SIZES } from "@/lib/player/buffer-profile";
import type { Settings } from "@/lib/settings/types";

// New fields are local until reviewed. Never serialize the entire settings object.
const toggles = `
mpvDownmixStereo showSkipButton autoSkipOutro autoSkipRecap queueDrivesNav scrollUpTrailer adSkipEnabled adReportAlwaysShow autoSkipAd subBold subAssNormalizeSize subHideSdh subShowInPip subLiftAboveControls resumeDetailScroll bigPictureButton instantPlay instantPlaybackPreparation torrentFullDownload
playerVolumeSfx blurComments blurEpisodes requirePreferredLanguage showImdbBadge showSubtitleIndicator showTmdbBadge showRtBadge showMalBadge showMetacriticBadge showLetterboxdBadge showMdblistBadge showTraktBadge showDetailRatings showImdbDetail showTmdbDetail showMalDetail showRtDetail showRtAudienceDetail showLetterboxdDetail showMetacriticDetail showTraktDetail showMdblistDetail showTraktComments showSimklBadge showSimklDetail showDubBadge showQualityBadge showCardBadges liquidGlass posterBackdropExpansion posterFocusedCard posterDockMagnification top10Ribbon playerTitleSeriesFirst playerTitleLogo harborCursor detailTrailerAutoplay heroBackdropCarousel detailTrailerAudio heroFull heroFullQuality heroTrailers heroTrailerAudio navIconAnimations screensaver resumePrompt resumePlayback keepFullscreenOnExit fullscreenRestorePosition contentAdvisoryToast contentAdvisoryShowIgnore playerVolumeHud playerSpeedWheel playerSpeedHud navbarSleepTimer showWatchedButton showPopcornBadge showEpisodeJumper episodeAutoScroll showEpisodeRating showEpisodeDescription episodeHiding hdEpisodeImages episodeArcGroups tvdbOrderPanel tvdbSeasonExplorer anilistBlurComments showAnilistComments
playerHdrToSdr playerMotionInterp playerAnime4k playerAnime4kAnimeOnly playerAnime4kIndicator playerSmartPicture playerSmartSharpen playerSmartLineThinner playerP2pChip showQualityInfo autoNextStreamOnStall autoSkipIntro seasonSourceLock subAssNative bigPictureAutoStart bigPictureMosaic bigPictureBackdropZoom audioNormalize autoPlayNextEpisode stillWatching keyboardPauseShowsControls hideWatchedInCatalogs hideWatchedInHero hideWatchedInMoreLikeThis moreLikeThisOnAiringSeries hideUnreleased localEpisodeSortDesc smoothScroll showSimklCard showLetterboxdCard showPlaylistsTab hideSpoilers spoilerHideThumbnails spoilerHideTitles spoilerHideDescriptions spoilerSkipNext streamBackdropBlur songCardDetails musicSeekThumb musicSeekThumbHover homeShowAllAddonRows homeNewEpisodes libraryBookmarkedOnly addonOnlyMetadata searchTmdbTopMatch cinemetaEnabled animeOnlyInAnimeRoom cwAdvanceNext cwHideCaughtUp cwPlayUnreleased fullscreenClockEnabled fullscreenClockShowSeconds fullscreenClockShowEndTime mangaEnabled translateTitles translateDescriptions
`
  .trim()
  .split(/\s+/);
export const choices: Record<string, string[]> = {
  subStyle: ["shadow", "outline", "box"],
  subAlignX: ["left", "center", "right"],
  subAssOverride: ["no", "yes", "force", "scale", "strip", "font"],
  playerEngine: ["auto", "html5", "mpv"],
  mpvBufferSize: [...BUFFER_SIZES],
  posterQuality: ["balanced", "high", "max"],
  "tone-mapping": ["", "bt.2390", "hable", "mobius", "reinhard", "spline"],
  trailerQuality: ["auto", "360p", "720p", "1080p", "best"],
  autoplayTrailerQuality: ["auto", "360p", "720p", "1080p", "best"],
  cropMode: ["fit", "fill", "stretch", "zoom", "16:9", "4:3", "21:9", "1.85:1", "original"],
  audioProfile: ["off", "bass", "voice", "bass-reduce", "night"],
  endScreenOnZero: ["close", "play"],
  heroFeed: ["trending", "trakt", "simkl", "classic"],
  animeCwEnd: ["hide", "timer"],
  pipBehavior: ["resize", "native"],
  homeMode: ["harbor", "classic"],
  playerAnime4kMode: ["A", "B", "C", "AA", "BB", "CA"],
  playerAnime4kTier: ["fast", "hq"],
  playerSmartStrength: ["light", "balanced", "max"],
  playerSmartLook: ["faithful", "stylized"],
  playerDisplayPanel: ["auto", "lcd", "oled"],
  playbackSourcePreference: ["ask", "online", "local", "home-server"],
  bigPictureSound: ["none", "glass", "modern", "cinematic", "retro"],
};
export const ranges: Record<string, [number, number, number]> = {
  volumeBoostMax: [1, 6, 0.5],
  nextEpisodeLeadSec: [-1, 120, 1],
  endScreenLeadSec: [-1, 1859, 1],
  endScreenCountdownSec: [0, 120, 1],
  stillWatchingAfter: [2, 5, 1],
  skipButtonHideSec: [0, 30, 5],
  sharpen: [0, 2, 0.05],
  heroShadow: [0, 100, 5],
  episodeCardScale: [1, 1.45, 0.05],
  autoNextStreamOnStallSec: [1, 60, 1],
  animeWatchedThreshold: [50, 100, 5],
  nonAnimeWatchedThreshold: [50, 100, 5],
  bigPictureOverscan: [0, 0.1, 0.005],
  subOpacity: [0.2, 1, 0.05],
  subBoxOpacity: [0.2, 1, 0.05],
  subBorderSize: [0, 6, 0.5],
  subMarginY: [0, 100, 1],
  subFontSize: [12, 120, 1],
  seekBackStepSec: [1, 120, 1],
  seekForwardStepSec: [1, 120, 1],
  brightness: [-50, 50, 1],
  contrast: [-50, 50, 1],
  gamma: [-50, 50, 1],
  saturation: [-50, 50, 1],
  hue: [-50, 50, 1],
};
const tweaks = new Set([
  "sharpen",
  "tone-mapping",
  "brightness",
  "contrast",
  "saturation",
  "gamma",
  "hue",
  "inverse-tone-mapping",
]);
const colors = new Set(["subFontColor", "subBorderColor", "subBoxColor"]);
const nullable = new Set([
  "animeWatchedThreshold",
  "nonAnimeWatchedThreshold",
  "bigPictureOverscan",
]);
export type DevicePreferences = Record<string, boolean | string | number>;
export function readPreferences(settings: Settings) {
  const result: DevicePreferences = {};
  for (const key of [
    ...toggles,
    ...colors,
    ...Object.keys(choices),
    ...Object.keys(ranges),
    "inverse-tone-mapping",
  ]) {
    const value =
      key === "tone-mapping"
        ? (settings.mpvTweaks?.[key] ?? "")
        : tweaks.has(key)
          ? key === "inverse-tone-mapping"
            ? settings.mpvTweaks?.[key] === "yes"
            : Number(settings.mpvTweaks?.[key] ?? 0)
          : nullable.has(key) && settings[key as keyof Settings] === null
            ? 0
            : settings[key as keyof Settings];
    if (validPreference(key, value)) result[key] = value;
  }
  return result;
}
export function validPreference(key: string, value: unknown): value is string | number | boolean {
  if (value === 0 && nullable.has(key)) return true;
  if (typeof value === "boolean") return key === "inverse-tone-mapping" || toggles.includes(key);
  if (colors.has(key)) return typeof value === "string" && /^#[a-f0-9]{6}$/i.test(value);
  if (typeof value === "string")
    return Object.prototype.hasOwnProperty.call(choices, key) && choices[key].includes(value);
  if (
    typeof value !== "number" ||
    !Number.isFinite(value) ||
    !Object.prototype.hasOwnProperty.call(ranges, key)
  )
    return false;
  const [min, max, step] = ranges[key];
  return (
    value >= min && value <= max && Math.abs(value / step - Math.round(value / step)) < 0.000001
  );
}
export function preferencePatch(
  settings: Settings,
  key: string,
  value: unknown,
): Partial<Settings> | null {
  if (!validPreference(key, value)) return null;
  if (tweaks.has(key)) {
    const mpvTweaks = { ...settings.mpvTweaks };
    if (value === false || value === 0 || value === "") delete mpvTweaks[key];
    else mpvTweaks[key] = value === true ? "yes" : String(value);
    return { mpvTweaks };
  }
  if (nullable.has(key)) return { [key]: value === 0 ? null : value };
  return typeof settings[key as keyof Settings] === typeof value ? { [key]: value } : null;
}
