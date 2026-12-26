import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import {
  setPlaybackPresence,
  simklUrl,
  tmdbEpisodeUrl,
  tmdbTitleUrl,
} from "@/lib/discord/presence";
import { getPlaybackPosition, subscribePlaybackClock } from "@/lib/player/playback-clock";
import type { PlayerSnapshot } from "@/lib/player/bridge";
import type { PlayerSrc } from "@/lib/view";
import {
  lookupSeasonPoster,
  registerSeasonPoster,
  registerSeasonPosters,
  seasonPosterVersion,
  shownSeason,
  subscribeSeasonPosters,
} from "@/lib/season-poster-registry";
import { isAnimeId } from "@/lib/series-episodes";
import { resolvePreferredAnimeTitle } from "@/lib/anime-title";
import { meta as cinemetaMeta } from "@/lib/cinemeta";
import { imdbEpisodeId } from "@/lib/episode-reviews";
import { harborImdbEpisodes, harborImdbEpisodesCached } from "@/lib/providers/harbor-imdb";
import { useSettings } from "@/lib/settings";
import { useDiscordCardOn } from "@/lib/discord/account-link";
import { tmdbFromImdbCached, tmdbIdFromImdb } from "@/lib/providers/tmdb/tmdb-imdb-resolve";
import { effectiveTmdbLanguage } from "@/lib/providers/tmdb/tmdb-client";
import { tmdbLiteMeta, tmdbMetadataOverview } from "@/lib/providers/tmdb/tmdb-lite";
import { get as tmdbGet } from "@/lib/providers/tmdb/tmdb-client";
import { tmdbPosterUrl } from "@/lib/providers/tmdb/tmdb-image-rungs";
import {
  simklEpisodeSiteInfo,
  tmdbEpisodeSiteInfo,
  type EpisodeSiteInfo,
  type SiteEpisodeInfo,
} from "@/lib/discord/episode-info";
import { aiTranslateOverview, aiTranslateTitle } from "@/lib/metadata-ai-translation";
import { isGenericEpisodeName } from "@/lib/providers/anime-episode-build";
import { tmdbEpisodeNames } from "@/lib/providers/tmdb/tmdb-episode-names";
import { tmdbSearchTitle } from "@/lib/providers/tmdb/tmdb-catalogs";

const POSITION_REFRESH_MS = 30000;
const SEEK_DRIFT_SEC = 5;
const ANIME_META_ID = /^(kitsu|mal|anilist):/;

