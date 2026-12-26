import { HARBOR_API_BASE } from "@/lib/config/endpoints";
import type { MangaReadingState } from "@/lib/manga-reading-state";
import type { UiLanguage } from "@/lib/i18n/languages";
import { stripColorTag } from "@/lib/manga/title";
import { mangaDiscordCover, onMangaCoverResolved } from "./manga-cover";
import { fill, rpcText } from "./phrases";
import { cardImage } from "./square-poster";
import type { EpisodeSiteInfo } from "./episode-info";
import {
  baseId,
  discordLinkSite,
  profileFor,
  type DiscordLinkSite,
  type DiscordTitleProfile,
} from "./title-profiles";

const IS_TAURI = typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

// Discord strips buttons that link to its own invites: discord.gg makes it
// reject the whole activity (presence vanishes), discord.com/invite is dropped
// silently. A community-invite button needs a redirect on a domain we own.
const WEBSITE_URL = "https://harborcommunity.site";
/** Discord drops a button whose label is longer than this. */
const BUTTON_LABEL_MAX = 32;
/** How long a paused song keeps its presence before it clears. */
const MUSIC_PAUSED_HIDE_MS = 3500;

export type { DiscordLinkSite };

type DiscordConfig = {
  android?: boolean;
  enabled: boolean;
  hideTitle: boolean;
  showWhenPaused: boolean;
  showWhenBrowsing: boolean;
  showPoster: boolean;
  showTimestamp: boolean;
  showPartyJoin: boolean;
  showMusic: boolean;
  hideMusicWhenPaused: boolean;
  showWebsiteButton: boolean;
  linkSite: DiscordLinkSite;
  showTitleLink: boolean;
  showEpisodeLink: boolean;
  /** Show the episode description on the card. Off keeps the card to the name and score. */
  showDescription: boolean;
  /** Language of the text Harbor writes on the card. */
  language: UiLanguage;
  /** Per-title cards. Unused, or no match, keeps the global choices for a title. */
  profiles: DiscordTitleProfile[];
  useProfiles: boolean;
  /** Put the whole poster in a square frame so Discord does not crop it. */
  squarePosters: boolean;
  /** Add a wishlist line to the card for a browsed title on the watchlist. */
  showWishlist: boolean;
};

export type MusicPresence = {
  title: string;
  artist: string;
  album?: string;
  artwork?: string;
  paused: boolean;
  positionSec: number;
  durationSec: number;
  trackUrl?: string;
  artistUrl?: string;
  albumUrl?: string;
};

export type PlaybackPresence = {
  title: string;
  subtitle?: string;
  metaId?: string;
  metaType?: string;
  posterUrl?: string;
  smallImageUrl?: string;
  year?: string | number;
  season?: number;
  episode?: number;
  episodeTitle?: string;
  episodeDescription?: string;
  imdbUrl?: string;
  episodeImdbUrl?: string;
  /** SIMKL page for the title, used when the link site is SIMKL. */
  simklUrl?: string;
  /** SIMKL page for the episode itself, used when the link site is SIMKL. */
  episodeSimklUrl?: string;
  /** TMDB page for the title, used when the link site is TMDB. */
  tmdbUrl?: string;
  /** TMDB page for the episode itself, used when the link site is TMDB. */
  episodeTmdbUrl?: string;
  /** IMDb score of what plays: the episode's own when the season is known, else the title's. */
  rating?: string | number;
  /** Episode score and air year per link site, for the small badge. */
  siteInfo?: EpisodeSiteInfo;
  paused: boolean;
  positionSec: number;
  durationSec: number;
};

export type BrowsePresence = {
  /** Meta id of the browsed title, used to find its own card settings. */
  metaId?: string;
  metaType?: string;
  details?: string;
  state?: string;
  largeImage?: string;
  largeText?: string;
  /** Overrides the activity name shown in Discord's "Watching <name>" status line. */
  name?: string;
  /** IMDb URL for a "View on IMDb" button. */
  imdbUrl?: string;
  /** SIMKL URL for a "View on SIMKL" button. */
  simklUrl?: string;
  /** TMDB URL for a "View on TMDB" button. */
  tmdbUrl?: string;
  /** IMDb score of the title on screen. */
  rating?: string | number;
  /** True when the browsed title is on the watchlist. */
  inWishlist?: boolean;
  /** Marks a manga hint so the presence can substitute a Discord-safe cover. */
  kind?: "manga";
  /** Manga id, used to disambiguate a common title's poster by author. */
  id?: string;
};

export type PartyPresence = {
  id: string;
  size: number;
  joinUrl?: string;
};

