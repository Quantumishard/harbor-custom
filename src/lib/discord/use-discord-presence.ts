import { useEffect, useState, useSyncExternalStore } from "react";
import { usesAndroidMpv } from "@/lib/platform";
import { isTauri } from "@tauri-apps/api/core";
import { useSettings } from "@/lib/settings";
import { useView, type MetaFilter } from "@/lib/view";
import { useTogether } from "@/lib/together/provider";
import { buildInviteUrl } from "@/lib/together/invite";
import { SERVICES } from "@/lib/providers/streaming";
import { awardTypeLabel } from "@/lib/providers/wikidata";
import { awardSourceMeta } from "@/lib/anime-awards";
import { tmdbPerson, tmdbPersonCached } from "@/lib/providers/tmdb/tmdb-people";
import type { Meta } from "@/lib/cinemeta";
import { getMangaReading, subscribeMangaReading } from "@/lib/manga-reading-state";
import { startMusicPresence } from "@/lib/music/presence";
import {
  configureDiscord,
  setBrowsePresence,
  setPartyPresence,
  setReadingPresence,
  simklUrl,
  tmdbTitleUrl,
  type BrowsePresence,
} from "./presence";
import { tmdbFromImdbCached, tmdbIdFromImdb } from "@/lib/providers/tmdb/tmdb-imdb-resolve";
import { useActivityHint } from "./activity-hint";
import {
  discordCardOn,
  keepDiscordConnected,
  useHarborAuthor,
  watchDiscordLink,
} from "./account-link";
import { fill, rpcText, screenText, type ScreenKey } from "./phrases";
import { watchlistHas } from "@/lib/watchlist";
import {
  lookupSeasonPoster,
  registerSeasonPosters,
  seasonPosterVersion,
  shownSeason,
  subscribeSeasonPosters,
} from "@/lib/season-poster-registry";
import type { UiLanguage } from "@/lib/i18n/languages";
import { HARBOR_API_BASE, HARBOR_RELAY_BASE } from "@/lib/config/endpoints";

const JOIN_BASE = HARBOR_RELAY_BASE;

const AWARD_IMG = `${HARBOR_API_BASE}/discord/awards`;
const NORMAL_AWARD_IMG: Record<string, string> = {
  oscar: "oscar.png",
  emmy: "emmy.png",
  golden_globe: "golden-globe.png",
  bafta: "bafta.png",
  critics_choice: "critics-choice.png",
  sag: "sag.png",
  cannes: "cannestrophy.png",
  venice: "venice.png",
  berlin: "berlin.png",
};
const ANIME_AWARD_IMG: Record<string, string> = {
  crunchyroll: "crunchyroll-awards.png",
  taaf: "taaf-icon.png",
  jmaf: "jmaf-icon.png",
  r_anime: "r-anime-icon.png",
  animation_kobe: "animation-kobe.png",
};

/** The card line of each screen that labels itself with a fixed sentence. */
const SCREEN_BY_KIND: Record<string, ScreenKey> = {
  home: "home",
  discover: "discover",
  movies: "movies",
  shows: "shows",
  anime: "anime",
  manga: "manga",
  live: "live",
  library: "library",
  calendar: "calendar",
  queue: "queue",
  addons: "addons",
  "addon-detail": "addons",
  settings: "settings",
  picker: "picker",
};

/** The language the card is written in: the picker's own choice, or the interface's. */
function cardLanguage(settings: {
  discordLanguage: "app" | UiLanguage;
  uiLanguage: UiLanguage;
}): UiLanguage {
  return settings.discordLanguage === "app" ? settings.uiLanguage : settings.discordLanguage;
}
const LAUNCH_LABEL_MS = 2500;

function imdbUrlFor(id: string | undefined): string | undefined {
  const imdbId = id?.startsWith("tt") ? id.split(":")[0] : undefined;
  return imdbId ? `https://www.imdb.com/title/${imdbId}/` : undefined;
}

