import { EpisodeWindow } from "./episode-window";
import { sceneHomeEnabled } from "@/lib/scene/scene-page";
import {
  HEATMAP_JUMP_EXPIRY_MS,
  scrollToHeatmapEpisode,
  type HeatmapJump,
} from "./episode-heatmap-jump";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { Eye, EyeOff } from "lucide-react";
import { EpisodeJumper } from "@/components/episode-jumper";
import { providerForModel } from "@/lib/ai-models";
import { CrossSeasonResults } from "./series-episodes/cross-season-results";
import { CinemetaFallback } from "./series-episodes/cinemeta-fallback";
import { EpisodeAiMode } from "./series-episodes/episode-ai-mode";
import { EpisodeSearchBar, EpisodeSearchToggle } from "./series-episodes/episode-search-controls";
import { EpisodeWatchedMenu, type WatchedMenuTarget } from "@/components/episode-watched-menu";
import {
  manualEpisodeKeys,
  manualWatchedVersion,
  subscribeManualWatched,
} from "@/lib/manual-watched";
import { useHiddenEpisodes } from "@/lib/hidden-episodes";
import type { Meta } from "@/lib/cinemeta";
import { absoluteNumberFor, seasonOffsets } from "@/lib/episode-absolute";
import { episodeSearchVideos } from "@/lib/episode-search";
import { getEpisodeProgress, resumeDefaultSeason } from "@/lib/episode-progress";
import { scrollToDataEp } from "@/lib/episode-scroll";
import { getViewedSeason } from "@/lib/season-view-pref";
import { tmdbSeasonEpisodes, type Episode, type Season } from "@/lib/providers/tmdb";
import { effectiveTmdbLanguage, tmdbLanguageIso } from "@/lib/providers/tmdb/tmdb-client";
import type { OrderedEpisode } from "@/lib/providers/tvdb-order";
import { pickPreferredEpisodeOverview, pickPreferredEpisodeTitle } from "@/lib/localized-text";
import {
  PREFERRED_TEXT_SCORE,
  preferredVideoName,
  preferredVideoOverview,
} from "@/lib/meta-resource";
import { setShownSeason } from "@/lib/season-poster-registry";
import { useSettings } from "@/lib/settings";
import { effectiveOrderProvider, tvdbPanelEnabled } from "@/lib/settings/episode-order";
import { useTrakt } from "@/lib/trakt/provider";
import { useSimkl } from "@/lib/simkl/provider";
import { usePublicMetaDb } from "@/lib/publicmetadb/provider";
import { useT } from "@/lib/i18n";
import { EpisodeGridControls } from "./episode-grid-controls";
import { EpisodeLayoutToggle } from "./episode-layout-toggle";
import { EpisodeRow } from "./series-episode-row";
import { EpisodeGridSkeleton } from "./episode-grid-skeleton";
import { EpisodeStrip } from "./episode-strip";
import { RandomEpisodeButton } from "./random-episode-button";
import { EpisodeDownloadsMenu } from "./episode-downloads-menu";
import { SeasonArcPicker } from "./series-episodes/season-arc-picker";
import { useSeasonArcPicker } from "./series-episodes/use-season-arc-picker";
import { useMarkSeason } from "./series-episodes/use-mark-season";
import { useArcGroups } from "./series-episodes/use-arc-groups";
import { OrderedEpisodes } from "./series-episodes/ordered-episodes";
import { useEpisodeOrder } from "./series-episodes/use-episode-order";
import { useEpisodeEnrich } from "./series-episodes/use-episode-enrich";
import { useEpisodeImdbRatings } from "./use-episode-imdb-ratings";
import { selectOmdbSeasonsForOrder } from "@/lib/omdb-season-queue";
import { useWatchedSets } from "./series-episodes/use-watched-sets";
import { useEpisodeProgressMap } from "./series-episodes/use-episode-progress-map";
import { useTvdbSeasonTypes } from "./series-episodes/use-tvdb-season-types";
import { useSeriesTvdbStills } from "./series-episodes/use-series-tvdb-stills";
import { TvdbOrderPanel } from "./series-episodes/tvdb-order-panel";
import { SeasonExplorer } from "./season-explorer";
import { useSeasonExplorerView } from "./use-season-explorer";
import { SeasonStepper, pickerStepKeys } from "./season-stepper";
import { useEpisodeAutoScroll, type AutoScrollTarget } from "./use-episode-auto-scroll";
import { rememberRenderedEpisodeRuntimes } from "./episode-runtime-registry";