let config: DiscordConfig = {
  enabled: false,
  hideTitle: false,
  showWhenPaused: true,
  showWhenBrowsing: true,
  showPoster: true,
  showTimestamp: true,
  showPartyJoin: true,
  showMusic: true,
  hideMusicWhenPaused: true,
  showWebsiteButton: true,
  linkSite: "harbor",
  showTitleLink: true,
  showEpisodeLink: true,
  showDescription: false,
  language: "en",
  profiles: [],
  useProfiles: false,
  squarePosters: false,
  showWishlist: false,
};
let playback: PlaybackPresence | null = null;
let listenInvite: string | null = null;
let music: MusicPresence | null = null;
// Capture the playback clock when music publishes, not when unrelated activity changes.
let musicStartTs: number | undefined;
let musicEndTs: number | undefined;
let reading: MangaReadingState = null;
let privateReaderActive = false;
let browse: BrowsePresence | null = null;
let party: PartyPresence | null = null;
let lastEnabledSent: boolean | null = null;
let lastKey = "";
let lastStartTs: number | null = null;
let flushTimer: number | null = null;
let musicPausedAt: number | null = null;
let musicHideTimer: number | null = null;

async function call(cmd: string, args?: Record<string, unknown>): Promise<void> {
  if (!IS_TAURI) return;
  try {
    const { invoke } = await import("@tauri-apps/api/core");
    if (config.android) await invoke("android_discord", { request: { cmd, ...args } });
    else await invoke(cmd, args);
  } catch {
    /* discord not running or disabled; harmless */
  }
}

type Computed = { payload: Record<string, unknown> | null; key: string };
type Base = { payload: Record<string, unknown>; key: string } | null;

// Artwork is optional: the native side falls back to the Harbor Discord asset when no
// poster is supplied, so a presence without an image still carries the logo.
// Discord allows 128 characters per line. A longer line ends at a whole sentence or
// word, so the card never shows a half word.
function clipPresence(value: string, limit: number): string {
  const chars = Array.from(value);
  if (chars.length <= limit) return value;
  const head = chars.slice(0, limit).join("");
  const sentence = Math.max(head.lastIndexOf(". "), head.lastIndexOf("! "), head.lastIndexOf("? "));
  if (sentence + 1 >= Math.floor(limit * 0.6)) return head.slice(0, sentence + 1);
  const space = head.lastIndexOf(" ");
  const cut = space > 0 ? head.slice(0, space) : chars.slice(0, limit - 1).join("");
  return `${cut.replace(/[\s,;:.\-\u2013\u2014]+$/u, "")}\u2026`;
}

function getHarborButton(
  show: boolean = config.showWebsiteButton,
  language: UiLanguage = config.language,
): Array<{ label: string; url: string }> {
  if (!show) return [];
  return [{ label: clipPresence(rpcText(language).getHarbor, BUTTON_LABEL_MAX), url: WEBSITE_URL }];
}

type LinkUrls = Partial<Record<DiscordLinkSite, string>>;

/** The page the buttons open: the chosen site, or the first other one that has a link. */
function linkSiteEffective(urls: LinkUrls, site: DiscordLinkSite): DiscordLinkSite {
  const order: DiscordLinkSite[] = [site, "imdb", "simkl", "tmdb"];
  return order.find((candidate) => urls[candidate]) ?? site;
}

export function harborTitleUrl(
  imdbId: string | undefined,
  type: string | undefined,
  season?: number,
  episode?: number,
): string | undefined {
  if (type !== "movie" && type !== "series") return undefined;
  if (!imdbId || !/^tt\d{7,10}$/.test(imdbId)) return undefined;
  const title = `${HARBOR_API_BASE}/themes/api/title/${type}/${imdbId}`;
  if (season === undefined && episode === undefined) return title;
  if (type !== "series") return undefined;
  for (const n of [season, episode]) {
    if (n == null || !Number.isInteger(n) || n < 0 || n > 9999) return undefined;
  }
  return `${title}/${season}/${episode}`;
}

/** The IMDb id of a title, also when it was opened by its TMDB or anime id. */
function imdbIdOf(metaId: string | undefined, imdbUrl: string | undefined): string | undefined {
  const id = baseId(metaId);
  return id.startsWith("tt") ? id : imdbUrl?.match(/\/title\/(tt\d+)/)?.[1];
}

const TMDB_PAGE = "https://www.themoviedb.org";

/** TMDB page for a title. Accepts "tmdb:movie:13", "tmdb:tv:13" or plain numbers. */
export function tmdbTitleUrl(tmdbId: string | undefined, kind: "movie" | "tv"): string | undefined {
  if (!tmdbId) return undefined;
  const parts = tmdbId.split(":");
  const number = parts[parts.length - 1];
  if (!/^[1-9]\d*$/.test(number)) return undefined;
  const type = parts.length === 3 && (parts[1] === "movie" || parts[1] === "tv") ? parts[1] : kind;
  return `${TMDB_PAGE}/${type}/${number}`;
}