function metaBrowse(
  m: Meta,
  lang: UiLanguage,
  tmdbId: string | null,
  season?: number,
): BrowsePresence {
  const L = rpcText(lang);
  const year = typeof m.releaseInfo === "string" ? m.releaseInfo.slice(0, 4) : undefined;
  const type = m.type === "series" ? "Series" : m.type === "movie" ? "Movie" : undefined;
  const state = [year, type].filter(Boolean).join(" · ") || undefined;
  let largeImage: string | undefined;
  if (m.type === "series" && season != null) {
    largeImage =
      lookupSeasonPoster([m.id, m.imdb_id], season) ??
      (m.seasonPosters ?? m.app_extras?.seasonPosters)?.[season];
  }
  return {
    metaId: m.id,
    metaType: m.type,
    name: m.name,
    details: fill(L.browseTitle, { name: m.name }),
    state,
    largeImage: largeImage ?? m.poster ?? undefined,
    largeText: year ? `${m.name} (${year})` : m.name,
    imdbUrl: imdbUrlFor(m.id) ?? imdbUrlFor(m.imdb_id),
    simklUrl: simklUrl(m.id?.startsWith("tt") ? m.id.split(":")[0] : undefined),
    tmdbUrl: tmdbTitleUrl(tmdbId ?? undefined, m.type === "movie" ? "movie" : "tv"),
    rating: m.imdbRating,
    inWishlist: watchlistHas(m.id),
  };
}

function pickerBrowse(
  m: Meta,
  lang: UiLanguage,
  tmdbId: string | null,
  activeSeason?: number,
): BrowsePresence {
  const year = typeof m.releaseInfo === "string" ? m.releaseInfo.slice(0, 4) : undefined;
  let largeImage: string | undefined;
  if (m.type === "series" && activeSeason != null) {
    largeImage =
      lookupSeasonPoster([m.id, m.imdb_id], activeSeason) ??
      (m.seasonPosters ?? m.app_extras?.seasonPosters)?.[activeSeason];
  }
  return {
    metaId: m.id,
    metaType: m.type,
    name: m.name,
    details: fill(rpcText(lang).picking, { name: m.name }),
    largeImage: largeImage ?? m.poster ?? undefined,
    largeText: year ? `${m.name} (${year})` : m.name,
    imdbUrl: imdbUrlFor(m.id) ?? imdbUrlFor(m.imdb_id),
    simklUrl: simklUrl(m.id?.startsWith("tt") ? m.id.split(":")[0] : undefined),
    tmdbUrl: tmdbTitleUrl(tmdbId ?? undefined, m.type === "movie" ? "movie" : "tv"),
    rating: m.imdbRating,
    inWishlist: watchlistHas(m.id),
  };
}

function seasonKeyForMeta(
  m: Meta | undefined,
  activeSeason: number | undefined,
): number | undefined {
  if (m?.type !== "series" || activeSeason == null || activeSeason < 1) return undefined;
  return activeSeason;
}

function filterBrowse(f: MetaFilter, lang: UiLanguage): BrowsePresence {
  const L = rpcText(lang);
  const screen = screenText(lang, f.mediaType === "movie" ? "movies" : "shows");
  if (f.kind === "year")
    return { details: fill(L.browseTitle, { name: `${f.value} · ${screen}` }) };
  if (f.kind === "runtime")
    return { details: fill(L.browseTitle, { name: `${f.value} min · ${screen}` }) };
  if (f.kind === "country")
    return { details: fill(L.browseTitle, { name: `${f.name} · ${screen}` }), largeText: f.name };
  return { details: fill(L.browseTitle, { name: `${f.name} · ${screen}` }), largeText: f.name };
}

function personBrowse(name: string, profilePath: string | null, lang: UiLanguage): BrowsePresence {
  return {
    details: name || screenText(lang, "lookingUp"),
    state: screenText(lang, "castCrew"),
    largeImage: profilePath ? `https://image.tmdb.org/t/p/w300${profilePath}` : undefined,
    largeText: name || undefined,
  };
}