export function SeriesEpisodes({
  meta,
  pageActive,
  tvId,
  imdbId,
  seasons,
  seasonPosters,
  lastEpisodeAir,
  scrollRef,
  cinemetaVideos,
  stremioWatched,
  resumeSeason,
  resumeEpisode,
  orderProviderOverride,
  heatmapJump,
  seasonOverviewsBySource,
  synopsisOrder,
  onSeasonPosters,
}: {
  meta: Meta;
  pageActive: boolean;
  tvId: number;
  imdbId: string | null;
  seasons: Season[];
  seasonPosters?: Record<number, string>;
  lastEpisodeAir?: { seasonNumber: number; airDate: string | null };
  scrollRef: React.RefObject<HTMLElement | null>;
  cinemetaVideos?: NonNullable<Meta["videos"]>;
  stremioWatched?: Set<string>;
  resumeSeason?: number;
  resumeEpisode?: number;
  orderProviderOverride?: "tmdb" | "tvdb";
  /** A request from the episode heatmap to bring one episode into view. */
  heatmapJump?: HeatmapJump | null;
  seasonOverviewsBySource?: Record<
    string,
    { sourceName?: string; overviews: Record<number, string> }
  >;
  synopsisOrder?: string[];
  onSeasonPosters?: (posters: Record<number, string> | undefined) => void;
}) {
  const t = useT();
  const { settings, update } = useSettings();
  const reserveList = settings.episodeLayout === "list" && sceneHomeEnabled();
  const metadataLanguage = tmdbLanguageIso();
  const seasonCacheKey = (season: number) => `${tvId}:${metadataLanguage}:${season}`;
  const { isConnected: traktConnected } = useTrakt();
  const { isConnected: simklConnected } = useSimkl();
  const { isConnected: pmdbConnected } = usePublicMetaDb();
  const mwVersion = useSyncExternalStore(subscribeManualWatched, manualWatchedVersion);
  const [watchedMenu, setWatchedMenu] = useState<WatchedMenuTarget | null>(null);
  const [epSearch, setEpSearch] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const [aiMode, setAiMode] = useState(false);
  const [showHidden, setShowHidden] = useState(false);
  const aiProvider = providerForModel(settings.aiSearchModel);
  const searching = epSearch.trim().length > 0;
  const openWatchedMenu = (
    e: React.MouseEvent,
    season: number,
    episode: number,
    watched: boolean,
  ) => {
    e.preventDefault();
    const selected = [...orderedEps, ...enrichedEpisodes].find(
      (ep) => ep.seasonNumber === season && ep.episodeNumber === episode,
    );
    const video = cinemetaVideos?.find(
      (entry) => entry.season === season && entry.episode === episode,
    );
    setWatchedMenu({
      x: e.clientX,
      y: e.clientY,
      season,
      episode,
      watched,
      queueTarget: {
        meta,
        episode: {
          season,
          episode,
          name: selected?.name || video?.name || undefined,
          runtime: selected?.runtime ?? undefined,
          overview: selected?.overview || undefined,
          still: video?.thumbnail || undefined,
          imdbId: video?.id || undefined,
        },
      },
      origin: e.currentTarget instanceof HTMLElement ? e.currentTarget : null,
    });
  };
  const userPickedRef = useRef(false);
  const scrolledRef = useRef(false);
  const [active, setActive] = useState<number>(
    () =>
      getViewedSeason(meta.id, seasons) ??
      resumeDefaultSeason(meta.id, seasons, stremioWatched, resumeSeason),
  );
  useEffect(() => {
    setShownSeason(meta.id, active);
  }, [meta.id, active]);
  const [episodes, setEpisodes] = useState<Episode[]>([]);
  const [loading, setLoading] = useState(true);
  const rootRef = useRef<HTMLDivElement>(null);
  const handledHeatmapJump = useRef(heatmapJump?.nonce ?? 0);
  const pendingHeatmapScroll = useRef<{ season: number; episode: number } | null>(null);
  const [heatmapJumpVersion, setHeatmapJumpVersion] = useState(0);
  const { traktWatched, simklWatched, pmdbWatched } = useWatchedSets({
    traktConnected,
    simklConnected,
    pmdbConnected,
    imdbId,
    metaId: meta.id,
  });
  const combinedWatched = useMemo(() => {
    const s = new Set<string>(stremioWatched ?? []);
    for (const k of simklWatched) s.add(k);
    for (const k of pmdbWatched) {
      if (!k.includes(":")) {
        s.add(k);
      }
    }
    // Trakt answers with the whole account's history, not this show's.
    const mine = new Set<string>();
    if (imdbId) mine.add(`imdb:${imdbId}`);
    const tmdb = /^tmdb:(\d+)/.exec(meta.id)?.[1];
    if (tmdb) mine.add(`tmdb:${tmdb}`);
    for (const k of traktWatched) {
      const e = k.lastIndexOf(":");
      const se = e > 0 ? k.lastIndexOf(":", e - 1) : -1;
      if (se < 0) continue;
      if (!mine.has(k.slice(0, se))) continue;
      s.add(k.slice(se + 1));
    }
    for (const k of pmdbWatched) {
      if (k.includes(":")) {
        const e = k.lastIndexOf(":");
        const se = e > 0 ? k.lastIndexOf(":", e - 1) : -1;
        if (se >= 0 && mine.has(k.slice(0, se))) {
          s.add(k.slice(se + 1));
        }
      }
    }
    const manual = manualEpisodeKeys(meta.id, [imdbId]);
    for (const k of manual.watched) s.add(k);
    for (const k of manual.unwatched) s.delete(k);
    return s;
  }, [
    stremioWatched,
    simklWatched,
    traktWatched,
    pmdbWatched,
    meta.id,
    imdbId,
    mwVersion,
    resumeSeason,
    resumeEpisode,
    seasons,
  ]);
  const cache = useRef<Map<string, Episode[]>>(new Map());
  const [cacheVersion, setCacheVersion] = useState(0);

  useEffect(() => {
    const pending = pendingHeatmapScroll.current;
    if (!pending || loading || active !== pending.season) return;
    const attempt = () => scrollToHeatmapEpisode(rootRef.current, pending.season, pending.episode);
    if (attempt()) {
      pendingHeatmapScroll.current = null;
      return;
    }
    // The row may not be painted yet: retry once on the next frame and keep the request alive.
    const frame = requestAnimationFrame(() => {
      if (attempt()) pendingHeatmapScroll.current = null;
    });
    return () => cancelAnimationFrame(frame);
  }, [active, episodes, heatmapJumpVersion, loading]);

  const traktKey = imdbId ?? meta.id;

  useEffect(() => {
    userPickedRef.current = false;
    scrolledRef.current = false;
  }, [meta.id]);

  useEffect(() => {
    if (userPickedRef.current) return;
    const def =
      getViewedSeason(meta.id, seasons) ??
      resumeDefaultSeason(meta.id, seasons, combinedWatched, resumeSeason);
    if (import.meta.env.DEV) {
      const counts = seasons
        .filter((s) => s.seasonNumber >= 1)
        .map((s) => {
          let n = 0;
          for (const k of combinedWatched) if (k.startsWith(`${s.seasonNumber}:`)) n += 1;
          return `S${s.seasonNumber} ${n}/${s.episodeCount}`;
        });
      console.debug(
        `[season-default] ${meta.id} pick=${def} hint=${resumeSeason} [${counts.join(", ")}]`,
      );
    }
    setActive(def);
  }, [meta.id, seasons, combinedWatched, resumeSeason]);

  const {
    episodes: enrichedBase,
    imdbRatings,
    preferredVideos,
  } = useEpisodeEnrich({
    episodes,
    active,
    imdbId,
    tvdbKey: settings.tvdbKey,
    omdbKey: settings.omdbKey,
    metaId: meta.id,
    preferCustomMeta: settings.addonOnlyMetadata,
  });
  const tvdbStills = useSeriesTvdbStills(
    imdbId,
    enrichedBase.length,
    settings.tvdbSeasonType,
    false,
    !!settings.tvdbKey,
  );
  const offsets = useMemo(
    () => seasonOffsets(seasons.map((s) => [s.seasonNumber, s.episodeCount] as const)),
    [seasons],
  );
  const enrichedEpisodes = useMemo(() => {
    const hasStills = Object.keys(tvdbStills).length > 0;
    return enrichedBase.map((ep) => {
      const absoluteNumber =
        ep.absoluteNumber ?? absoluteNumberFor(offsets, ep.seasonNumber, ep.episodeNumber);
      const withAbs = absoluteNumber != null ? { ...ep, absoluteNumber } : ep;
      if (!hasStills || ep.stillPath || ep.stillUrl) return withAbs;
      const img =
        tvdbStills[`s${ep.seasonNumber}e${ep.episodeNumber}`] ??
        tvdbStills[`abs${ep.episodeNumber}`];
      return img ? { ...withAbs, stillUrl: img } : withAbs;
    });
  }, [enrichedBase, tvdbStills, offsets]);

  const searchedSeasonCache = useRef<Map<number, Episode[]>>(new Map());
  const [searchedEpisodes, setSearchedEpisodes] = useState<Episode[]>([]);
  const [searchLoading, setSearchLoading] = useState(false);
  useEffect(() => {
    searchedSeasonCache.current.clear();
    setSearchedEpisodes([]);
    setSearchLoading(false);
  }, [meta.id, tvId]);
  useEffect(() => {
    const wantsCatalog = (searchOpen && searching) || (aiMode && !cinemetaVideos?.length);
    if (!wantsCatalog || !settings.tmdbKey) {
      // Closing the search mid-fetch must not leave the AI form waiting on a
      // catalog that nobody is loading any more.
      setSearchLoading(false);
      return;
    }
    const pending = seasons
      .map((season) => season.seasonNumber)
      .filter((season) => season >= 1 && !searchedSeasonCache.current.has(season));
    if (pending.length === 0) {
      setSearchLoading(false);
      return;
    }
    let cancelled = false;
    let next = 0;
    setSearchLoading(true);
    const worker = async () => {
      while (!cancelled && next < pending.length) {
        const season = pending[next++];
        const found = await tmdbSeasonEpisodes(settings.tmdbKey, tvId, season).catch(() => []);
        if (cancelled) return;
        searchedSeasonCache.current.set(season, found);
        setSearchedEpisodes([...searchedSeasonCache.current.values()].flat());
      }
    };
    void Promise.all(Array.from({ length: Math.min(4, pending.length) }, worker)).then(() => {
      if (!cancelled) setSearchLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [
    searchOpen,
    searching,
    aiMode,
    cinemetaVideos?.length,
    meta.id,
    tvId,
    seasons,
    settings.tmdbKey,
  ]);
  const searchVideos = useMemo(() => {
    // The catalog has to index the titles the grid shows for those seasons, and
    // that name is the preferred-language choice, not the raw TMDB string.
    const localized = searchedEpisodes.map((ep) => {
      const pref = preferredVideos.get(`${ep.seasonNumber}:${ep.episodeNumber}`);
      const name =
        pickPreferredEpisodeTitle(
          [
            { text: preferredVideoName(pref), score: PREFERRED_TEXT_SCORE },
            { text: ep.name, language: ep.nameLanguage },
          ],
          [],
          metadataLanguage,
        ) ?? ep.name;
      const overview =
        pickPreferredEpisodeOverview(
          [
            { text: preferredVideoOverview(pref), score: PREFERRED_TEXT_SCORE },
            { text: ep.overview, language: ep.overviewLanguage },
          ],
          [],
          metadataLanguage,
        ) ?? ep.overview;
      return name === ep.name && overview === ep.overview ? ep : { ...ep, name, overview };
    });
    return episodeSearchVideos(cinemetaVideos, localized, enrichedEpisodes);
  }, [cinemetaVideos, searchedEpisodes, enrichedEpisodes, preferredVideos, metadataLanguage]);

  const hiddenSet = useHiddenEpisodes(meta.id);
  const hideActive = settings.episodeHiding && !showHidden;
  const visibleEpisodes = useMemo(
    () =>
      hideActive && hiddenSet.size > 0
        ? enrichedEpisodes.filter((ep) => !hiddenSet.has(`${ep.seasonNumber}:${ep.episodeNumber}`))
        : enrichedEpisodes,
    [enrichedEpisodes, hideActive, hiddenSet],
  );

  const [mode, setMode] = useState<"seasons" | "arcs">("seasons");
  const arc = useArcGroups({ tvId, tmdbKey: settings.tmdbKey, enabled: settings.episodeArcGroups });
  const arcActive = settings.episodeArcGroups && arc.hasArcs && mode === "arcs";
  const orderProvider = orderProviderOverride ?? effectiveOrderProvider(settings);
  const ordering = useEpisodeOrder(
    imdbId,
    meta.id,
    orderProvider,
    settings.tvdbSeasonType,
    settings.tvdbKey,
  );
  const orderTypes = useTvdbSeasonTypes(
    imdbId,
    meta.id,
    settings.tvdbKey,
    tvdbPanelEnabled(settings) && !!settings.tvdbKey,
  );
  const orderTypesEff =
    settings.tmdbKey && orderTypes.length > 0
      ? [...orderTypes, { value: "tmdb", label: "TMDB" }]
      : orderTypes;
  const [orderSeason, setOrderSeason] = useState<number>(-1);
  useEffect(() => {
    setOrderSeason(-1);
  }, [meta.id]);
  const orderActive = !arcActive && ordering != null;
  useEffect(() => {
    if (orderActive || seasons.some((s) => s.seasonNumber === active)) return;
    userPickedRef.current = false;
    setActive(
      getViewedSeason(meta.id, seasons) ??
        resumeDefaultSeason(meta.id, seasons, combinedWatched, resumeSeason),
    );
  }, [orderActive, active, meta.id, seasons, combinedWatched, resumeSeason]);
  const panelActive = tvdbPanelEnabled(settings) && (orderActive || orderTypes.length > 0);
  const altActive = arcActive || orderActive;
  const orderSeasonEff =
    ordering && !ordering.seasons.some((s) => s.seasonNumber === orderSeason)
      ? (getViewedSeason(meta.id, ordering.seasons) ??
        resumeDefaultSeason(meta.id, ordering.seasons, combinedWatched, resumeSeason))
      : orderSeason;
  const source = arcActive ? "arcs" : orderActive ? "order" : "default";
  const arcAvailable = settings.episodeArcGroups && arc.hasArcs;
  const picker = useSeasonArcPicker({
    source,
    arc,
    ordering,
    orderSeasonEff,
    seasons,
    active,
    lastEpisodeAir,
    metaId: meta.id,
    setActive,
    setOrderSeason,
    userPickedRef,
    tmdbSeasonNameFallback:
      settings.tvdbSeasonType === "aired" || settings.tvdbSeasonType === "official",
    seasonPosters,
  });
  useEffect(() => {
    let cancelled = false;
    const load = (season: number): Promise<Episode[]> =>
      tmdbSeasonEpisodes(settings.tmdbKey, tvId, season).then((eps) => {
        if (cancelled || eps.length === 0) return [];
        const m = cache.current;
        m.delete(seasonCacheKey(season));
        m.set(seasonCacheKey(season), eps);
        setCacheVersion((value) => value + 1);
        while (m.size > 2) {
          const oldest = m.keys().next().value;
          if (oldest === undefined) break;
          m.delete(oldest);
        }
        return eps;
      });
    const cached = cache.current.get(seasonCacheKey(active));
    if (cached) {
      setEpisodes(cached);
      setLoading(false);
    } else {
      setLoading(true);
      void load(active).then((eps) => {
        if (cancelled) return;
        setEpisodes(eps);
        setLoading(false);
      });
    }
    if (
      orderActive &&
      orderSeasonEff !== active &&
      !cache.current.has(seasonCacheKey(orderSeasonEff))
    ) {
      void load(orderSeasonEff);
    }
    return () => {
      cancelled = true;
    };
  }, [tvId, active, settings.tmdbKey, orderActive, orderSeasonEff, metadataLanguage]);
  const orderedEpsRaw: OrderedEpisode[] = arcActive
    ? arc.episodes
    : ordering
      ? (ordering.bySeason.get(orderSeasonEff) ?? [])
      : [];
  const ratingScope = JSON.stringify([meta.id, settings.tvdbSeasonType, orderSeasonEff]);
  const [visibleRatingSeasons, setVisibleRatingSeasons] = useState<{
    scope: string;
    seasons: number[];
  }>({ scope: "", seasons: [] });
  const onRatingSeasonVisible = useCallback(
    (season: number) => {
      setVisibleRatingSeasons((previous) => {
        const current = previous.scope === ratingScope ? previous.seasons : [];
        return current.includes(season)
          ? previous
          : { scope: ratingScope, seasons: [...current, season] };
      });
    },
    [ratingScope],
  );
  const canonicalRatingSeasons = orderActive
    ? orderedEpsRaw.map((episode) => episode.seasonNumber)
    : [active];
  const selectedRatingSeasons = selectOmdbSeasonsForOrder(
    canonicalRatingSeasons,
    visibleRatingSeasons.scope === ratingScope ? visibleRatingSeasons.seasons : [],
    resumeSeason,
  );
  const orderedImdbRatings = useEpisodeImdbRatings(
    imdbId,
    selectedRatingSeasons.seasons,
    settings.omdbKey,
  );
  const orderedEps = useMemo(() => {
    // pickLocalizedText keys script tests by ISO-1 ("ko"), not TVDB codes ("kor").
    const lang = metadataLanguage;
    const airedLike =
      orderActive &&
      (settings.tvdbSeasonType === "aired" || settings.tvdbSeasonType === "official");
    const tmdbByKey = new Map<string, Episode>();
    if (airedLike) {
      for (const e of cache.current.get(seasonCacheKey(orderSeasonEff)) ?? []) {
        tmdbByKey.set(`${e.seasonNumber}:${e.episodeNumber}`, e);
      }
    }
    return orderedEpsRaw.map((ep) => {
      const tmdbEp = airedLike
        ? tmdbByKey.get(`${ep.seasonNumber}:${ep.episodeNumber}`)
        : undefined;
      const pref = preferredVideos.get(`${ep.seasonNumber}:${ep.episodeNumber}`);
      const name =
        pickPreferredEpisodeTitle(
          [
            { text: preferredVideoName(pref), score: PREFERRED_TEXT_SCORE },
            { text: ep.name, language: ep.nameLanguage },
            { text: ep.nameEn, language: ep.nameEnLanguage },
          ],
          [{ text: tmdbEp?.name, language: tmdbEp?.nameLanguage }],
          lang,
        ) ?? ep.name;
      const overview =
        pickPreferredEpisodeOverview(
          [
            { text: preferredVideoOverview(pref), score: PREFERRED_TEXT_SCORE },
            { text: ep.overview, language: ep.overviewLanguage },
            { text: ep.overviewEn, language: ep.overviewEnLanguage },
          ],
          [{ text: tmdbEp?.overview, language: tmdbEp?.overviewLanguage }],
          lang,
        ) ?? ep.overview;
      let next = {
        ...ep,
        stillPath: tmdbEp?.stillPath ?? ep.stillPath,
        stillUrl: ep.stillUrl ?? tmdbEp?.stillUrl,
        name,
        overview,
        nameLanguage:
          name === ep.name
            ? ep.nameLanguage
            : name === tmdbEp?.name
              ? tmdbEp.nameLanguage
              : name === ep.nameEn
                ? ep.nameEnLanguage
                : "und",
        overviewLanguage:
          overview === ep.overview
            ? ep.overviewLanguage
            : overview === tmdbEp?.overview
              ? tmdbEp.overviewLanguage
              : overview === ep.overviewEn
                ? ep.overviewEnLanguage
                : "und",
      };
      const abs = arcActive ? undefined : ordering?.absByEpId.get(ep.id);
      if (ep.absoluteNumber == null && abs != null) next = { ...next, absoluteNumber: abs };
      if (ep.imdbRating == null) {
        const r =
          orderedImdbRatings.get(`${ep.seasonNumber}:${ep.episodeNumber}`) ??
          imdbRatings.get(`${ep.seasonNumber}:${ep.episodeNumber}`);
        if (r != null && r > 0) next = { ...next, imdbRating: r };
      }
      return next;
    });
  }, [
    orderedEpsRaw,
    cacheVersion,
    imdbRatings,
    orderedImdbRatings,
    orderActive,
    orderSeasonEff,
    settings.tvdbSeasonType,
    preferredVideos,
    metadataLanguage,
    tvId,
    arcActive,
    ordering,
  ]);
  const visibleOrderedEps = useMemo(
    () =>
      hideActive && hiddenSet.size > 0
        ? orderedEps.filter((ep) => !hiddenSet.has(`${ep.seasonNumber}:${ep.episodeNumber}`))
        : orderedEps,
    [orderedEps, hideActive, hiddenSet],
  );

  useEffect(() => {
    // The heatmap reads this shared in-memory data only when its coordinates
    // match the rendered list. Alternate orders therefore never borrow a
    // duration for a different episode.
    rememberRenderedEpisodeRuntimes(meta.id, altActive ? visibleOrderedEps : visibleEpisodes);
  }, [altActive, meta.id, visibleEpisodes, visibleOrderedEps]);
  const showOrderedSeason = useMemo(
    () => new Set(visibleOrderedEps.map((e) => e.orderSeason ?? e.seasonNumber)).size > 1,
    [visibleOrderedEps],
  );
  const orderedLoading = arcActive && arc.loading;

  const activeSeason = seasons.find((s) => s.seasonNumber === active);

  useEffect(() => {
    if (settings.episodeAutoScroll || scrolledRef.current) return;
    if (resumeEpisode == null || resumeSeason == null || active !== resumeSeason) return;
    if (loading || enrichedEpisodes.length === 0) return;
    scrolledRef.current = true;
    scrollToDataEp(scrollRef.current, resumeEpisode, { center: true });
  }, [
    settings.episodeAutoScroll,
    resumeEpisode,
    resumeSeason,
    active,
    loading,
    enrichedEpisodes.length,
    scrollRef,
  ]);

  const { progressByEp, nextUpEp, spoilerFor, allWatched } = useEpisodeProgressMap({
    episodes: enrichedEpisodes,
    metaId: meta.id,
    traktKey,
    traktWatched,
    stremioWatched: combinedWatched,
    simklWatched,
    pmdbWatched,
    mwVersion,
    pageActive,
    settings,
  });
  const autoScrollTarget = useMemo<AutoScrollTarget>(() => {
    // Manual watched marks live outside React; their version must recompute the target.
    void mwVersion;
    const list = altActive ? visibleOrderedEps : visibleEpisodes;
    const idx = list.findIndex((ep) =>
      altActive
        ? !getEpisodeProgress(
            meta.id,
            ep.seasonNumber,
            ep.episodeNumber,
            ep.runtime,
            traktKey,
            traktWatched,
            stremioWatched,
            undefined,
            simklWatched,
            undefined,
            undefined,
            undefined,
            pmdbWatched,
          ).watched
        : ep.episodeNumber === nextUpEp,
    );
    if (idx < 0) return null;
    return {
      episode: list[idx].episodeNumber,
      season: altActive ? list[idx].seasonNumber : undefined,
      first: idx === 0,
    };
  }, [
    altActive,
    visibleOrderedEps,
    visibleEpisodes,
    nextUpEp,
    meta.id,
    traktKey,
    traktWatched,
    stremioWatched,
    simklWatched,
    pmdbWatched,
    mwVersion,
  ]);
  const markPicked = useEpisodeAutoScroll({
    scrollRef,
    scopeKey: meta.id,
    seasonKey: altActive ? `${source}:${picker.activeKey}` : String(active),
    target: autoScrollTarget,
    ready: altActive
      ? !orderedLoading && visibleOrderedEps.length > 0
      : !loading && visibleEpisodes.length > 0,
  });
  const selectSeason = useCallback(
    (key: string) => {
      markPicked();
      picker.onSelect(key);
    },
    [markPicked, picker],
  );
  // Latest values for the heatmap jump effect, read through a ref so a re-render between the
  // click and the scroll cannot cancel the jump (the nonce guard would never retry it).
  const jumpTimers = useRef<{ raf?: number; timer?: number }>({});
  const latestJumpDeps = useRef({ active, seasons, picker, selectSeason, markPicked });
  useEffect(() => {
    latestJumpDeps.current = { active, seasons, picker, selectSeason, markPicked };
  });
  useEffect(
    () => () => {
      if (jumpTimers.current.raf !== undefined) cancelAnimationFrame(jumpTimers.current.raf);
      if (jumpTimers.current.timer !== undefined) window.clearTimeout(jumpTimers.current.timer);
    },
    [],
  );
  useEffect(() => {
    if (!heatmapJump || heatmapJump.nonce === handledHeatmapJump.current) return;
    handledHeatmapJump.current = heatmapJump.nonce;
    const { active, seasons, picker, selectSeason, markPicked } = latestJumpDeps.current;
    const { episode } = heatmapJump;
    // A single-season show may number its only season differently from the heatmap.
    const season =
      seasons.length === 1 && !seasons.some((item) => item.seasonNumber === heatmapJump.season)
        ? seasons[0].seasonNumber
        : heatmapJump.season;
    // Drop any earlier jump that has not finished.
    if (jumpTimers.current.raf !== undefined) cancelAnimationFrame(jumpTimers.current.raf);
    if (jumpTimers.current.timer !== undefined) window.clearTimeout(jumpTimers.current.timer);
    // The season is already open: scroll directly and leave the picker untouched, so nothing
    // re-selects it and cancels the smooth scroll.
    if (active === season) {
      pendingHeatmapScroll.current = null;
      const go = () => scrollToHeatmapEpisode(rootRef.current, season, episode);
      jumpTimers.current.raf = requestAnimationFrame(() => {
        jumpTimers.current.raf = requestAnimationFrame(() => {
          go();
          // A second attempt wins over any competing scroll that starts late.
          jumpTimers.current.timer = window.setTimeout(go, 350);
        });
      });
      return;
    }
    const request = { season, episode };
    pendingHeatmapScroll.current = request;
    setHeatmapJumpVersion((version) => version + 1);
    // A target that never shows up must not scroll the page later, after the user moved on.
    window.setTimeout(() => {
      if (pendingHeatmapScroll.current === request) pendingHeatmapScroll.current = null;
    }, HEATMAP_JUMP_EXPIRY_MS);
    const target = picker.items.find(
      (item) => item.seasonNumber === season || item.key === String(season),
    );
    if (target) {
      selectSeason(target.key);
    } else {
      // This is still an explicit heatmap navigation. Pin it like a picker
      // choice so the automatic resume/default-season effect cannot undo it.
      markPicked();
      setActive(season);
    }
    // Everything else is read from latestJumpDeps on purpose; see above.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [heatmapJump]);
  const markSeason = useMarkSeason({
    meta,
    imdbId,
    active,
    loading,
    enrichedEpisodes,
    simklConnected,
  });
  const downloadEpisodes = useMemo(
    () =>
      enrichedEpisodes.map((ep) => ({
        season: ep.seasonNumber,
        episode: ep.episodeNumber,
        name: ep.name || undefined,
        runtime: ep.runtime ?? undefined,
      })),
    [enrichedEpisodes],
  );

  const explorerType = orderActive ? settings.tvdbSeasonType : "aired";
  const showExplorer =
    settings.tvdbSeasonExplorer !== false &&
    !arcActive &&
    picker.items.length > 0 &&
    !["absolute", "tvdbabsolute"].includes(explorerType);

  const explorer = useSeasonExplorerView({
    metaId: meta.id,
    imdbId,
    tvdbKey: settings.tvdbKey,
    tmdbKey: settings.tmdbKey,
    tmdbTvId: tvId,
    seasonPosters,
    titlePoster: meta.poster,
    seasonType: explorerType === "aired" ? "official" : explorerType,
    lang: effectiveTmdbLanguage(),
    items: picker.items,
    preferFallbackSynopsis: !synopsisOrder?.[0] || synopsisOrder[0].startsWith("addon:"),
    synopsisOrder,
    addonSeasonOverviews: seasonOverviewsBySource,
    fallbackSourceName: meta.addonOrigin?.name ?? "Addon",
    activeKey: picker.activeKey,
    enabled: showExplorer,
    allowProxy: false,
  });

  return (
    <div ref={rootRef} data-episodes className="flex scroll-mt-24 flex-col gap-6">
      {showExplorer && (
        <SeasonExplorer
          key={`${meta.id}:${source}:${settings.tvdbSeasonType}`}
          data={explorer}
          background={meta.background}
          activeKey={picker.activeKey}
          onSelect={selectSeason}
          onSeasonPosters={onSeasonPosters}
        />
      )}
      <div
        data-scroll-anchor="detail-episodes"
        data-episodes-toolbar
        className="flex items-start justify-between gap-4"
      >
        <h3 className="shrink-0 pt-1 text-[22px] font-medium tracking-tight text-ink">
          {t("Episodes")}
        </h3>
        <div className="flex min-w-0 flex-wrap items-center justify-end gap-2 xl:gap-2.5">
          <EpisodeDownloadsMenu meta={meta} episodes={downloadEpisodes} />
          <RandomEpisodeButton meta={meta} seasons={seasons} />
          <EpisodeLayoutToggle
            value={settings.episodeLayout}
            onChange={(v) => update({ episodeLayout: v })}
          />
          {settings.episodeHiding && hiddenSet.size > 0 && (
            <button
              type="button"
              onClick={() => setShowHidden((v) => !v)}
              aria-pressed={showHidden}
              title={showHidden ? t("Hide hidden episodes") : t("Show hidden episodes")}
              className={`flex h-9 items-center gap-1.5 rounded-full px-3 text-[12.5px] font-semibold tabular-nums transition-colors ${
                showHidden
                  ? "bg-ink text-canvas"
                  : "bg-white/[0.06] text-ink-muted hover:bg-white/[0.10] hover:text-ink"
              }`}
            >
              {showHidden ? (
                <Eye size={14} strokeWidth={2.2} />
              ) : (
                <EyeOff size={14} strokeWidth={2.2} />
              )}
              {hiddenSet.size}
            </button>
          )}
          {!altActive && (
            <EpisodeGridControls
              sort={settings.episodeSort}
              onSort={(s) => update({ episodeSort: s })}
              allWatched={allWatched}
              onMarkSeason={markSeason}
            />
          )}
          <EpisodeSearchToggle
            searchActive={searchOpen || searching}
            aiMode={aiMode}
            aiEnabled={!!(settings.aiSearchKey.trim() || settings.aiGroqKey.trim())}
            aiProvider={aiProvider}
            onSearch={() => {
              setSearchOpen((v) => !v);
              setAiMode(false);
            }}
            onAskAi={() => {
              setAiMode(true);
              setSearchOpen(false);
            }}
          />
          {panelActive ? (
            <SeasonStepper
              keys={pickerStepKeys(picker.items)}
              activeKey={picker.activeKey}
              onSelect={selectSeason}
            >
              <TvdbOrderPanel
                items={explorer.items}
                activeKey={picker.activeKey}
                onSelect={selectSeason}
                orderTypes={orderTypesEff}
                activeType={settings.tvdbSeasonType}
                onSelectType={(v) =>
                  update({ tvdbSeasonType: v as typeof settings.tvdbSeasonType })
                }
              />
            </SeasonStepper>
          ) : (
            (picker.items.length > 1 || arcAvailable) && (
              <SeasonStepper
                keys={pickerStepKeys(picker.items)}
                activeKey={picker.activeKey}
                onSelect={selectSeason}
              >
                <SeasonArcPicker
                  items={explorer.items}
                  activeKey={picker.activeKey}
                  onSelect={selectSeason}
                  mode={arcAvailable ? mode : undefined}
                  onModeChange={arcAvailable ? setMode : undefined}
                />
              </SeasonStepper>
            )
          )}
        </div>
      </div>

      {!aiMode && searchOpen && <EpisodeSearchBar value={epSearch} onChange={setEpSearch} />}

      {aiMode ? (
        <EpisodeAiMode
          meta={meta}
          videos={searchVideos}
          playbackVideos={cinemetaVideos}
          catalogLoading={searchLoading || (loading && !cinemetaVideos?.length)}
          imdbId={imdbId}
          onExit={() => setAiMode(false)}
        />
      ) : searching ? (
        <CrossSeasonResults
          meta={meta}
          videos={searchVideos}
          playbackVideos={cinemetaVideos}
          query={epSearch}
          imdbId={imdbId}
          loading={searchLoading || loading}
        />
      ) : (
        <>
          {altActive && (
            <OrderedEpisodes
              key={`${ratingScope}:${source}`}
              meta={meta}
              episodes={visibleOrderedEps}
              loading={orderedLoading}
              traktKey={traktKey}
              traktWatched={traktWatched}
              stremioWatched={stremioWatched}
              simklWatched={simklWatched}
              pmdbWatched={pmdbWatched}
              cinemetaVideos={cinemetaVideos}
              seriesImdbId={imdbId}
              onContextMenu={openWatchedMenu}
              onSeasonVisible={
                orderActive && selectedRatingSeasons.lazy ? onRatingSeasonVisible : undefined
              }
              showSeason={showOrderedSeason}
              pageActive={pageActive}
            />
          )}

          {!altActive &&
            activeSeason &&
            (activeSeason.airDate || activeSeason.episodeCount > 0) && (
              <p className="text-[13px] text-ink-subtle">
                {activeSeason.episodeCount === 1
                  ? t("{n} episode", { n: activeSeason.episodeCount })
                  : t("{n} episodes", { n: activeSeason.episodeCount })}
                {activeSeason.airDate && ` · ${activeSeason.airDate.slice(0, 4)}`}
              </p>
            )}

          {!altActive && loading && <EpisodeGridSkeleton />}

          {!altActive && !loading && enrichedEpisodes.length === 0 && (
            <CinemetaFallback
              meta={meta}
              videos={cinemetaVideos}
              season={active}
              imdbRatings={imdbRatings}
              offsets={offsets}
              watchedFor={(ep) =>
                getEpisodeProgress(
                  meta.id,
                  active,
                  ep.episode ?? ep.number ?? 1,
                  ep.runtime ?? null,
                  traktKey,
                  traktWatched,
                  combinedWatched,
                  undefined,
                  simklWatched,
                  undefined,
                  undefined,
                  undefined,
                  pmdbWatched,
                  undefined,
                  undefined,
                ).watched
              }
            />
          )}

          {!altActive && !loading && enrichedEpisodes.length > 0 && (
            <div key={settings.episodeLayout} className="animate-fade-in">
              {settings.episodeLayout !== "list" ? (
                <EpisodeStrip
                  layout={settings.episodeLayout === "grid" ? "grid" : "strip"}
                  meta={meta}
                  seriesImdbId={imdbId}
                  cinemetaVideos={cinemetaVideos}
                  episodes={visibleEpisodes}
                  progressFor={(ep) =>
                    getEpisodeProgress(
                      meta.id,
                      ep.seasonNumber,
                      ep.episodeNumber,
                      ep.runtime,
                      traktKey,
                      traktWatched,
                      stremioWatched,
                      undefined,
                      simklWatched,
                      undefined,
                      undefined,
                      undefined,
                      pmdbWatched,
                      undefined,
                      undefined,
                    )
                  }
                  thumbnailFor={(ep) =>
                    cinemetaVideos?.find(
                      (v) => v.season === ep.seasonNumber && v.episode === ep.episodeNumber,
                    )?.thumbnail
                  }
                  spoilerFor={(ep) => spoilerFor(ep.episodeNumber)}
                  onContextMenu={openWatchedMenu}
                />
              ) : (
                <div className="flex flex-col gap-1">
                  {visibleEpisodes.map((ep, index) => {
                    const renderRow = () => (
                      <EpisodeRow
                        eagerStill={reserveList && visibleEpisodes.length > 24}
                        key={ep.id}
                        meta={meta}
                        ep={ep}
                        cinemetaThumbnail={
                          cinemetaVideos?.find(
                            (v) => v.season === ep.seasonNumber && v.episode === ep.episodeNumber,
                          )?.thumbnail
                        }
                        cinemetaVideos={cinemetaVideos}
                        seriesImdbId={imdbId}
                        progress={progressByEp.get(ep.episodeNumber)!}
                        spoiler={spoilerFor(ep.episodeNumber)}
                        onContextMenu={openWatchedMenu}
                      />
                    );
                    if (visibleEpisodes.length <= 24 || !reserveList) return renderRow();
                    return (
                      <EpisodeWindow
                        key={ep.id}
                        episode={ep.episodeNumber}
                        heatmapSeason={ep.seasonNumber}
                        label={t("Episode {n}", { n: ep.episodeNumber })}
                        initial={index < 10}
                      >
                        {renderRow}
                      </EpisodeWindow>
                    );
                  })}
                </div>
              )}
            </div>
          )}
          {!altActive &&
            settings.episodeLayout === "list" &&
            settings.showEpisodeJumper !== false && (
              <EpisodeJumper scrollRef={scrollRef} totalEpisodes={visibleEpisodes.length} />
            )}
        </>
      )}
      {watchedMenu && (
        <EpisodeWatchedMenu
          metaId={meta.id}
          meta={{
            type: "series",
            name: meta.name,
            poster: meta.poster,
            background: meta.background,
          }}
          target={watchedMenu}
          imdbId={imdbId}
          allEpisodes={
            cinemetaVideos?.length
              ? cinemetaVideos
                  .map((v) => ({
                    season: v.season ?? 0,
                    episode: v.episode ?? v.number ?? 1,
                    released: v.released ?? null,
                  }))
                  .filter((e) => e.season > 0 && e.episode > 0)
              : enrichedEpisodes.map((ep) => ({
                  season: ep.seasonNumber,
                  episode: ep.episodeNumber,
                  released: ep.airDate ?? null,
                }))
          }
          onClose={() => setWatchedMenu(null)}
        />
      )}
    </div>
  );
}