/** TMDB page for one episode of a show. */
export function tmdbEpisodeUrl(
  tmdbId: string | undefined,
  season: number | undefined,
  episode: number | undefined,
): string | undefined {
  if (season == null || episode == null) return undefined;
  const show = tmdbTitleUrl(tmdbId, "tv");
  if (!show || !show.includes("/tv/")) return undefined;
  return `${show}/season/${season}/episode/${episode}`;
}

/** SIMKL's redirect opens the title, or the episode when a season and number are given. */
export function simklUrl(
  imdbId: string | undefined,
  season?: number,
  episode?: number,
): string | undefined {
  if (!imdbId || !/^tt\d+$/.test(imdbId)) return undefined;
  const base = `https://api.simkl.com/redirect?to=simkl&imdb=${imdbId}`;
  return season != null && episode != null ? `${base}&season=${season}&episode=${episode}` : base;
}

/** Discord text for a score out of 10: an empty star below 5, a filled one from 5 up. */
function ratingText(value: string | number | undefined): string | undefined {
  const score = typeof value === "number" ? value : Number.parseFloat(value ?? "");
  if (!Number.isFinite(score) || score <= 0 || score > 10) return undefined;
  return `${score < 5 ? "\u2606" : "\u2605"} ${score.toFixed(1)}`;
}

/** The small-badge score: always a bright star, as in "\u2b50 8.4 \u2022 2025". */
function badgeRatingText(value: string | number | undefined): string | undefined {
  const score = typeof value === "number" ? value : Number.parseFloat(value ?? "");
  if (!Number.isFinite(score) || score <= 0 || score > 10) return undefined;
  return `\u2b50 ${score.toFixed(1)}`;
}

/** A full air date (day, month and year) in the card's language. */
function isRtlLanguage(language: string): boolean {
  const base = language.trim().toLowerCase().split("-")[0] ?? "";
  return base === "ar" || base === "he" || base === "fa" || base === "ur";
}

function badgeDateText(date: string | undefined, language: string): string | undefined {
  if (!date) return undefined;
  const value = date.length === 10 ? `${date}T00:00:00Z` : date;
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return undefined;
  try {
    const formatted = new Intl.DateTimeFormat(language, {
      day: "numeric",
      month: "short",
      year: "numeric",
      timeZone: "UTC",
    }).format(parsed);
    // Right-to-left languages read the day first, so wrap the date in marks that
    // keep that order when Discord draws it in a left-to-right card.
    return isRtlLanguage(language) ? `\u200F${formatted}\u200F` : formatted;
  } catch {
    return undefined;
  }
}

/** Episode score and full air date from the chosen link site, else any site that has them. */
function episodeBadgeText(
  playback: PlaybackPresence,
  site: DiscordLinkSite,
  fallbackSite: DiscordLinkSite,
  language: string,
): string | undefined {
  const info = playback.siteInfo;
  if (!info) return undefined;
  const order: DiscordLinkSite[] = [site, fallbackSite, "imdb", "tmdb", "simkl"];
  for (const candidate of order) {
    const entry = info[candidate === "harbor" ? "imdb" : candidate];
    if (!entry) continue;
    const dateText =
      badgeDateText(entry.date, language) ?? (entry.year ? String(entry.year) : undefined);
    const parts = [badgeRatingText(entry.rating), dateText].filter(Boolean);
    if (parts.length > 0) return parts.join(" \u00b7 ");
  }
  return undefined;
}

function readingPageLabel(r: NonNullable<MangaReadingState>): string {
  const hasRange = r.pageEnd != null && r.pageEnd > r.page;
  const page = hasRange ? `${r.page}-${r.pageEnd}` : r.page;
  const template = rpcText(config.language).page;
  return fill(hasRange && template === "Page {p}/{total}" ? "Pages {p}/{total}" : template, {
    p: page,
    total: r.totalPages,
  });
}

function readingProgress(r: NonNullable<MangaReadingState>, separator = ", "): string {
  // Discord rewrites "word N, word N" in large_text into an "SNE M" badge on the
  // compact card too, so combined presence keeps the comma out of its cover text.
  return `${r.chapterLabel}${separator}${readingPageLabel(r)}`;
}

function combinedDetails(manga: string, song: string): string {
  const separator = " | ";
  const room = 128 - separator.length;
  const mangaRoom = Math.max(Math.floor(room / 2), room - Array.from(song).length);
  const first = clipPresence(manga, mangaRoom);
  return first + separator + clipPresence(song, room - Array.from(first).length);
}