export function useDiscordPresence(): void {
  const { settings } = useSettings();
  const author = useHarborAuthor();
  const cardOn = discordCardOn(settings, author);
  const accountId = author?.id;
  const linked = !!author?.discordPresence;
  const { topKind, service, meta, picker, awardType, animeAwardSource, filter, personId } =
    useView();
  const hint = useActivityHint();
  const posterVersion = useSyncExternalStore(
    subscribeSeasonPosters,
    seasonPosterVersion,
    seasonPosterVersion,
  );
  const manga = useSyncExternalStore(subscribeMangaReading, getMangaReading, getMangaReading);
  const { snapshot } = useTogether();
  const relayUrl = settings.togetherRelayUrl;
  const lang = cardLanguage(settings);
  const [launched, setLaunched] = useState(false);
  const [tmdbId, setTmdbId] = useState<string | null>(null);
  const browseMeta = meta ?? picker?.meta;
  const browseMetaId = browseMeta?.id ?? "";
  const browseMetaType = browseMeta?.type;
  const browseActiveSeason = seasonKeyForMeta(browseMeta, shownSeason(browseMeta?.id));

  // Keep the shared season poster map fed from whatever title is on screen.
  useEffect(() => {
    if (!browseMeta) return;
    registerSeasonPosters(
      [browseMeta.id, browseMeta.imdb_id],
      browseMeta.seasonPosters ?? browseMeta.app_extras?.seasonPosters,
    );
  }, [browseMeta]);

  const browseCardOn = cardOn && settings.discordShowWhenBrowsing && !settings.discordHideTitle;

  // A TMDB button on a browsed title needs that title's TMDB id.
  useEffect(() => {
    setTmdbId(browseMetaId.startsWith("tmdb:") ? browseMetaId : null);
    if (!browseCardOn || !browseMetaId || browseMetaId.startsWith("tmdb:")) return;
    if (!browseMetaId.startsWith("tt") || !settings.tmdbKey) return;
    const base = browseMetaId.split(":")[0];
    const cached = tmdbFromImdbCached(base);
    if (cached !== undefined) {
      setTmdbId(cached);
      return;
    }
    let cancelled = false;
    void tmdbIdFromImdb(settings.tmdbKey, base, browseMetaType === "series" ? "series" : "movie")
      .then((id) => {
        if (!cancelled && id) setTmdbId(id);
      })
      .catch(() => {
        /* no TMDB id: the button falls back to the other site */
      });
    return () => {
      cancelled = true;
    };
  }, [browseCardOn, browseMetaId, browseMetaType, settings.tmdbKey]);

  useEffect(() => {
    const id = window.setTimeout(() => setLaunched(true), LAUNCH_LABEL_MS);
    return () => window.clearTimeout(id);
  }, []);

  useEffect(() => {
    configureDiscord({
      android: usesAndroidMpv(),
      enabled: cardOn,
      hideTitle: settings.discordHideTitle,
      showWhenPaused: settings.discordShowWhenPaused,
      showWhenBrowsing: settings.discordShowWhenBrowsing,
      showPoster: settings.discordShowPoster,
      showTimestamp: settings.discordShowTimestamp,
      showPartyJoin: settings.discordShowPartyJoin,
      showMusic: settings.discordMusicPresence,
      hideMusicWhenPaused: settings.discordHideMusicWhenPaused,
      showWebsiteButton: settings.discordShowWebsiteButton,
      linkSite: settings.discordLinkSite,
      showTitleLink: settings.discordShowLinkButton,
      showEpisodeLink: settings.discordShowEpisodeLinkButton,
      showDescription: settings.discordShowDescription,
      language: cardLanguage(settings),
      profiles: settings.discordTitleProfiles,
      useProfiles: settings.discordTitleProfilesEnabled,
      squarePosters: settings.discordSquarePosters,
      showWishlist: settings.discordShowWishlist,
    });
  }, [
    cardOn,
    settings.discordHideTitle,
    settings.discordShowWhenPaused,
    settings.discordShowWhenBrowsing,
    settings.discordShowPoster,
    settings.discordShowTimestamp,
    settings.discordShowPartyJoin,
    settings.discordMusicPresence,
    settings.discordHideMusicWhenPaused,
    settings.discordShowWebsiteButton,
    settings.discordLinkSite,
    settings.discordShowLinkButton,
    settings.discordShowEpisodeLinkButton,
    settings.discordShowDescription,
    settings.discordLanguage,
    settings.uiLanguage,
    settings.discordTitleProfilesEnabled,
    settings.discordTitleProfiles,
    settings.discordSquarePosters,
    settings.discordShowWishlist,
  ]);

  useEffect(() => {
    if (isTauri() && cardOn && linked && accountId) return keepDiscordConnected();
  }, [cardOn, linked, accountId]);

  useEffect(() => {
    if (isTauri() && accountId && !linked) return watchDiscordLink();
  }, [linked, accountId]);

  useEffect(() => startMusicPresence(), []);

  useEffect(() => {
    setReadingPresence(manga);
  }, [manga]);

  useEffect(() => {
    const L = rpcText(lang);
    if (topKind === "player") return;
    if (!launched) {
      setBrowsePresence({ details: screenText(lang, "launch") });
      return;
    }
    if (hint) {
      setBrowsePresence(hint);
      return;
    }
    if (topKind === "meta" && meta) {
      setBrowsePresence(metaBrowse(meta, lang, tmdbId, browseActiveSeason));
      return;
    }
    if (topKind === "picker" && picker?.meta) {
      const pickerSeason =
        picker.episode?.season ?? picker.seasonEpisodes?.[0]?.season ?? shownSeason(picker.meta.id);
      setBrowsePresence(pickerBrowse(picker.meta, lang, tmdbId, pickerSeason));
      return;
    }
    if (topKind === "service" && service) {
      setBrowsePresence({
        details: fill(L.browseTitle, {
          name: SERVICES[service]?.name ?? screenText(lang, "launch"),
        }),
      });
      return;
    }
    if (topKind === "award" && awardType) {
      const label = awardTypeLabel(awardType, 2);
      const file = NORMAL_AWARD_IMG[awardType];
      setBrowsePresence({
        details: fill(L.browseTitle, { name: label }),
        state: screenText(lang, "awards"),
        largeImage: file ? `${AWARD_IMG}/${file}?v=2` : undefined,
        largeText: label,
      });
      return;
    }
    if (topKind === "anime-award" && animeAwardSource) {
      const name = awardSourceMeta(animeAwardSource)?.name;
      const file = ANIME_AWARD_IMG[animeAwardSource];
      setBrowsePresence({
        details: fill(L.browseTitle, { name: name ?? screenText(lang, "awards") }),
        state: screenText(lang, "awards"),
        largeImage: file ? `${AWARD_IMG}/${file}?v=2` : undefined,
        largeText: name ?? screenText(lang, "awards"),
      });
      return;
    }
    if (topKind === "filter" && filter) {
      setBrowsePresence(filterBrowse(filter, lang));
      return;
    }
    if (topKind === "person" && personId != null) {
      const cached = tmdbPersonCached(personId);
      if (cached) {
        setBrowsePresence(personBrowse(cached.name, cached.profilePath, lang));
        return;
      }
      setBrowsePresence({ details: screenText(lang, "lookingUp") });
      let cancelled = false;
      void tmdbPerson(settings.tmdbKey, personId).then((p) => {
        if (!cancelled && p) setBrowsePresence(personBrowse(p.name, p.profilePath, lang));
      });
      return () => {
        cancelled = true;
      };
    }
    setBrowsePresence({ details: screenText(lang, SCREEN_BY_KIND[topKind] ?? "launch") });
  }, [
    topKind,
    service,
    meta,
    picker,
    awardType,
    animeAwardSource,
    filter,
    personId,
    settings.tmdbKey,
    hint,
    launched,
    lang,
    tmdbId,
    browseActiveSeason,
    posterVersion,
  ]);

  useEffect(() => {
    if (snapshot.state !== "joined" || !snapshot.room) {
      setPartyPresence(null);
      return;
    }
    const joinUrl = relayUrl ? buildInviteUrl(relayUrl, snapshot.room, JOIN_BASE) : undefined;
    setPartyPresence({
      id: snapshot.room,
      size: Math.max(1, snapshot.participants.length),
      joinUrl,
    });
  }, [snapshot.state, snapshot.room, snapshot.participants.length, relayUrl]);
}