export function usePlaybackPresence(params: {
  src: PlayerSrc;
  snap: PlayerSnapshot;
  season: number | undefined;
  episode: number | undefined;
  liveGuideOpen: boolean;
}) {
  const { src, snap, season, episode, liveGuideOpen } = params;
  const { settings } = useSettings();
  const discordOn = useDiscordCardOn(settings);
  const posterVersion = useSyncExternalStore(
    subscribeSeasonPosters,
    seasonPosterVersion,
    seasonPosterVersion,
  );
  // An anime episode can carry its provider's season number, which differs from the one
  // picked on the title's page, so its card uses the picked season.
  const pickedSeason = isAnimeId(src.meta.id ?? "") ? shownSeason(src.meta.id) : undefined;
  const cardSeason = pickedSeason ?? src.episode?.imdbSeason ?? season;
  const seasonPosterMap = src.meta.seasonPosters ?? src.meta.app_extras?.seasonPosters;
  const metaIds = useMemo(
    () => [src.meta.id, src.imdbId, src.meta.imdb_id, src.episode?.sourceMetaId],
    [src.meta.id, src.imdbId, src.meta.imdb_id, src.episode?.sourceMetaId],
  );
  // A play started from Home or the picker has no detail page to report its posters.
  useEffect(() => {
    registerSeasonPosters(metaIds, seasonPosterMap, { fill: true });
  }, [metaIds, seasonPosterMap]);
  const [preferredTitle, setPreferredTitle] = useState<string | null>(null);
  const [fetchedOverview, setFetchedOverview] = useState<string | null>(null);
  const [localizedTitle, setLocalizedTitle] = useState<string | null>(null);
  const [localizedOverview, setLocalizedOverview] = useState<string | null>(null);
  const [translatedShowTitle, setTranslatedShowTitle] = useState<string | null>(null);
  const [translatedEpisodeTitle, setTranslatedEpisodeTitle] = useState<string | null>(null);
  const [translatedEpisodeOverview, setTranslatedEpisodeOverview] = useState<string | null>(null);
  const [tmdbEpisodeText, setTmdbEpisodeText] = useState<{
    name?: string;
    overview?: string;
    still?: string;
  } | null>(null);
  const [seasonPosterUrl, setSeasonPosterUrl] = useState<string | null>(null);

  const [lookedUpEpisodeId, setLookedUpEpisodeId] = useState<string | null>(null);
  const [episodeRating, setEpisodeRating] = useState<number | null>(null);
  const [tmdbId, setTmdbId] = useState<string | null>(null);
  const [resolvedImdbId, setResolvedImdbId] = useState<string | null>(null);
  const [imdbAirDate, setImdbAirDate] = useState<string | null>(null);
  const [tmdbSiteInfo, setTmdbSiteInfo] = useState<SiteEpisodeInfo>({});
  const [simklSiteInfo, setSimklSiteInfo] = useState<SiteEpisodeInfo>({});
  const targetLanguage = settings.tmdbLanguage || effectiveTmdbLanguage() || "en";
  const targetBase = targetLanguage.trim().toLowerCase().split("-")[0] || "en";
  const rawEpisodeName = src.episode?.name?.trim() || "";
  const episodeNameSource =
    rawEpisodeName && !isGenericEpisodeName(rawEpisodeName)
      ? rawEpisodeName
      : tmdbEpisodeText?.name?.trim() || "";
  const episodeOverviewSource =
    src.episode?.overview?.trim() ||
    tmdbEpisodeText?.overview?.trim() ||
    fetchedOverview?.trim() ||
    undefined;

  // These lookups only fill the Discord card, so nothing is asked while it shows no title.
  const cardOn = discordOn && !settings.discordHideTitle;
  const wantsDescription =
    cardOn &&
    (settings.discordShowDescription ||
      (settings.discordTitleProfilesEnabled &&
        settings.discordTitleProfiles.some((profile) => profile.showDescription)));

  // Playing from Home carries an English title and overview. Resolve the localized
  // ones from TMDB so the card matches the detail page when a non-English
  // metadata language is selected.
  useEffect(() => {
    setLocalizedTitle(null);
    setLocalizedOverview(null);
    const id = tmdbId;
    if (!cardOn || !id || !settings.tmdbKey) return;
    const base = (effectiveTmdbLanguage() || "en").split("-")[0]?.toLowerCase() ?? "en";
    if (base === "en") return;
    let cancelled = false;
    void tmdbLiteMeta(settings.tmdbKey, id)
      .then((m) => {
        if (!cancelled && m?.name) setLocalizedTitle(m.name);
      })
      .catch(() => {});
    void tmdbMetadataOverview(settings.tmdbKey, id)
      .then((ov) => {
        if (!cancelled && ov?.trim()) setLocalizedOverview(ov.trim());
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [cardOn, tmdbId, settings.tmdbKey, src.meta.type]);

  // Translate the title from Home into the selected metadata language when TMDB
  // has no localized title for it.
  useEffect(() => {
    setTranslatedShowTitle(null);
    if (!cardOn || targetBase === "en" || localizedTitle?.trim()) return;
    const raw = (preferredTitle ?? src.meta.name ?? "").trim();
    if (!raw) return;
    let cancelled = false;
    void aiTranslateTitle(raw, { language: targetLanguage })
      .then((text) => {
        if (!cancelled && text?.trim() && text.trim() !== raw) {
          setTranslatedShowTitle(text.trim());
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [cardOn, preferredTitle, src.meta.name, localizedTitle, targetLanguage, targetBase]);

  // An episode launched from Home carries English text from the addon. Translate
  // its name and description into the selected language for the card.
  useEffect(() => {
    setTranslatedEpisodeTitle(null);
    if (!cardOn || targetBase === "en" || !episodeNameSource) return;
    if (isGenericEpisodeName(episodeNameSource)) return;
    let cancelled = false;
    void aiTranslateTitle(episodeNameSource, { language: targetLanguage })
      .then((text) => {
        if (!cancelled && text?.trim()) setTranslatedEpisodeTitle(text.trim());
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [cardOn, episodeNameSource, targetLanguage, targetBase]);

  useEffect(() => {
    setTranslatedEpisodeOverview(null);
    if (!cardOn || targetBase === "en" || !wantsDescription || !episodeOverviewSource) return;
    let cancelled = false;
    void aiTranslateOverview(episodeOverviewSource, { language: targetLanguage })
      .then((text) => {
        if (!cancelled && text?.trim()) setTranslatedEpisodeOverview(text.trim());
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [cardOn, episodeOverviewSource, wantsDescription, targetLanguage, targetBase]);

  // Home launches can lack the episode's real title, overview and still. Read them
  // from TMDB (already translated to the metadata language) so the card stays whole.
  useEffect(() => {
    setTmdbEpisodeText(null);
    const s = src.episode?.imdbSeason ?? season;
    const e = src.episode?.imdbEpisode ?? episode;
    if (!cardOn || !tmdbId || !settings.tmdbKey || s == null || e == null) return;
    if (src.meta.type === "movie") return;
    const rawName = src.episode?.name?.trim() || "";
    const needTitle = !rawName || isGenericEpisodeName(rawName);
    const needOverview = wantsDescription && !src.episode?.overview?.trim();
    const needStill = !src.episode?.still;
    if (!needTitle && !needOverview && !needStill) return;
    let cancelled = false;
    void tmdbEpisodeNames(settings.tmdbKey, tmdbId, s)
      .then((map) => {
        if (cancelled) return;
        const hit = map.get(e);
        if (!hit) return;
        if (!hit.name && !hit.overview && !hit.still) return;
        setTmdbEpisodeText({
          name: hit.name || undefined,
          overview: hit.overview || undefined,
          still: hit.still || undefined,
        });
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [
    cardOn,
    tmdbId,
    settings.tmdbKey,
    src.meta.type,
    src.episode?.imdbSeason,
    src.episode?.imdbEpisode,
    src.episode?.name,
    src.episode?.overview,
    src.episode?.still,
    wantsDescription,
    season,
    episode,
  ]);

  // Presence shows one title for the whole session, but the meta a launch
  // carries depends on where it came from: a Kitsu addon meta is the Kitsu
  // canonical title (often romaji), while the detail page resolves an English
  // one. Resolve it the same way the cards do so both agree.
  useEffect(() => {
    const id = src.meta.id ?? "";
    const wanted = discordOn || settings.shareWatchPresence;
    if (!wanted || !ANIME_META_ID.test(id)) {
      setPreferredTitle(null);
      return;
    }
    let cancelled = false;
    void resolvePreferredAnimeTitle(id, settings.animeTitleLanguage)
      .then((title) => {
        if (!cancelled) setPreferredTitle(title?.trim() || null);
      })
      .catch(() => {
        if (!cancelled) setPreferredTitle(null);
      });
    return () => {
      cancelled = true;
    };
  }, [src.meta.id, settings.animeTitleLanguage, discordOn, settings.shareWatchPresence]);

  // Playing straight from Home can carry an episode without its description. Ask the
  // cached metadata for that episode's overview so the second Discord line still fills.
  useEffect(() => {
    const metaId = src.meta.id ?? "";
    const s = src.episode?.imdbSeason ?? season;
    const e = src.episode?.imdbEpisode ?? episode;
    setFetchedOverview(null);
    if (!wantsDescription) return;
    if (s == null || e == null) return;
    if (src.episode?.overview?.trim()) return;
    if (!metaId.startsWith("tt")) return;
    let cancelled = false;
    void cinemetaMeta(src.meta.type === "movie" ? "movie" : "series", metaId)
      .then((m) => {
        if (cancelled || !m?.videos) return;
        const video = m.videos.find((v) => v.season === s && v.episode === e);
        const overview = (video?.overview || video?.description)?.trim();
        if (overview) setFetchedOverview(overview);
      })
      .catch(() => {
        /* no metadata: the presence falls back to the year */
      });
    return () => {
      cancelled = true;
    };
  }, [
    wantsDescription,
    src.meta.id,
    src.meta.type,
    src.episode?.overview,
    src.episode?.imdbSeason,
    src.episode?.imdbEpisode,
    season,
    episode,
  ]);

  // A show's Discord card carries the score of the episode that plays, never the series'
  // average, so read it from the episode ratings Harbor already caches.
  useEffect(() => {
    const metaId = src.meta.id ?? "";
    const seriesId = resolvedImdbId ?? (metaId.startsWith("tt") ? metaId.split(":")[0] : undefined);
    const s = src.episode?.imdbSeason ?? season;
    const e = src.episode?.imdbEpisode ?? episode;
    setEpisodeRating(null);
    if (!cardOn || !seriesId || s == null || e == null) return;
    const key = `${s}:${e}`;
    const cached = harborImdbEpisodesCached(seriesId)?.get(key);
    if (cached != null) {
      setEpisodeRating(cached);
      return;
    }
    let cancelled = false;
    void harborImdbEpisodes(seriesId)
      .then((map) => {
        if (!cancelled) setEpisodeRating(map.get(key) ?? null);
      })
      .catch(() => {
        /* no score: the card keeps its other lines */
      });
    return () => {
      cancelled = true;
    };
  }, [
    cardOn,
    resolvedImdbId,
    src.meta.id,
    src.episode?.imdbSeason,
    src.episode?.imdbEpisode,
    season,
    episode,
  ]);

  // A show played from TMDB metadata can arrive without its IMDb id. Resolve it from
  // TMDB so the IMDb and SIMKL links (and the episode button) stay available.
  useEffect(() => {
    setResolvedImdbId(null);
    if (!cardOn) return;
    const metaId = src.meta.id ?? "";
    const direct = metaId.startsWith("tt")
      ? metaId.split(":")[0]
      : src.imdbId?.startsWith("tt")
        ? src.imdbId.split(":")[0]
        : src.meta.imdb_id?.startsWith("tt")
          ? src.meta.imdb_id
          : undefined;
    if (direct) {
      setResolvedImdbId(direct);
      return;
    }
    if (!tmdbId || !settings.tmdbKey) return;
    const match = /^tmdb:(movie|tv):(\d+)$/.exec(tmdbId);
    if (!match) return;
    let cancelled = false;
    void tmdbGet<{ external_ids?: { imdb_id?: string | null } }>(
      settings.tmdbKey,
      `${match[1]}/${match[2]}`,
      { append_to_response: "external_ids" },
    )
      .then((data) => {
        const imdb = data?.external_ids?.imdb_id;
        if (!cancelled && imdb?.startsWith("tt")) setResolvedImdbId(imdb);
      })
      .catch(() => {
        /* no IMDb id: the link falls back to another site */
      });
    return () => {
      cancelled = true;
    };
  }, [cardOn, src.meta.id, src.meta.imdb_id, src.imdbId, tmdbId, settings.tmdbKey]);

  // The episode's full IMDb air date, for the small Discord badge.
  useEffect(() => {
    setImdbAirDate(null);
    const metaId = src.meta.id ?? "";
    const seriesId = resolvedImdbId ?? (metaId.startsWith("tt") ? metaId.split(":")[0] : undefined);
    const s = src.episode?.imdbSeason ?? season;
    const e = src.episode?.imdbEpisode ?? episode;
    if (!cardOn || src.meta.type === "movie" || s == null || e == null) return;
    const episodeDate = src.episode?.airDate?.trim() || undefined;
    if (!seriesId) {
      if (episodeDate) setImdbAirDate(episodeDate);
      return;
    }
    let cancelled = false;
    void cinemetaMeta("series", seriesId)
      .then((m) => {
        if (cancelled) return;
        const video = m?.videos?.find((v) => v.season === s && v.episode === e);
        const date = (video?.released || video?.firstAired || episodeDate || "").trim();
        if (date) setImdbAirDate(date);
      })
      .catch(() => {
        if (!cancelled && episodeDate) setImdbAirDate(episodeDate);
      });
    return () => {
      cancelled = true;
    };
  }, [
    cardOn,
    resolvedImdbId,
    src.meta.id,
    src.meta.type,
    src.episode?.imdbSeason,
    src.episode?.imdbEpisode,
    src.episode?.airDate,
    season,
    episode,
  ]);

  // The episode's TMDB score and air year, for the small Discord badge.
  useEffect(() => {
    setTmdbSiteInfo({});
    const s = src.episode?.imdbSeason ?? season;
    const e = src.episode?.imdbEpisode ?? episode;
    if (!cardOn || !tmdbId || !settings.tmdbKey || src.meta.type === "movie") return;
    if (s == null || e == null) return;
    let cancelled = false;
    void tmdbEpisodeSiteInfo(settings.tmdbKey, tmdbId, s, e)
      .then((info) => {
        if (!cancelled) setTmdbSiteInfo(info);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [
    cardOn,
    tmdbId,
    settings.tmdbKey,
    src.meta.type,
    src.episode?.imdbSeason,
    src.episode?.imdbEpisode,
    season,
    episode,
  ]);

  // The episode's SIMKL score and air year, for the small Discord badge.
  useEffect(() => {
    setSimklSiteInfo({});
    const showImdbId =
      resolvedImdbId ?? (src.meta.id?.startsWith("tt") ? src.meta.id.split(":")[0] : undefined);
    const s = src.episode?.imdbSeason ?? season;
    const e = src.episode?.imdbEpisode ?? episode;
    if (!cardOn || !showImdbId || src.meta.type === "movie" || s == null || e == null) return;
    let cancelled = false;
    void simklEpisodeSiteInfo(showImdbId, s, e)
      .then((info) => {
        if (!cancelled) setSimklSiteInfo(info);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [
    cardOn,
    resolvedImdbId,
    src.meta.id,
    src.meta.type,
    src.episode?.imdbSeason,
    src.episode?.imdbEpisode,
    season,
    episode,
  ]);

  // The Discord "View episode on IMDb" button should open that one episode, not the
  // season list, so resolve its own IMDb id from the series id.
  useEffect(() => {
    const metaId = src.meta.id ?? "";
    const seriesId = resolvedImdbId ?? (metaId.startsWith("tt") ? metaId.split(":")[0] : undefined);
    const s = src.episode?.imdbSeason ?? season;
    const e = src.episode?.imdbEpisode ?? episode;
    setLookedUpEpisodeId(null);
    const epImdb = src.episode?.imdbId?.startsWith("tt")
      ? src.episode.imdbId.split(":")[0]
      : undefined;
    // Some add-ons put the series' own IMDb id on every episode. That is not the
    // episode page, so ignore it and look up the real episode id from the series.
    const seriesIds = [
      resolvedImdbId,
      metaId.startsWith("tt") ? metaId.split(":")[0] : undefined,
      src.imdbId?.startsWith("tt") ? src.imdbId.split(":")[0] : undefined,
      src.meta.imdb_id?.startsWith("tt") ? src.meta.imdb_id.split(":")[0] : undefined,
    ];
    if (epImdb && !seriesIds.includes(epImdb)) return;
    if (!cardOn || !seriesId || s == null || e == null) return;
    let cancelled = false;
    void imdbEpisodeId(seriesId, s, e)
      .then((id) => {
        if (!cancelled && id) setLookedUpEpisodeId(id);
      })
      .catch(() => {
        /* keep the season link */
      });
    return () => {
      cancelled = true;
    };
  }, [
    cardOn,
    resolvedImdbId,
    src.meta.id,
    src.meta.imdb_id,
    src.imdbId,
    src.episode?.imdbId,
    src.episode?.imdbSeason,
    src.episode?.imdbEpisode,
    season,
    episode,
  ]);

  // A TMDB button needs the title's TMDB id, which a Cinemeta meta does not carry.
  useEffect(() => {
    const metaId = src.meta.id ?? "";
    setTmdbId(metaId.startsWith("tmdb:") ? metaId : null);
    if (!cardOn || !settings.tmdbKey) return;
    if (metaId.startsWith("tmdb:")) return;
    if (metaId.startsWith("tt")) {
      const baseImdb = metaId.split(":")[0];
      const cached = tmdbFromImdbCached(baseImdb);
      if (cached !== undefined) {
        setTmdbId(cached);
        return;
      }
      let cancelled = false;
      void tmdbIdFromImdb(
        settings.tmdbKey,
        baseImdb,
        src.meta.type === "series" ? "series" : "movie",
      )
        .then((id) => {
          if (!cancelled && id) setTmdbId(id);
        })
        .catch(() => {
          /* no TMDB id: the button falls back to the other site */
        });
      return () => {
        cancelled = true;
      };
    }
    if (metaId.startsWith("kitsu:")) {
      const title = (src.meta.name ?? "").trim();
      if (!title) return;
      const year =
        typeof src.meta.releaseInfo === "string"
          ? Number(src.meta.releaseInfo.slice(0, 4))
          : undefined;
      let cancelled = false;
      void tmdbSearchTitle(settings.tmdbKey, "series", title, year)
        .then((meta) => {
          if (!cancelled && meta?.id) {
            const numeric = String(meta.id).split(":").pop();
            if (numeric && /^\d+$/.test(numeric)) setTmdbId(`tmdb:tv:${numeric}`);
          }
        })
        .catch(() => {
          /* no TMDB id: the button falls back to the other site */
        });
      return () => {
        cancelled = true;
      };
    }
  }, [cardOn, src.meta.id, src.meta.name, src.meta.type, src.meta.releaseInfo, settings.tmdbKey]);

  // Each season can carry its own poster. Fetch it from TMDB so the Discord
  // cover changes when the season changes, instead of keeping the show poster.
  useEffect(() => {
    setSeasonPosterUrl(null);
    const s = cardSeason;
    if (!cardOn || s == null || !tmdbId || !settings.tmdbKey) return;
    if (src.meta.type === "movie") return;
    const numeric = String(tmdbId).split(":").pop();
    if (!numeric || !/^\d+$/.test(numeric)) return;
    let cancelled = false;
    void tmdbGet<any>(settings.tmdbKey, `tv/${numeric}`)
      .then((data) => {
        if (cancelled || !data?.seasons) return;
        const match = data.seasons.find((x: any) => x.season_number === s);
        const url = tmdbPosterUrl(match?.poster_path ?? null);
        if (url) {
          registerSeasonPoster([src.meta.id, src.imdbId, src.meta.imdb_id], s, url);
          setSeasonPosterUrl(url);
        }
      })
      .catch(() => {
        /* keep the show poster */
      });
    return () => {
      cancelled = true;
    };
  }, [
    cardOn,
    tmdbId,
    cardSeason,
    src.meta.type,
    src.meta.id,
    src.imdbId,
    src.meta.imdb_id,
    settings.tmdbKey,
  ]);

  useEffect(() => {
    if (snap.status !== "playing" && snap.status !== "paused") {
      setPlaybackPresence(null);
      return;
    }
    if (src.meta.id?.startsWith("iptv:")) return;
    const year =
      typeof src.meta.releaseInfo === "string" ? src.meta.releaseInfo.slice(0, 4) : undefined;
    const epLabel =
      season != null && episode != null
        ? `S${src.episode?.imdbSeason ?? season} E${src.episode?.imdbEpisode ?? episode}`
        : undefined;
    const epTitle =
      translatedEpisodeTitle ?? (episodeNameSource || undefined) ?? src.episode?.name?.trim();
    const epLine = epLabel && epTitle ? `${epLabel} · ${epTitle}` : epLabel;
    const title =
      localizedTitle ?? translatedShowTitle ?? preferredTitle ?? src.meta.name ?? "Untitled";
    // Addon IMDb ids can carry a season:episode suffix (tt0460649:3:8); keep the base id.
    const showImdbSource = src.meta.id?.startsWith("tt")
      ? src.meta.id
      : (src.imdbId ?? src.meta.imdb_id ?? resolvedImdbId);
    const showImdbId = showImdbSource?.startsWith("tt") ? showImdbSource.split(":")[0] : undefined;
    const epSeason = src.episode?.imdbSeason ?? season;
    const epNumber = src.episode?.imdbEpisode ?? episode;
    // Most series carry no IMDb id for a single episode; the looked-up one arrives a
    // moment later. Until then the button opens IMDb's episode list for that season.
    const rawEpImdbId =
      src.episode?.imdbId && src.episode.imdbId.startsWith("tt")
        ? src.episode.imdbId.split(":")[0]
        : undefined;
    // Only an id that differs from the series page is the episode's own page.
    const epImdbId =
      rawEpImdbId && rawEpImdbId !== showImdbId ? rawEpImdbId : (lookedUpEpisodeId ?? undefined);
    const episodeImdbUrl = epImdbId
      ? `https://www.imdb.com/title/${epImdbId}/`
      : showImdbId && epSeason != null && epNumber != null
        ? `https://www.imdb.com/title/${showImdbId}/episodes/?season=${epSeason}&episode=${epNumber}`
        : undefined;
    const siteInfo: EpisodeSiteInfo = {};
    if (epSeason != null && epNumber != null) {
      const imdbInfo: SiteEpisodeInfo = {};
      if (episodeRating != null) imdbInfo.rating = episodeRating;
      if (imdbAirDate) {
        imdbInfo.date = imdbAirDate;
        const year = /^(\d{4})/.exec(imdbAirDate)?.[1];
        if (year) imdbInfo.year = Number(year);
      }
      if (imdbInfo.rating != null || imdbInfo.year != null || imdbInfo.date != null)
        siteInfo.imdb = imdbInfo;
      if (
        tmdbSiteInfo.rating != null ||
        tmdbSiteInfo.year != null ||
        tmdbSiteInfo.date != null ||
        tmdbSiteInfo.still != null
      )
        siteInfo.tmdb = tmdbSiteInfo;
      if (simklSiteInfo.rating != null || simklSiteInfo.year != null || simklSiteInfo.date != null)
        siteInfo.simkl = simklSiteInfo;
    }
    const posterUrl =
      (cardSeason != null
        ? (lookupSeasonPoster(metaIds, cardSeason) ?? seasonPosterMap?.[cardSeason])
        : undefined) ??
      seasonPosterUrl ??
      src.meta.poster ??
      src.meta.background ??
      undefined;
    const smallImageUrl =
      src.episode?.still || tmdbEpisodeText?.still || tmdbSiteInfo.still || undefined;
    const publish = () =>
      setPlaybackPresence({
        title,
        subtitle: epLine || year,
        metaId: src.meta.id ?? undefined,
        metaType: src.meta.type ?? undefined,
        posterUrl,
        smallImageUrl,
        year,
        season: cardSeason,
        episode: src.episode?.imdbEpisode ?? episode,
        episodeTitle: epTitle,
        episodeDescription:
          translatedEpisodeOverview ??
          episodeOverviewSource ??
          // TMDB's text here is the whole show's, which must not pose as the episode's.
          (epNumber != null ? undefined : localizedOverview) ??
          undefined,
        imdbUrl: showImdbId ? `https://www.imdb.com/title/${showImdbId}/` : undefined,
        episodeImdbUrl,
        simklUrl: simklUrl(showImdbId),
        episodeSimklUrl:
          showImdbId && epSeason != null && epNumber != null
            ? simklUrl(showImdbId, epSeason, epNumber)
            : undefined,
        tmdbUrl: tmdbTitleUrl(tmdbId ?? undefined, src.meta.type === "movie" ? "movie" : "tv"),
        episodeTmdbUrl: tmdbEpisodeUrl(
          tmdbId ?? undefined,
          src.episode?.imdbSeason ?? season,
          src.episode?.imdbEpisode ?? episode,
        ),
        // An episode shows its own score. A movie, or a show with no episode number,
        // shows the title's score.
        rating:
          epSeason != null && epNumber != null ? (episodeRating ?? undefined) : src.meta.imdbRating,
        siteInfo,
        paused: snap.status === "paused",
        positionSec: getPlaybackPosition(),
        durationSec: snap.durationSec,
      });
    publish();
    // A resume is applied as a seek after the file loads, so the first publish
    // above can land while the position is still 0 — Discord would then show
    // 0:00 until the slow refresh. Re-publish as soon as the position jumps away
    // from where playback was heading.
    let basePos = getPlaybackPosition();
    let baseAt = Date.now();
    const offClock = subscribePlaybackClock(() => {
      const pos = getPlaybackPosition();
      const at = Date.now();
      if (Math.abs(pos - (basePos + (at - baseAt) / 1000)) <= SEEK_DRIFT_SEC) return;
      basePos = pos;
      baseAt = at;
      publish();
    });
    if (snap.status !== "playing") return offClock;
    const tick = window.setInterval(publish, POSITION_REFRESH_MS);
    return () => {
      window.clearInterval(tick);
      offClock();
    };
  }, [
    snap.status,
    snap.durationSec,
    src.meta.id,
    src.meta.name,
    src.meta.poster,
    src.meta.releaseInfo,
    src.meta.imdbRating,
    src.imdbId,
    src.episode?.name,
    src.episode?.still,
    src.episode?.overview,
    src.episode?.imdbId,
    src.episode?.imdbSeason,
    src.episode?.imdbEpisode,
    fetchedOverview,
    tmdbId,
    lookedUpEpisodeId,
    episodeRating,
    resolvedImdbId,
    imdbAirDate,
    tmdbSiteInfo,
    simklSiteInfo,
    src.liveProgram,
    season,
    episode,
    preferredTitle,
    localizedTitle,
    translatedShowTitle,
    translatedEpisodeTitle,
    translatedEpisodeOverview,
    tmdbEpisodeText,
    episodeNameSource,
    episodeOverviewSource,
    localizedOverview,
    seasonPosterUrl,
    metaIds,
    seasonPosterMap,
    cardSeason,
    posterVersion,
    src.meta.background,
  ]);

  useEffect(() => {
    if (!(src.meta.id?.startsWith("iptv:") ?? false)) return;
    if (snap.status !== "playing" && snap.status !== "paused") {
      setPlaybackPresence(null);
      return;
    }
    if (liveGuideOpen) {
      setPlaybackPresence({
        title: "Browsing the TV guide",
        subtitle: "Live TV",
        paused: false,
        positionSec: 0,
        durationSec: 0,
      });
      return;
    }
    const lead = src.liveProgram || src.meta.name || "Live TV";
    setPlaybackPresence({
      title: `Live · ${lead}`,
      subtitle: src.liveProgram ? src.meta.name : undefined,
      posterUrl: src.meta.poster ?? undefined,
      paused: snap.status === "paused",
      positionSec: 0,
      durationSec: 0,
    });
  }, [liveGuideOpen, snap.status, src.meta.id, src.meta.name, src.meta.poster, src.liveProgram]);

  useEffect(() => () => setPlaybackPresence(null), []);
}