/** The title's own card settings, or null to keep the global choices. */
function cardProfile(
  id: string | undefined,
  name: string | undefined,
  image?: string,
): DiscordTitleProfile | null {
  return config.useProfiles ? profileFor(config.profiles, id, name, image) : null;
}

function computeBase(): Base {
  const L = rpcText(config.language);
  const playbackProfile = playback
    ? cardProfile(playback.metaId, playback.title, playback.posterUrl)
    : null;
  // A hidden title never reaches Discord, and it does not fall back to the browsing
  // card either: the presence clears while it plays.
  if (playback && playbackProfile?.hidden) return null;
  const showPaused = playbackProfile?.showWhenPaused ?? config.showWhenPaused;
  if (playback && !(playback.paused && !showPaused)) {
    // A title keeps the global card language and link site unless it sets its own.
    const cardLanguage = playbackProfile?.language ?? "app";
    const LP = cardLanguage === "app" ? L : rpcText(cardLanguage);
    const site = playbackProfile?.linkSite ?? config.linkSite;
    const showWebsite = playbackProfile?.showWebsiteButton ?? config.showWebsiteButton;
    const hideTitle = config.hideTitle || playbackProfile?.showName === false;
    const showPoster = playbackProfile ? playbackProfile.showPoster : config.showPoster;
    const fitPoster = playbackProfile?.squarePosters ?? config.squarePosters;
    const showDescription = playbackProfile
      ? playbackProfile.showDescription
      : config.showDescription;
    const showTitleLink = playbackProfile
      ? (playbackProfile.showTitleLink ?? playbackProfile.showLinks)
      : config.showTitleLink;
    const showEpisodeLink = playbackProfile
      ? (playbackProfile.showEpisodeLink ?? playbackProfile.showLinks)
      : config.showEpisodeLink;
    const showTimestamp = playbackProfile ? playbackProfile.showTimestamp : config.showTimestamp;
    if (hideTitle) {
      return {
        payload: {
          details: LP.watching,
          state: playback.paused ? LP.paused : undefined,
          paused: playback.paused,
        },
        key: `hide:${playback.paused}`,
      };
    }
    const nowSec = Math.floor(Date.now() / 1000);
    const remaining = playback.durationSec - playback.positionSec;
    const live = !playback.paused && playback.durationSec > 0 && remaining > 0;
    const hasEpisode = playback.season != null && playback.episode != null;
    const epTitle = playback.episodeTitle?.trim() || undefined;
    const rawDescription = playback.episodeDescription?.trim() || undefined;
    // Arabic text reads right to left; force that direction so the trailing
    // period sits on the left instead of the right.
    const cardLang = cardLanguage === "app" ? config.language : cardLanguage;
    const isArabic = cardLang === "ar";
    const epDescription =
      rawDescription && isArabic ? `\u200F${rawDescription}\u200F` : rawDescription;
    // The name owns the first line, and the score follows it: for an episode that is the
    // episode's own score, so the description line stays pure text.
    const rating = ratingText(playback.rating);
    const nameLine = hasEpisode && epTitle ? epTitle : playback.title;
    const details =
      (rating
        ? clipPresence(nameLine, 128 - Array.from(` \u00b7 ${rating}`).length) + ` \u00b7 ${rating}`
        : clipPresence(nameLine, 128)) || playback.title;
    // Episode playback never repeats the episode name here: the description is the second
    // line, and the year is the quiet fallback. Other playback keeps its own subtitle.
    const quietLine = hasEpisode
      ? playback.year != null
        ? String(playback.year)
        : undefined
      : playback.subtitle || (playback.year != null ? String(playback.year) : undefined);
    const stateBase =
      showDescription && epDescription ? epDescription : playback.paused ? LP.paused : quietLine;
    const state = stateBase ? clipPresence(stateBase, 128) : undefined;
    // The cover text names the show or movie with its year, for episodes too.
    const titlePart =
      playback.year != null ? `${playback.title} (${playback.year})` : playback.title;
    const largeText = clipPresence(titlePart, 128);
    const id = imdbIdOf(playback.metaId, playback.imdbUrl);
    // Anime catalogues count seasons their own way, so their numbers may name another episode.
    const sameNumbers = /^(tt|tmdb:)/.test(playback.metaId ?? "");
    const titleUrls = {
      harbor: harborTitleUrl(id, playback.metaType),
      imdb: playback.imdbUrl,
      simkl: playback.simklUrl,
      tmdb: playback.tmdbUrl,
    };
    const episodeUrls = {
      harbor:
        hasEpisode && sameNumbers
          ? harborTitleUrl(id, playback.metaType, playback.season, playback.episode)
          : undefined,
      imdb: playback.episodeImdbUrl,
      simkl: playback.episodeSimklUrl,
      tmdb: playback.episodeTmdbUrl,
    };
    const titleSite = linkSiteEffective(titleUrls, site);
    const episodeSite = linkSiteEffective(episodeUrls, site);
    const titleHref = showTitleLink ? titleUrls[titleSite] : undefined;
    const episodeHref = showEpisodeLink ? episodeUrls[episodeSite] : undefined;
    // The small circle names the episode's score and full air date for the chosen site.
    const smallText = hasEpisode
      ? (episodeBadgeText(playback, site, titleSite, cardLang) ??
        `Season ${playback.season ?? 0}, Episode ${playback.episode ?? 0}`)
      : undefined;
    const buttons: Array<{ label: string; url: string }> = [];
    if (titleHref && titleHref.length <= 512) {
      buttons.push({
        label: clipPresence(
          fill(LP.viewOn, { site: discordLinkSite(titleSite).label }),
          BUTTON_LABEL_MAX,
        ),
        url: titleHref,
      });
    }
    if (episodeHref && episodeHref.length <= 512 && episodeHref !== titleHref) {
      buttons.push({
        label: clipPresence(
          fill(LP.viewEpisodeOn, { site: discordLinkSite(episodeSite).label }),
          BUTTON_LABEL_MAX,
        ),
        url: episodeHref,
      });
    }
    // Discord shows two buttons. "Get Harbor" keeps the second one; the episode's page is
    // still a click on the small badge away.
    const getHarbor = getHarborButton(showWebsite, cardLang);
    const shownButtons = [...buttons.slice(0, 2 - getHarbor.length), ...getHarbor];
    const payload: Record<string, unknown> = {
      // The show or movie name becomes Discord's "Watching <name>" status line.
      name: clipPresence(playback.title, 128),
      statusDisplayType: "name",
      details,
      state,
      posterUrl: showPoster ? cardImage(playback.posterUrl, fitPoster) : undefined,
      // Clicking the cover opens the show on the chosen site; the small episode badge
      // opens the episode itself.
      largeUrl: titleHref,
      smallImageUrl: (showPoster && playback.smallImageUrl) || undefined,
      smallUrl: episodeHref,
      largeText,
      smallText,
      buttons: shownButtons,
      startTs: live && showTimestamp ? nowSec - Math.floor(playback.positionSec) : undefined,
      endTs: live && showTimestamp ? nowSec + Math.floor(remaining) : undefined,
      paused: playback.paused,
    };
    // Every visible field joins the key so a button, badge or text change always resends.
    return {
      payload,
      key: `play:${JSON.stringify({
        ...payload,
        startTs: payload.startTs != null ? "ts" : null,
        endTs: payload.endTs != null ? "ts" : null,
      })}`,
    };
  }
  // Keep the manga title first in Discord's collapsed Details display.
  if (reading && music && config.showMusic && !party && !pausedMusicHidden()) {
    if (config.hideTitle) {
      return {
        payload: {
          details: L.readingMusic,
          state: reading.page > 0 ? readingPageLabel(reading) : undefined,
          activityType: "listening",
          paused: music.paused,
        },
        key: `read-music:hide:${readingPageLabel(reading)}:${music.paused}`,
      };
    }
    const title = stripColorTag(reading.title);
    const poster = config.showPoster
      ? cardImage(mangaDiscordCover(reading.cover, title, reading.mangaId), config.squarePosters)
      : undefined;
    const artwork = config.showPoster ? music.artwork : undefined;
    const joinUrl = config.showPartyJoin && listenInvite;
    const buttons = joinUrl
      ? [
          { label: clipPresence(L.listenAlong, BUTTON_LABEL_MAX), url: joinUrl },
          ...getHarborButton(),
        ]
      : music.trackUrl
        ? [
            { label: clipPresence(L.listenInHarbor, BUTTON_LABEL_MAX), url: music.trackUrl },
            ...getHarborButton(),
          ]
        : getHarborButton();
    const details = combinedDetails(title, music.title);
    const state = reading.chapterName ? clipPresence(reading.chapterName, 128) : undefined;
    const largeText = clipPresence(readingProgress(reading, " \u00b7 "), 128);
    const live =
      !music.paused &&
      musicStartTs != null &&
      musicEndTs != null &&
      musicEndTs > Math.floor(Date.now() / 1000);
    return {
      payload: {
        details,
        state,
        posterUrl: poster,
        largeText,
        smallImageUrl: artwork,
        smallText: artwork ? clipPresence(`${music.title} | ${music.artist}`, 128) : undefined,
        smallUrl:
          artwork && music.trackUrl && music.trackUrl.length <= 256 ? music.trackUrl : undefined,
        startTs: live && config.showTimestamp ? musicStartTs : undefined,
        endTs: live && config.showTimestamp ? musicEndTs : undefined,
        activityType: "listening",
        paused: music.paused,
        buttons,
      },
      key: JSON.stringify([
        "read-music",
        details,
        state,
        largeText,
        poster,
        artwork,
        music.title,
        music.artist,
        music.trackUrl,
        joinUrl,
        music.paused,
        live,
      ]),
    };
  }
  if (music && config.showMusic && !party && !pausedMusicHidden()) {
    if (config.hideTitle) {
      return {
        payload: {
          details: L.listening,
          state: music.paused ? L.paused : undefined,
          activityType: "listening",
          paused: music.paused,
        },
        key: `music:hide:${music.paused}`,
      };
    }
    const live =
      !music.paused &&
      musicStartTs != null &&
      musicEndTs != null &&
      musicEndTs > Math.floor(Date.now() / 1000);
    // Discord renders details, state and the large-image text as three lines, so each line
    // carries one credit: the song, the artist, then the album. Repeating the album and
    // artist in two of them reads as a duplicate.
    const state = music.paused ? `${L.paused} · ${music.artist}` : music.artist;
    const joinUrl = config.showPartyJoin && listenInvite;
    const buttons = joinUrl
      ? [
          { label: clipPresence(L.listenAlong, BUTTON_LABEL_MAX), url: joinUrl },
          ...getHarborButton(),
        ]
      : music.trackUrl
        ? [
            { label: clipPresence(L.listenInHarbor, BUTTON_LABEL_MAX), url: music.trackUrl },
            ...getHarborButton(),
          ]
        : getHarborButton();
    return {
      payload: {
        details: music.title,
        detailsUrl: music.trackUrl,
        state,
        stateUrl: music.artistUrl ?? music.trackUrl,
        posterUrl: config.showPoster ? music.artwork : undefined,
        // Discord requires asset hover text to contain at least two characters.
        largeText: music.album && Array.from(music.album).length >= 2 ? music.album : undefined,
        // Asset URLs have a stricter 256-character limit than activity buttons.
        largeUrl: [music.albumUrl, music.trackUrl].find((url) => url && url.length <= 256),
        smallUrl: config.showWebsiteButton ? WEBSITE_URL : undefined,
        startTs: live && config.showTimestamp ? musicStartTs : undefined,
        endTs: live && config.showTimestamp ? musicEndTs : undefined,
        activityType: "listening",
        paused: music.paused,
        buttons,
      },
      key: `music:${joinUrl || ""}|${music.title}|${state}|${music.artwork ?? ""}|${live ? "ts" : "nots"}`,
    };
  }
  if (reading) {
    if (config.hideTitle) {
      return {
        payload: {
          details: L.reading,
          state: reading.page > 0 ? readingPageLabel(reading) : undefined,
        },
        key: `read:hide:${readingPageLabel(reading)}`,
      };
    }
    const progress = readingProgress(reading);
    const state = clipPresence(
      reading.chapterName ? `${progress} | ${reading.chapterName}` : progress,
      128,
    );
    const title = stripColorTag(reading.title);
    const poster = config.showPoster
      ? cardImage(mangaDiscordCover(reading.cover, title, reading.mangaId), config.squarePosters)
      : undefined;
    return {
      payload: {
        details: title,
        state,
        posterUrl: poster,
        largeText: clipPresence(title, 128),
      },
      key: `read:${reading.title}|${state ?? ""}|${progress}|${poster ?? ""}`,
    };
  }
  if (browse && config.showWhenBrowsing) {
    const browseProfile = cardProfile(browse.metaId, browse.name, browse.largeImage);
    if (browseProfile?.hidden) return null;
    const hideTitle = config.hideTitle || browseProfile?.showName === false;
    const showPoster = browseProfile ? browseProfile.showPoster : config.showPoster;
    const fitPoster = browseProfile?.squarePosters ?? config.squarePosters;
    const showTitleLink = browseProfile
      ? (browseProfile.showTitleLink ?? browseProfile.showLinks)
      : config.showTitleLink;
    const browseSite = browseProfile?.linkSite ?? config.linkSite;
    const browseLang =
      browseProfile?.language && browseProfile.language !== "app"
        ? browseProfile.language
        : config.language;
    const LB = browseLang === config.language ? L : rpcText(browseLang);
    if (hideTitle)
      return {
        payload: { details: L.browsing },
        key: "browse:hide",
      };
    const isManga = browse.kind === "manga";
    const details = isManga
      ? stripColorTag(browse.details ?? L.browsing)
      : (browse.details ?? L.browsing);
    const largeText = isManga
      ? stripColorTag(browse.largeText ?? browse.details ?? "")
      : (browse.largeText ?? browse.details);
    // Only manga covers need the AniList safety lookup. Movies, series and season
    // covers keep their real artwork.
    const largeImage = isManga
      ? mangaDiscordCover(browse.largeImage, largeText, browse.id)
      : browse.largeImage;
    const poster = showPoster ? cardImage(largeImage, fitPoster) : undefined;
    const browseUrls = {
      harbor: harborTitleUrl(imdbIdOf(browse.metaId, browse.imdbUrl), browse.metaType),
      imdb: browse.imdbUrl,
      simkl: browse.simklUrl,
      tmdb: browse.tmdbUrl,
    };
    const browseTitleSite = linkSiteEffective(browseUrls, browseSite);
    const titleHref = showTitleLink ? browseUrls[browseTitleSite] : undefined;
    const buttons: Array<{ label: string; url: string }> = [];
    if (titleHref && titleHref.length <= 512) {
      buttons.push({
        label: clipPresence(
          fill(LB.viewOn, { site: discordLinkSite(browseTitleSite).label }),
          BUTTON_LABEL_MAX,
        ),
        url: titleHref,
      });
    }
    buttons.push(
      ...getHarborButton(browseProfile?.showWebsiteButton ?? config.showWebsiteButton, browseLang),
    );
    const rating = ratingText(browse.rating);
    const wishlist =
      (browseProfile?.showWishlist ?? config.showWishlist) && browse.inWishlist
        ? LB.wishlist
        : undefined;
    const state = [browse.state, rating, wishlist].filter(Boolean).join(" \u00b7 ");
    return {
      payload: {
        // With no name, Discord shows the app name ("Watching Harbor") in the status line.
        name: browse.name ? clipPresence(browse.name, 128) : undefined,
        statusDisplayType: "name",
        details: clipPresence(details, 128),
        state: state ? clipPresence(state, 128) : undefined,
        posterUrl: poster,
        // Clicking the poster opens the title on the chosen site.
        largeUrl: titleHref,
        largeText: largeText ? clipPresence(largeText, 128) : undefined,
        buttons: buttons.slice(0, 2),
      },
      key: `browse:${browse.name ?? ""}|${browse.details ?? ""}|${state ?? ""}|${poster ?? ""}|${titleHref ?? ""}|${browse.largeText ?? ""}`,
    };
  }
  if (party) {
    return { payload: { details: L.party }, key: "party-only" };
  }
  return null;
}

function compute(): Computed {
  const L = rpcText(config.language);
  // Privacy takes precedence over every activity, including browsing fallback.
  if (privateReaderActive) return { payload: null, key: "clear" };
  const base = computeBase();
  if (party) {
    const headcount = Math.max(1, party.size);
    const payload: Record<string, unknown> = base ? { ...base.payload } : {};
    let context = base && !config.hideTitle ? (payload.details as string | undefined) : undefined;
    if (context && context.startsWith(L.browsing)) context = undefined;
    if (context && playback && !config.hideTitle) {
      const sub = payload.state as string | undefined;
      if (sub) context = `${context} · ${sub}`;
    }
    const people = headcount === 1 ? "1 👤" : `${headcount} 👥`;
    payload.details = `${L.party} · ${people}`;
    payload.state = context ?? L.lobby;
    payload.buttons =
      party.joinUrl && config.showPartyJoin
        ? [
            { label: clipPresence(L.joinParty, BUTTON_LABEL_MAX), url: party.joinUrl },
            ...getHarborButton(),
          ]
        : getHarborButton();
    const live = typeof payload.startTs === "number";
    return {
      payload,
      key: `party:${party.id}:${headcount}:${context ?? ""}:${party.joinUrl ?? ""}:${live ? "live" : "x"}`,
    };
  }
  if (!base) return { payload: null, key: "clear" };
  return { payload: { buttons: getHarborButton(), ...base.payload }, key: base.key };
}

function flush(): void {
  if (lastEnabledSent !== config.enabled) {
    lastEnabledSent = config.enabled;
    void call("discord_set_enabled", { on: config.enabled });
  }
  if (!config.enabled) {
    lastKey = "";
    lastStartTs = null;
    return;
  }
  const { payload, key } = compute();
  const startTs = payload && typeof payload.startTs === "number" ? payload.startTs : null;
  const seeked = startTs != null && lastStartTs != null && Math.abs(startTs - lastStartTs) > 4;
  if (key === lastKey && !seeked) return;
  lastKey = key;
  lastStartTs = startTs;
  if (payload) void call("discord_set_presence", { p: payload });
  else void call("discord_clear");
}

function schedule(): void {
  if (!IS_TAURI) return;
  if (flushTimer != null) return;
  flushTimer = window.setTimeout(() => {
    flushTimer = null;
    flush();
  }, 800);
}

/** A discrete change (a new song) must not sit behind the debounce. */
function flushNow(): void {
  if (flushTimer != null) {
    window.clearTimeout(flushTimer);
    flushTimer = null;
  }
  flush();
}

// An async AniList cover lookup landing after the first send must re-flush so
// the poster shows without waiting for the next page turn.
onMangaCoverResolved(schedule);

function clearMusicHideTimer(): void {
  if (musicHideTimer != null) {
    window.clearTimeout(musicHideTimer);
    musicHideTimer = null;
  }
}

/**
 * Arms the one-shot hide from the pause itself, so the presence clears on time even when no
 * other state changes while the song sits paused.
 */
function armMusicHideTimer(): void {
  if (music?.paused !== true || musicPausedAt == null || !config.hideMusicWhenPaused) {
    clearMusicHideTimer();
    return;
  }
  if (musicHideTimer != null) return;
  const wait = Math.max(0, MUSIC_PAUSED_HIDE_MS - (Date.now() - musicPausedAt));
  musicHideTimer = window.setTimeout(() => {
    musicHideTimer = null;
    // Flush at the deadline itself: the debounce would add up to another 800ms, and this
    // timer is already the precise moment the presence is supposed to go.
    flush();
  }, wait + 50);
}

/** True once a paused song should no longer occupy the presence. */
function pausedMusicHidden(): boolean {
  if (!music || !music.paused) return false;
  if (!config.showWhenPaused) return true;
  return (
    config.hideMusicWhenPaused &&
    musicPausedAt != null &&
    Date.now() - musicPausedAt >= MUSIC_PAUSED_HIDE_MS
  );
}

export function configureDiscord(next: DiscordConfig): void {
  config = next;
  lastKey = "";
  // Turning the setting on while a song is already paused starts its grace period now;
  // turning it off releases the pause so the song can show again.
  if (next.hideMusicWhenPaused) {
    if (music?.paused === true && musicPausedAt == null) musicPausedAt = Date.now();
  } else {
    musicPausedAt = null;
  }
  armMusicHideTimer();
  schedule();
}

export type ActivityState = { playback: PlaybackPresence | null; party: PartyPresence | null };

const activitySubs = new Set<(s: ActivityState) => void>();

function emitActivity(): void {
  const s: ActivityState = { playback, party };
  for (const fn of activitySubs) fn(s);
}

export function subscribeActivity(fn: (s: ActivityState) => void): () => void {
  activitySubs.add(fn);
  fn({ playback, party });
  return () => {
    activitySubs.delete(fn);
  };
}

export function setPlaybackPresence(p: PlaybackPresence | null): void {
  playback = p;
  schedule();
  emitActivity();
}

export function setMusicPresence(m: MusicPresence | null): void {
  const wasPaused = music?.paused === true;
  const isPaused = m?.paused === true;
  const changedTrack =
    m != null && (music == null || music.title !== m.title || music.artist !== m.artist);
  music = m;
  // A new track, seek, or resume supplies a fresh position. Page turns reuse
  // these absolute timestamps, so Discord's progress never restarts on a turn.
  if (m && !m.paused && m.durationSec > 0 && m.positionSec < m.durationSec) {
    musicStartTs = Math.floor(Date.now() / 1000 - m.positionSec);
    musicEndTs = musicStartTs + Math.floor(m.durationSec);
  } else {
    musicStartTs = undefined;
    musicEndTs = undefined;
  }
  // The grace period starts when the song becomes paused (or a different paused song
  // arrives); a repeated publish of the same paused state must not restart the clock.
  if (!isPaused) musicPausedAt = null;
  else if (!wasPaused || changedTrack) musicPausedAt = Date.now();
  armMusicHideTimer();
  // A track change is a discrete moment; the debounce would leave Discord a step behind.
  if (changedTrack) flushNow();
  else schedule();
}

export function setReadingPresence(r: MangaReadingState): void {
  reading = privateReaderActive ? null : r;
  schedule();
}

export function setPrivateReaderPresence(active: boolean): void {
  if (privateReaderActive === active) return;
  privateReaderActive = active;
  if (active) {
    reading = null;
    flushNow();
  } else {
    // Let the reader or browsing view publish its current state before restoring RPC.
    schedule();
  }
}

export function setBrowsePresence(b: BrowsePresence | null): void {
  browse = b;
  schedule();
}

export function setListenInvite(url: string | null): void {
  listenInvite = url;
  schedule();
}

export function setPartyPresence(p: PartyPresence | null): void {
  party = p;
  schedule();
  emitActivity();
}
