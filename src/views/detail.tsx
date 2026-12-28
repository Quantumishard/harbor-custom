import { ScrollRootContext } from "@/components/row";
import { addonBaseUrl } from "@/lib/addon-url";
import { hasNumberedEpisodes } from "./detail/episode-groups";
import {
  startTransition,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { Send } from "lucide-react";
import { Play } from "@/components/icons/play-filled";
import { animePlayEpisode } from "./detail/anime-play-episode";
import {
  animeDetails,
  animeDetailsNeedRefresh,
  animeDetailUnavailable,
  type AnimeDetailExtras,
  type FranchiseEntry,
} from "@/lib/providers/anime-detail";
import { isTextInLanguage } from "@/lib/providers/anime-episode-build";
import { peekAnimeArt, saveAnimeArt } from "@/lib/providers/anime-art-cache";
import { animeArtworkKind } from "@/lib/providers/anime-format";
import { imdbToKitsu, tmdbTvToKitsu } from "@/lib/providers/anime-mapping";
import {
  kitsuAnime,
  kitsuMainTvSeries,
  kitsuSearchAnime,
  parseKitsuId,
} from "@/lib/providers/kitsu";
import { resolveDetailAnimeEntry, recoverDetailAnimeEntry } from "./detail/resolve-anime-entry";
import { isOrphanAnimeCandidate } from "@/lib/anime-detect";
import { getAnimeCanonicalId, recordAnimeCwId } from "@/lib/anime-cw-ids";
import { stripFranchiseSuffix } from "@/lib/providers/jikan";
import { peekCachedLogo, resolveLogo } from "@/lib/logo";
import { pickLocalizedText } from "@/lib/localized-text";
import { useMalRating } from "@/lib/mal-rating";
import type { KitsuEpisode, KitsuStreamer } from "@/lib/providers/kitsu";
import { AnimeAwardsBlock } from "@/components/anime-awards-block";
import { AwardsBlock } from "@/components/awards-block";
import { BackToTop } from "@/components/back-to-top";
import {
  meta as fetchCinemetaMeta,
  narrowMediaType,
  isAddonNativeMeta,
  hasEmbeddedStreams,
  type Meta,
} from "@/lib/cinemeta";
import { addonBasesForOrigin, fetchAddonMeta, gatherCatalogAddons } from "@/lib/addons";
import { useCapstanDetail } from "@/lib/streams/plugins/extension/detail-hook";
import { isCapstanId, titlesAgree } from "@/lib/streams/plugins/extension/detail";
import { resolveMeta } from "@/lib/meta-resource";
import { registerSeasonPosters } from "@/lib/season-poster-registry";
import { useMetadataSourceValues } from "@/hooks/use-metadata-source-values";
import { useEpisodeSource } from "@/hooks/use-episode-source";
import { useMdblistScores } from "@/lib/providers/mdblist";
import { adoptRemoteResume, lastPlayedEpisode, readResumeEntry } from "@/lib/resume";
import { isCwDismissed } from "@/lib/cw-dismiss";
import { advancePastFinished } from "@/lib/detail-resume-advance";
import { localCwEntry, localCwVersion, subscribeLocalCw } from "@/lib/local-cw";
import { omdbPrefetch, omdbScores, type OmdbScores } from "@/lib/providers/omdb";
import { harborImdbTitle } from "@/lib/providers/harbor-imdb";
import { awardSummary, pickHeroAwards, useAwards } from "@/lib/providers/wikidata";
import { mergeBundledAwards } from "@/lib/awards-history";
import {
  tmdbDetails,
  tmdbImdbId,
  tmdbSeasonEpisodes,
  tmdbWatchProviders,
  type TmdbDetail,
  type WatchProvider,
} from "@/lib/providers/tmdb";
import { cinemetaDetails } from "@/lib/providers/cinemeta-details";
import { useAuth } from "@/lib/auth";
import { useSettings } from "@/lib/settings";
import { useContentDrag } from "@/lib/window-drag";
import { useContextTarget } from "@/lib/context-menu";
import { CLOUD_OK, episodeFromVideoId, libraryGetOne, type LibraryItem } from "@/lib/stremio";
import { decodeWatchedEpisodes, stremioMovieWatched } from "@/lib/stremio-watched";
import { mergeAnimeDetailExtras } from "@/lib/providers/anime-detail-extras";
import { useHideAnimeMetas } from "@/lib/anime-hide";
import {
  isMovieWatchedLocal,
  movieWatchedVersion,
  subscribeMovieWatched,
} from "@/lib/movie-watched";
import {
  manualEpisodeKeys,
  manualWatchedState,
  manualWatchedVersion,
  reconcileNuvioWatchedEpisodes,
  subscribeManualWatched,
} from "@/lib/manual-watched";
import { useTogether } from "@/lib/together/provider";
import { useTrakt } from "@/lib/trakt/provider";
import { noteLocalImdbId, useInWatchlist } from "@/lib/watchlist";
import {
  pullWatchProgressFromNuvio,
  pullWatchedItemsFromNuvio,
  readCachedWatchedItems,
  applyPendingWatchedItems,
  reconcileNuvioWatched,
  resolveNuvioProfileIndex,
  isNuvioProviderActive,
} from "@/lib/nuvio/nuvio-sync";
import { isNuvioSignedIn } from "@/lib/nuvio/nuvio-client";
import { PopIcon } from "@/components/pop-icon";
import { useInLocalLibrary } from "@/lib/local-library";
import { LocalLibraryBrand } from "@/components/local-library-brand";
import { MediaServerBrand, mediaServerProviderName } from "@/components/media-server-brand";
import { useTitleMediaServers } from "@/hooks/use-title-media-servers";
import { localPlayerSrc } from "@/lib/local-library/player-src";
import { resolveLocalPlayVersions } from "@/lib/local-library/playback";
import {
  getLocalVersions,
  openLocalVersions,
  subscribeLocalVersions,
} from "@/lib/player/local-versions-modal";
import { mediaServerConnections } from "@/lib/media-server/connections";
import { mediaServerItems } from "@/lib/media-server/index-store";
import { matchingServerItems, serverPlayableCopies } from "@/lib/media-server/selectors";
import { createMediaServerPlayerSrc, decidePlaybackSource } from "@/lib/media-server/playback";
import {
  optimisticMovieWatchedState,
  setMovieWatchedWithConfirmation,
} from "@/lib/movie-watched-action";
import { useIsFavorite, useMediaFavorites } from "@/lib/media-favorites";
import { openUrl } from "@/lib/window";
import { profileFromDetail, trackEvent } from "@/lib/discover";
import { MOVIE_GENRES, TV_GENRES } from "@/lib/feed/tags";
import { useScrollMemory, useView, type PlayEpisode } from "@/lib/view";
import { prefetchSegments } from "@/lib/skip-intro";
import { specificEpisodeTitle } from "@/lib/episode-search";
import { useT } from "@/lib/i18n";
import { requestShareToDm } from "@/lib/social/share-dm";
import { emitListToast } from "@/components/lists/list-toast";
import { DropShowConfirmModal } from "@/components/drop-show-confirm-modal";
import { useCanDropShow } from "@/lib/drop-show-eligibility";
import {
  dropContextTitle,
  requireMediaActionSuccess,
  type MediaActionResult,
} from "@/lib/media-context-actions";
import { AddToListMenu } from "@/components/lists/add-to-list-menu";
import { HoverTooltip } from "@/components/hover-tooltip";
import { ReminderButton } from "@/components/reminder-button";
import type { ListItemInput } from "@/lib/custom-lists";
import { AddToAnilistButton } from "./detail/add-to-anilist-button";
import { AddToMalButton } from "@/components/mal/add-to-mal-button";
import { AddToSimklButton } from "./detail/add-to-simkl-button";
import { AddToPmdbButton } from "./detail/add-to-publicmetadb-button";
import { LibraryActionButton } from "./detail/library-action-button";
import { getLocalCache, saveLocalCache } from "@/lib/simkl/activities";
import { simklRequest } from "@/lib/simkl/client";
import { CollectionRow } from "./detail/collection-row";
import { SharedCrewLine } from "./detail/shared-crew-line";
import { orderByReason, useGraphReasons } from "./detail/use-graph-reasons";
import { MediaGallery } from "./detail/media-gallery";
import { isTvBuild, isWindowsDesktop } from "@/lib/platform";
import { activeProfileId } from "@/lib/active-profile-id";
import { FilmDiscovery } from "./detail/film-discovery";
import { useTitleBackdrop } from "@/lib/title-backdrop";
import { anilistAnimeEntry } from "@/lib/anilist/entry";
import { htmlToText } from "@/lib/html-text";
import { useTitleLogo } from "@/lib/title-logo";
import { useStableAsset, toHiResBackdrop } from "@/lib/use-stable-asset";
import { useReducedMotion } from "@/lib/use-reduced-motion";
import { useStateOf } from "@/lib/use-state-of";
import type { DetailSection } from "./detail/content-rails";
import { DetailLayoutEditor } from "./detail/layout-editor";
import { EpisodeDownloadButton } from "./detail/episode-download-button";
import { HeroBackdrop } from "@/components/hero-backdrop";
import { isTitleUpcoming } from "./detail/helpers";
import { AccoladeBadges } from "./detail/accolade-badges";
import { HeroAwardsCorner } from "./detail/hero-awards";
import { CrunchyrollAwardsCorner } from "./detail/crunchyroll-corner";
import { findAnyAwardWins, parseAwardYear } from "@/lib/anime-awards";

function animeAwardLookupName(
  releaseYear: number | undefined,
  ...candidates: (string | null | undefined)[]
): string | null {
  for (const c of candidates) {
    if (!c) continue;
    if (findAnyAwardWins(c, releaseYear).length > 0) return c;
  }
  return null;
}
import { Pill } from "./detail/pill";
import { Credit } from "./detail/credit";
import { TitlePlate } from "./detail/title-plate";
import { PlayModeHint, PlayModeTip } from "./detail/play-mode-hint";
import { usePlayOnTrigger } from "@/components/play-on-trigger";
import { UpcomingCta } from "./detail/upcoming-cta";
import { MovieReleaseCountdowns } from "./detail/movie-release-countdowns";
import { Synopsis, SynopsisSkeleton } from "./detail/synopsis";
import {
  DetailCastRail,
  DetailCharacterRail,
  DetailProviderCastRail,
  DetailRecommendationRail,
} from "./detail/media-rails";
import { UiIcon } from "@/components/ui-icon";
import { HeroActionOverflow, useHeroActionOverflow } from "./detail/hero-action-overflow";
import { useTvdbCastFallback } from "./detail/use-tvdb-cast-fallback";
import { HeroPillRow } from "./detail/hero-pill-row";
import { HeroRatings } from "./detail/hero-ratings";
import { TrailerOverlay } from "./detail/trailer-overlay";
import { DetailHeroTrailer } from "./detail/detail-hero-trailer";
import { useScrollUpTrailer } from "./detail/use-scroll-up-trailer";
import { prefetchTrailerDownload, resolveTrailerQuality } from "@/lib/trailer";
import { discardIdleTrailerVideo } from "@/lib/trailer-video";
import { resolveTrailerCandidates } from "@/lib/trailer-resolver";
import { notifyTrackerStatusChanged } from "@/lib/tracker-status-events";
import { SeriesEpisodes } from "./detail/series-episodes";
import { nextEpisodeAfter } from "@/lib/series-episodes";
import { CinemetaEpisodes } from "./detail/cinemeta-episodes";
import { startsInTheMiddle } from "./detail/left-in-the-middle";
import { AnimeEpisodes } from "./detail/anime-episodes";
import { animeSeasonKey } from "./detail/anime-episodes/anime-season-key";
import { EpisodeHeatmap, type EpisodeHeatmapEpisodeInfo } from "./detail/episode-heatmap";
import {
  animeWatchedImdbKeys,
  type AnimeWatchedRow,
  type ManualWatchedKeys,
} from "./detail/episode-heatmap-utils";
import type { HeatmapJump } from "./detail/episode-heatmap-jump";
import { useHarborEpisodeRatings } from "./detail/use-episode-imdb-ratings";
import type { SeasonArt, SeasonArtSelection } from "./detail/anime-episodes/anime-season-art";
import { EpisodeGridSkeleton } from "./detail/episode-grid-skeleton";
import { MovieEntrySkeleton } from "./detail/movie-entry-skeleton";
import { StreamingLinks } from "./detail/streaming-links";
import { WatchOn } from "./detail/watch-on";
import { InfoBlock } from "./detail/info-block";
import { AnimeTitlesBlock } from "./detail/anime-titles-block";
import { AnimeAiringBanner } from "./detail/anime-airing-banner";
import { AnimeStatsDonut } from "./detail/anime-stats-donut";
import { AnimeRelatedRail } from "./detail/anime-related-rail";
import { MangaAwardCorner } from "./manga/collection-badge";
import { useAnimeAnilistDetails } from "./detail/use-anime-anilist-details";
import { useAnimeCharacters } from "./detail/use-anime-characters";
import { TraktComments } from "./detail/trakt-comments";
import { ParentsGuidePanel } from "./detail/parents-guide-panel";
import { RateButton } from "@/components/ratings/rate-button";
import { TitleReviewsEntry } from "@/components/ratings/title-reviews-entry";
import {
  chainedPrimaryRating,
  detailImdbRating,
  fetchDetailImdbRating,
} from "@/lib/detail-imdb-rating";
import { ratingTarget } from "@/lib/ratings/types";
import { LetterboxdReviews } from "./detail/letterboxd-reviews";
import { AnilistComments } from "./detail/anilist-comments";
import { stremioIdToTraktTarget } from "@/lib/trakt/ids";
import type { IdResolution } from "@/lib/trakt/ids";
import { searchAnime } from "@/lib/search";
import { useMoreLikeThis } from "@/lib/use-more-like-this";

const NO_METAS: Meta[] = [];
const EMPTY_RATINGS_MAP: ReadonlyMap<string, number> = new Map();

function parseYear(v: string | number | undefined | null): number {
  if (v == null) return 0;
  const n = Number(String(v).slice(0, 4));
  return Number.isFinite(n) && n > 1900 ? n : 0;
}

async function kitsuYearVerdict(
  kitsuId: number,
  releaseInfo: string | undefined,
  detailYear: string | undefined,
  identity = false,
): Promise<"ok" | "reject" | "wait"> {
  const showYear = parseYear(releaseInfo) || parseYear(detailYear);
  if (!showYear) return "wait";
  const ka = await kitsuAnime(kitsuId, undefined, identity).catch(() => null);
  const animeYear = parseYear(ka?.year);
  if (!animeYear) return "ok";
  return Math.abs(animeYear - showYear) <= 3 ? "ok" : "reject";
}

if (typeof document !== "undefined") {
  const __id = "harbor-fade-in-up-style";
  if (!document.getElementById(__id)) {
    const __el = document.createElement("style");
    __el.id = __id;
    __el.textContent =
      "@keyframes harborFadeInUp{from{opacity:0;transform:translateY(8px)}to{opacity:1;transform:translateY(0)}}.harbor-fade-in-up{animation:harborFadeInUp .4s ease-out both}";
    document.head.appendChild(__el);
  }
}

function FadeInUp({ children }: { children: ReactNode }) {
  return <div className="relative z-[1] harbor-fade-in-up">{children}</div>;
}

type DetailViewProps = {
  meta: Meta;
  active: boolean;
  liveContext?: boolean;
  episodeHint?: { season: number; episode: number };
};

export function DetailView(props: DetailViewProps) {
  const scrollRef = useRef<HTMLElement>(null);
  return (
    <ScrollRootContext.Provider value={scrollRef}>
      <DetailContent {...props} scrollRef={scrollRef} />
    </ScrollRootContext.Provider>
  );
}

function DetailContent({
  meta,
  active,
  liveContext = false,
  episodeHint,
  scrollRef,
}: DetailViewProps & { scrollRef: React.RefObject<HTMLElement | null> }) {
  const t = useT();
  const { settings } = useSettings();
  const contentDrag = useContentDrag();
  const movieContextRef = useContextTarget<HTMLDivElement>(() => ({ kind: "meta", meta }));
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const [detail, setDetail] = useState<
    (TmdbDetail & Pick<AnimeDetailExtras, "seasonOverviews">) | null
  >(null);
  const [seasonSynopsisSource, setSeasonSynopsisSource] = useState<string | undefined>();
  const [animeEpisodes, setAnimeEpisodes] = useState<KitsuEpisode[]>([]);
  const [animeHeatmapRatingState, setAnimeHeatmapRatingState] = useState<{
    scope: string;
    ratings: Map<string, number>;
  }>(() => ({ scope: "", ratings: new Map() }));
  const [animeUnavailable, setAnimeUnavailable] = useState<string | null>(null);
  const [animeRetry, setAnimeRetry] = useState<{ id: string; attempt: number }>({
    id: "",
    attempt: 0,
  });
  const [animeCatalog, setAnimeCatalog] = useState<{
    id: string;
    description?: string;
    background?: string;
  } | null>(null);
  const [franchise, setFranchise] = useState<FranchiseEntry[]>([]);
  const [animeCanonicalId, setAnimeCanonicalId] = useState<string | null>(null);
  const [seasonTrackerSelection, setSeasonTrackerSelection] = useState<{
    id: string | null;
    requiresOwner: boolean;
  }>({ id: null, requiresOwner: false });
  const seasonCanonicalId = seasonTrackerSelection.id;
  const onAnimeHeatmapRatings = useCallback(
    (resolved: ReadonlyMap<string, number>) => {
      setAnimeHeatmapRatingState((previous) => {
        let changed = false;
        const next =
          previous.scope === meta.id ? new Map(previous.ratings) : new Map<string, number>();
        for (const [coordinate, rating] of resolved) {
          if (next.get(coordinate) === rating) continue;
          next.set(coordinate, rating);
          changed = true;
        }
        return changed || previous.scope !== meta.id ? { scope: meta.id, ratings: next } : previous;
      });
    },
    [meta.id],
  );
  const onSeasonCanonicalEntry = useCallback((id: string | null, requiresOwner: boolean) => {
    setSeasonTrackerSelection((prev) =>
      prev.id === id && prev.requiresOwner === requiresOwner ? prev : { id, requiresOwner },
    );
  }, []);
  const [ownLogo, setOwnLogo] = useState<string | undefined>(() =>
    peekCachedLogo(
      settings.tmdbKey,
      { id: meta.id, type: meta.type, name: meta.name },
      { preferOwn: true },
    ),
  );
  const [detectedKitsu, setDetectedKitsu] = useState<number | null>(null);
  const [detectingAnime, setDetectingAnime] = useState(false);
  const failedKitsu = useRef<number | null>(null);
  const retryConsumed = useRef<{ id: string; attempt: number }>({ id: "", attempt: 0 });
  const addonMetaTriedRef = useRef<string | null>(null);
  const [streamers, setStreamers] = useState<KitsuStreamer[]>([]);
  const [backdrops, setBackdrops] = useState<string[]>([]);
  const [backdropIdx, setBackdropIdx] = useState(0);
  const [enrichedBg, setEnrichedBg] = useState<string | undefined>(undefined);
  const [seasonArt, setSeasonArt] = useState<SeasonArt | null>(null);
  const seasonEntryRef = useRef<string | null>(null);
  const handleSeasonArt = useCallback((sel: SeasonArtSelection | null) => {
    if (!sel) {
      seasonEntryRef.current = null;
      setSeasonArt(null);
      return;
    }
    seasonEntryRef.current = sel.entryId;
    const cachedLogo = peekAnimeArt(sel.entryId, "tv")?.logo;
    startTransition(() => {
      setSeasonArt({
        background: sel.background,
        description: sel.description,
        logo: cachedLogo ?? sel.logo,
      });
    });
    if (!cachedLogo && sel.name) {
      const entryId = sel.entryId;
      void resolveLogo(
        settingsRef.current.tmdbKey,
        { id: entryId, type: "series", name: sel.name },
        { preferOwn: true },
      )
        .then((u) => {
          if (u && seasonEntryRef.current === entryId) {
            startTransition(() => setSeasonArt((p) => (p ? { ...p, logo: u } : p)));
          }
        })
        .catch(() => {});
    }
  }, []);
  const localizedAnimeOverview = useMemo(() => {
    if (!detail?.overview) return undefined;
    const iso1 = settings.tmdbLanguage || settings.uiLanguage || "en";
    if (iso1.split("-")[0]?.toLowerCase() === "en") return undefined;
    return isTextInLanguage(detail.overview, iso1) ? detail.overview : undefined;
  }, [settings.tmdbLanguage, settings.uiLanguage, detail?.overview]);
  const pinnedBackdrop = useTitleBackdrop(meta.id);
  const pinnedBackdropHi = toHiResBackdrop(pinnedBackdrop, settings.heroFullQuality);
  const [cinemetaFull, setCinemetaFull] = useState<Meta | null>(
    !settings.addonOnlyMetadata && meta.videos?.length ? meta : null,
  );
  const { authKey } = useAuth();
  const [profileTick, setProfileTick] = useState(0);
  useEffect(() => {
    const onProfile = () => setProfileTick((t) => t + 1);
    window.addEventListener("harbor:active-profile-changed", onProfile);
    window.addEventListener("harbor:nuvio-profile-changed", onProfile);
    return () => {
      window.removeEventListener("harbor:active-profile-changed", onProfile);
      window.removeEventListener("harbor:nuvio-profile-changed", onProfile);
    };
  }, []);
  const [nuvioWatchedTick, setNuvioWatchedTick] = useState(0);
  useEffect(() => {
    const onWatchedUpdated = () => setNuvioWatchedTick((t) => t + 1);
    window.addEventListener("harbor:nuvio-watched-reconciled", onWatchedUpdated);
    window.addEventListener("harbor:series-watched-changed", onWatchedUpdated);
    window.addEventListener("harbor:manual-watched-changed", onWatchedUpdated);
    window.addEventListener("harbor:continue-watching-updated", onWatchedUpdated);
    return () => {
      window.removeEventListener("harbor:nuvio-watched-reconciled", onWatchedUpdated);
      window.removeEventListener("harbor:series-watched-changed", onWatchedUpdated);
      window.removeEventListener("harbor:manual-watched-changed", onWatchedUpdated);
      window.removeEventListener("harbor:continue-watching-updated", onWatchedUpdated);
    };
  }, []);
  const viewer = `${profileTick} ${authKey} ${meta.id}`;
  const [libraryItem, setLibraryItem] = useStateOf<LibraryItem | null>(viewer, null);
  const [stremioWatched, setStremioWatched] = useStateOf<Set<string>>(viewer, new Set());
  const [nuvioEpisodeProgress, setNuvioEpisodeProgress] = useStateOf<{
    season: number;
    episode: number;
    t: number;
  } | null>(viewer, null);
  const sourceText = useMetadataSourceValues({ authKey, meta, detail, settings });
  const episodeSource = useEpisodeSource({ authKey, meta, detail, settings });
  const [loading, setLoading] = useState(true);
  const [manualTrailer, setManualTrailer] = useState<
    { kind: "hero" } | { kind: "gallery"; id: string } | null
  >(null);
  const [pendingPlayRequests, setPendingPlayRequests] = useState(0);
  const localVersions = useSyncExternalStore(subscribeLocalVersions, getLocalVersions);
  const [scores, setScores] = useState<OmdbScores | null>(null);
  const [cinemetaRating, setCinemetaRating] = useState<string | null>(null);
  const [harborImdbRating, setHarborImdbRating] = useState<string | null>(null);
  const [watchProviders, setWatchProviders] = useState<WatchProvider[]>([]);
  const ratingChain = settings.addonOnlyMetadata
    ? (sourceText.chains?.ratings ?? settings.metadataSources?.ratings)
    : undefined;
  const mdblist = useMdblistScores(
    !ratingChain || ratingChain.includes("mdblist") ? settings.mdblistKey : "",
    detail?.imdbId ?? (meta.id.startsWith("tt") ? meta.id : null),
    meta.type === "movie" ? "movie" : "show",
  );

  const {
    setNavStack,
    openPicker,
    openPlayer,
    player,
    openFilter,
    promoteMetaToRoot,
    openMeta,
    openManga,
    metaHasSeasonScroll,
  } = useView();
  const detailSeasonPosters = sourceText.seasonPosters ?? detail?.seasonPosters;
  const seasonPosterIds = useMemo(
    () => [
      meta.id,
      detail?.imdbId ?? undefined,
      detail?.tmdbTvId ? `tmdb:tv:${detail.tmdbTvId}` : undefined,
    ],
    [meta.id, detail?.imdbId, detail?.tmdbTvId],
  );
  const handleSeasonPosters = useCallback(
    (posters: Record<number, string> | undefined) =>
      registerSeasonPosters(seasonPosterIds, posters),
    [seasonPosterIds],
  );
  useEffect(() => {
    registerSeasonPosters(seasonPosterIds, detailSeasonPosters, { fill: true });
  }, [seasonPosterIds, detailSeasonPosters]);
  const playerOpen = !!player;
  useTvdbCastFallback(meta, detail, detectedKitsu, setDetail);
  const { snapshot: roomSnapshot, claimHost } = useTogether();
  const { isConnected: traktConnected } = useTrakt();
  const inWatchlist = useInWatchlist(meta.id, [detail?.imdbId]);
  const inLocalLibrary = useInLocalLibrary(meta.id, [detail?.imdbId]);
  const titleHomeServers = useTitleMediaServers(meta.id, detail?.imdbId);
  const { toggle: toggleFavorite } = useMediaFavorites();
  const isFav = useIsFavorite(meta.id, [detail?.imdbId]);
  const inSession = roomSnapshot.state === "joined" && roomSnapshot.participants.length >= 2;
  useScrollMemory(
    `meta:${meta.id}`,
    scrollRef,
    settings.resumeDetailScroll || metaHasSeasonScroll,
    true,
    {
      followLayout: true,
      sceneActive: active,
    },
  );

  useEffect(() => {
    if (!meta.id.startsWith("simkl:")) return;

    let cancelled = false;
    const simklIdStr = meta.id.slice(6);
    const simklId = parseInt(simklIdStr, 10);

    const resolveSimklId = async () => {
      let resolvedId: string | null = null;
      const cache = getLocalCache();

      if (cache) {
        const imdbKey = Object.keys(cache.imdbToSimkl).find(
          (k) => cache.imdbToSimkl[k] === simklId,
        );
        if (imdbKey) resolvedId = imdbKey;

        if (!resolvedId) {
          const kitsuKey = Object.keys(cache.kitsuToSimkl).find(
            (k) => cache.kitsuToSimkl[k] === simklId,
          );
          if (kitsuKey) resolvedId = `kitsu:${kitsuKey}`;
        }

        if (!resolvedId) {
          const malKey = Object.keys(cache.malToSimkl).find((k) => cache.malToSimkl[k] === simklId);
          if (malKey) resolvedId = `mal:${malKey}`;
        }

        if (!resolvedId) {
          const tmdbKey = Object.keys(cache.tmdbToSimkl).find(
            (k) => cache.tmdbToSimkl[k] === simklId,
          );
          if (tmdbKey) resolvedId = `tmdb:${tmdbKey}`;
        }
      }

      if (!resolvedId) {
        const mediaType =
          cache?.items[simklIdStr]?.type ||
          (meta.type === "movie" ? "movie" : meta.type === "anime" ? "anime" : "show");
        const path =
          mediaType === "movie"
            ? `/movies/${simklId}`
            : mediaType === "anime"
              ? `/anime/${simklId}`
              : `/tv/${simklId}`;

        try {
          const data = await simklRequest<any>(path);
          if (cancelled) return;
          if (data && data.ids) {
            const ids = data.ids;
            if (ids.imdb) {
              resolvedId = ids.imdb;
            } else if (ids.kitsu) {
              resolvedId = `kitsu:${ids.kitsu}`;
            } else if (ids.mal) {
              resolvedId = `mal:${ids.mal}`;
            } else if (ids.tmdb) {
              const tmdbType = mediaType === "movie" ? "movie" : "tv";
              resolvedId = `tmdb:${tmdbType}:${ids.tmdb}`;
            }

            if (resolvedId && cache) {
              if (ids.imdb) cache.imdbToSimkl[ids.imdb] = simklId;
              if (ids.kitsu) cache.kitsuToSimkl[String(ids.kitsu)] = simklId;
              if (ids.mal) cache.malToSimkl[String(ids.mal)] = simklId;
              if (ids.tmdb) {
                const tmdbType = mediaType === "movie" ? "movie" : "tv";
                cache.tmdbToSimkl[`${tmdbType}:${ids.tmdb}`] = simklId;
              }
              saveLocalCache(cache);
            }
          }
        } catch (e) {
          console.error("Failed to resolve SIMKL ID via API", e);
        }
      }

      if (cancelled) return;

      if (resolvedId) {
        const target = resolvedId;
        setNavStack((stack) =>
          stack.map((frame) =>
            frame.kind === "meta" && frame.meta.id === meta.id
              ? { ...frame, meta: { ...frame.meta, id: target } }
              : frame,
          ),
        );
      }
    };

    void resolveSimklId();

    return () => {
      cancelled = true;
    };
  }, [meta.id, meta.type, setNavStack]);

  const idAnime = /^(kitsu|mal|anilist|anidb):/.test(meta.id);
  const prioritizeMetadataAddons = settings.addonOnlyMetadata;
  const animeIdentity = idAnime || detectedKitsu != null;
  // Metadata source and anime identity are separate: an addon-first detail page
  // still knows it is looking at an anime, but keeps its own episode/season source.
  const isAnime = !prioritizeMetadataAddons && animeIdentity;
  useEffect(() => {
    if (detectedKitsu == null) return;
    setAnimeCanonicalId((current) => current ?? `kitsu:${detectedKitsu}`);
  }, [detectedKitsu]);
  // The episode panel can switch a catalog/franchise page to the native entry
  // that owns the selected season. The airing banner must follow that entry.
  const anilistExtra = useAnimeAnilistDetails(animeCanonicalId, isAnime, meta.id);
  const seasonDetails = useAnimeAnilistDetails(
    seasonCanonicalId,
    isAnime,
    seasonCanonicalId === animeCanonicalId ? meta.id : undefined,
  );
  const nextAiring =
    seasonTrackerSelection.requiresOwner && !seasonCanonicalId
      ? null
      : (seasonCanonicalId ? seasonDetails : anilistExtra)?.nextAiring;
  // A selected season must never inherit the opened entry's status when its
  // native owner is not resolved yet.
  const animeTrackerId = seasonTrackerSelection.requiresOwner
    ? seasonCanonicalId
    : (seasonCanonicalId ?? animeCanonicalId ?? meta.id);
  const listTrackerId = isAnime ? animeTrackerId : meta.id;
  const animeCharacters = useAnimeCharacters(animeCanonicalId, isAnime);
  const stickyAwardName = useRef<string | null>(null);
  useEffect(() => {
    stickyAwardName.current = null;
  }, [meta.id]);
  useEffect(() => {
    setHarborImdbRating(null);
    const tt = detail?.imdbId ?? (meta.id.startsWith("tt") ? meta.id : null);
    if (!tt || !tt.startsWith("tt")) return;
    let cancelled = false;
    harborImdbTitle(tt)
      .then((r) => {
        if (!cancelled && r != null) setHarborImdbRating(r.toFixed(1));
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [detail?.imdbId, meta.id]);
  const addonNative = liveContext || isAddonNativeMeta(meta);
  const capstanMeta = useCapstanDetail(meta);
  const capstanCanonicalId = capstanMeta?.canonicalId ?? null;
  const trailerRequest = useMemo(
    () => ({
      meta,
      tmdbKey: settings.tmdbKey,
      options: {
        candidateIds: [
          ...(sourceText.trailerCandidates ?? []),
          ...(detail?.trailerCandidates ?? []),
        ],
        excludedIds: (detail?.extraVideos ?? [])
          .filter((video) => !/^(Trailer|Teaser)$/i.test(video.type))
          .map((video) => video.ytId),
        aliases: [detail?.originalTitle, detail?.title].filter((name): name is string => !!name),
        year: detail?.year,
      },
    }),
    [
      meta,
      settings.tmdbKey,
      sourceText.trailerCandidates,
      detail?.trailerCandidates,
      detail?.extraVideos,
      detail?.originalTitle,
      detail?.title,
      detail?.year,
    ],
  );
  const [resolvedTrailers, setResolvedTrailers] = useState<{
    request: typeof trailerRequest;
    ids: string[];
  } | null>(null);
  useEffect(() => {
    let alive = true;
    resolveTrailerCandidates(
      trailerRequest.meta,
      trailerRequest.tmdbKey,
      trailerRequest.options,
    ).then((ids) => {
      if (alive) setResolvedTrailers({ request: trailerRequest, ids });
    });
    return () => {
      alive = false;
    };
  }, [trailerRequest]);
  const trailerCandidates =
    resolvedTrailers?.request === trailerRequest ? resolvedTrailers.ids : [];
  const trailerCandidate = trailerCandidates[0] ?? null;
  useEffect(() => {
    if (playerOpen) discardIdleTrailerVideo();
  }, [playerOpen]);
  const manualTrailerId = manualTrailer?.kind === "hero" ? trailerCandidate : manualTrailer?.id;
  const backgroundTrailerPaused =
    !active || !!manualTrailerId || pendingPlayRequests > 0 || localVersions.open;
  const openHeroTrailer = useCallback(() => setManualTrailer({ kind: "hero" }), []);
  const openGalleryTrailer = useCallback(
    (id: string) => setManualTrailer({ kind: "gallery", id }),
    [],
  );
  const prefetchTrailer = useCallback(() => {
    if (trailerCandidate) {
      prefetchTrailerDownload(trailerCandidate, resolveTrailerQuality(settings.trailerQuality));
    }
  }, [trailerCandidate, settings.trailerQuality]);

  useScrollUpTrailer(
    scrollRef,
    settings.scrollUpTrailer && !!trailerCandidate && !backgroundTrailerPaused,
    openHeroTrailer,
  );
  const actionRowRef = useRef<HTMLDivElement | null>(null);
  const actionStage = useHeroActionOverflow(actionRowRef, [meta.id]);
  const addToListRef = useRef<HTMLButtonElement | null>(null);
  const [addToListOpen, setAddToListOpen] = useState(false);

  /** The provider's own answer, in a ref so a fetch that was started before it arrived still merges
   * against it.
   *
   * The four callers below each start a fetch and merge the answer when it lands, and their
   * dependency arrays are about the fetch, not about this. Reached through a closure, a fetch
   * started before the provider answered would hold the `null` from that render, take the
   * replace-it branch, and drop the languages a plugin sent — which is what happened: a poster
   * showed Hindi and the page it opened did not. */
  const providerMetaRef = useRef<Meta | null>(null);
  providerMetaRef.current = capstanMeta?.meta ?? null;

  /** Take a fetched meta as the page's full meta, keeping what a plugin told us about the listing.
   *
   * The fetched meta is the source for episodes, genres and the year, and it knows nothing about
   * the line a provider wrote: `listingExtras` is read out of that line and exists on the provider's
   * answer alone. */
  const keepProviderListing = useCallback((fetched: Meta) => {
    const own = providerMetaRef.current;
    if (!own || own.id !== fetched.id) {
      setCinemetaFull(fetched);
      return;
    }
    setCinemetaFull({
      ...fetched,
      listingExtras: own.listingExtras ?? fetched.listingExtras,
      listingYear: own.listingYear ?? fetched.listingYear,
    });
  }, []);

  useEffect(() => {
    let cancelled = false;
    setDetail(null);
    setSeasonSynopsisSource(undefined);
    setAnimeEpisodes([]);
    setAnimeUnavailable(null);
    setFranchise([]);
    setAnimeCanonicalId(null);
    setDetectedKitsu(null);
    setDetectingAnime(false);
    failedKitsu.current = null;
    addonMetaTriedRef.current = null;
    setStreamers([]);
    setBackdrops([]);
    setBackdropIdx(0);
    setEnrichedBg(undefined);
    seasonEntryRef.current = null;
    setSeasonArt(null);
    setCinemetaFull(!prioritizeMetadataAddons && meta.videos?.length ? meta : null);
    // A plugin's own page is read separately and lands a tick after this runs, so the reset above
    // must not be the last word on it: for a plugin row the incoming `meta` has no videos, so this
    // sets nothing, and the item's own answer is the only thing that can fill it. Restoring it here
    // as well keeps the two from racing — this effect can re-run on a dependency change while the
    // plugin's answer is already in hand, and without this the answer would be thrown away and
    // never asked for again, because the effect that reads it does not depend on this one.
    if (capstanMeta?.meta.id === meta.id) setCinemetaFull(capstanMeta.meta);
    if (
      prioritizeMetadataAddons &&
      !isCapstanId(meta.id) &&
      (meta.type === "movie" || meta.type === "series")
    ) {
      resolveMeta(authKey, meta.type, meta.id, {
        preferAddons: true,
        requireVideos: meta.type === "series",
      })
        .then((full) => {
          if (!cancelled && full) keepProviderListing(full);
        })
        .catch(() => {});
    } else if (meta.id.startsWith("tt") && !addonNative) {
      fetchCinemetaMeta(narrowMediaType(meta.type), meta.id)
        .then((full) => {
          if (cancelled || !full) return;
          keepProviderListing(full);
        })
        .catch(() => {});
    }
    return () => {
      cancelled = true;
    };
  }, [
    meta.id,
    meta.type,
    addonNative,
    prioritizeMetadataAddons,
    settings.metadataAddonOrder,
    authKey,
  ]);

  // A plugin's own rows reach this page as a poster with no addon meta behind them, so the
  // provider's bridge answer is the only source for this item's year, episode list, and the
  // languages it wrote on its listing. The id is rechecked because a previous item's answer is
  // still in state for one render after a move.
  //
  // `capstanMeta` is a dependency so this re-runs when the answer arrives, and it runs again when
  // the answer changes rather than being read once: the other effect that writes this state does
  // not depend on the answer, so nothing else would put it back.
  useEffect(() => {
    if (!capstanMeta || capstanMeta.meta.id !== meta.id) return;
    const own = capstanMeta.meta;
    setCinemetaFull(own);
    // A provider that posted nothing for this item -- a single "episode added" page, say -- still
    // named the title it belongs to, and the schedule behind that id beats an empty page. The
    // provider's own list is never overwritten when it has one.
    const id = capstanMeta.canonicalId;
    if (own.videos?.length || !id?.startsWith("tt")) return;
    let cancelled = false;
    void fetchCinemetaMeta(capstanMeta.kind === "series" ? "series" : "movie", id)
      .then((full) => {
        if (cancelled || !full?.videos?.length) return;
        setCinemetaFull((prev) =>
          prev && prev.id === meta.id ? { ...prev, videos: full.videos } : full,
        );
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [capstanMeta, meta.id]);

  useEffect(() => {
    if (idAnime || detectedKitsu != null || addonNative) return;
    const tmdbTv = meta.id.startsWith("tmdb:tv:") ? Number(meta.id.slice(8)) : null;
    const imdb = meta.id.startsWith("tt")
      ? meta.id
      : detail?.imdbId?.startsWith("tt")
        ? detail.imdbId
        : null;
    if (tmdbTv == null && !imdb) return;
    // Prefer a previously recorded canonical mapping over another provider
    // lookup, but validate it before loading details: a special may share the
    // series' external IDs. Played-cour hints can point at the last watched
    // cour, so they are not used for detail detection.
    const recorded =
      getAnimeCanonicalId(meta.id) ??
      (imdb != null && imdb !== meta.id ? getAnimeCanonicalId(imdb) : null);
    const recordedKitsu = recorded != null ? parseKitsuId(recorded) : null;
    let cancelled = false;
    setDetectingAnime(true);
    (async () => {
      let k = recordedKitsu != null && recordedKitsu !== failedKitsu.current ? recordedKitsu : null;
      if (k == null && tmdbTv != null && Number.isFinite(tmdbTv)) k = await tmdbTvToKitsu(tmdbTv);
      if (k == null && imdb) k = await imdbToKitsu(imdb);
      // Orphan ids (standalone TMDB/IMDb entries with no cross-db mapping --
      // e.g. Bleach TYBW tt14986406): fall back to Kitsu title search and
      // accept the hit only when the year verdict agrees.
      if (k == null) {
        const name = meta.name || detail?.title;
        const animeLike = isOrphanAnimeCandidate({
          type: meta.type,
          animeFormat: meta.animeFormat,
          genres: [
            ...(meta.genres ?? []),
            ...(detail?.genres ?? []),
            ...(detail?.genresRich ?? []).map((g) => g.name),
          ],
          country: meta.country,
          originalLanguage: detail?.originalLanguage,
          productionCountries: (detail?.productionCountriesRich ?? []).map((c) => c.iso),
        });
        if (animeLike && name && name.trim().length >= 2) {
          k = await recoverDetailAnimeEntry(meta, detail).catch(() => null);
          const hits =
            k == null
              ? prioritizeMetadataAddons
                ? (await kitsuSearchAnime(name, 8, true).catch(() => [])).map((h) => ({
                    kitsuId: h.id,
                    name: h.title,
                    year: h.year == null ? null : String(h.year),
                  }))
                : await searchAnime(name).catch(() => [])
              : [];
          const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "");
          const target = norm(name);
          const yr = parseInt(detail?.year ?? meta.releaseInfo ?? "", 10) || null;
          // Strict full normalized-name equality (not an 8-char prefix) plus an
          // exact year match before accepting a Kitsu hit.
          const candidates = hits.filter((h) => norm(h.name) === target);
          const pick = yr ? candidates.find((h) => parseInt(h.year ?? "", 10) === yr) : undefined;
          if (pick?.kitsuId != null && pick.kitsuId !== failedKitsu.current) {
            const verdict = await kitsuYearVerdict(
              pick.kitsuId,
              meta.releaseInfo,
              detail?.year ?? pick.year ?? undefined,
              prioritizeMetadataAddons,
            );
            if (!cancelled && verdict === "ok") k = pick.kitsuId;
          }
        }
      }
      if (k != null) k = await resolveDetailAnimeEntry(k, meta, detail, prioritizeMetadataAddons);
      if (cancelled) return;
      if (k != null && k !== failedKitsu.current) {
        const verdict =
          k === recordedKitsu
            ? "ok"
            : await kitsuYearVerdict(k, meta.releaseInfo, detail?.year, prioritizeMetadataAddons);
        if (cancelled) return;
        if (verdict === "ok") setDetectedKitsu(k);
        else if (verdict === "reject") {
          const main = await kitsuMainTvSeries(k, prioritizeMetadataAddons).catch(() => null);
          if (cancelled) return;
          if (main != null && main !== k && main !== failedKitsu.current) {
            const mainVerdict = await kitsuYearVerdict(
              main,
              meta.releaseInfo,
              detail?.year,
              prioritizeMetadataAddons,
            );
            if (cancelled) return;
            if (mainVerdict === "ok") setDetectedKitsu(main);
            else failedKitsu.current = k;
          } else {
            failedKitsu.current = k;
          }
        }
      }
      setDetectingAnime(false);
    })().catch(() => {
      if (!cancelled) setDetectingAnime(false);
    });
    return () => {
      cancelled = true;
    };
  }, [
    idAnime,
    detectedKitsu,
    addonNative,
    meta.id,
    meta.type,
    meta.name,
    meta.animeFormat,
    detail?.title,
    detail?.imdbId,
    detail?.year,
    detail?.genres,
    detail?.genresRich,
    detail?.originalLanguage,
    detail?.productionCountriesRich,
    meta.country,
    meta.releaseInfo,
    animeRetry,
    prioritizeMetadataAddons,
  ]);

  useEffect(() => {
    if (!animeCanonicalId) return;
    if (meta.id.startsWith("tt") || meta.id.startsWith("tmdb:tv:")) {
      recordAnimeCwId(meta.id, animeCanonicalId);
    }
    const imdb = detail?.imdbId;
    if (imdb?.startsWith("tt") && imdb !== meta.id) recordAnimeCwId(imdb, animeCanonicalId);
  }, [animeCanonicalId, meta.id, detail?.imdbId]);

  useEffect(() => {
    if (prioritizeMetadataAddons) return;
    if (meta.type !== "series") return;
    const imdb = meta.id.startsWith("tt")
      ? meta.id
      : detail?.imdbId?.startsWith("tt")
        ? detail.imdbId
        : null;
    if (!imdb) return;
    if (cinemetaFull?.videos && cinemetaFull.videos.length > 0) return;
    let cancelled = false;
    fetchCinemetaMeta(narrowMediaType(meta.type), imdb)
      .then((full) => {
        if (cancelled || !full) return;
        // Merged rather than replaced: a fetched meta has the episodes and the rating this page
        // wants, and has no idea what the provider wrote on its listing line. Replacing would drop
        // the languages a plugin sent the moment the fetch landed, which is exactly what it did.
        keepProviderListing(full);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [meta.id, detail?.imdbId, meta.type, cinemetaFull?.videos?.length, prioritizeMetadataAddons]);

  useEffect(() => {
    if (
      prioritizeMetadataAddons &&
      (meta.type === "movie" || meta.type === "series") &&
      !isCapstanId(meta.id)
    )
      return;
    if (meta.type !== "series" && !addonNative) return;
    const origin = meta.addonOrigin;
    if (!origin) return;
    if (addonMetaTriedRef.current === meta.id) return;
    const held = cinemetaFull?.videos;
    if (held && held.length > 0 && (!addonNative || hasEmbeddedStreams(held))) return;
    addonMetaTriedRef.current = meta.id;
    let cancelled = false;
    void (async () => {
      const attempt = async (base: string) => {
        const full = await fetchAddonMeta(base, meta.type, meta.id).catch(() => null);
        if (cancelled || !full?.videos?.length) return false;
        keepProviderListing(full);
        return true;
      };
      const direct = origin.base ? addonBaseUrl(origin.base) : null;
      if (direct && (await attempt(direct))) return;
      if (cancelled) return;
      const addons = await gatherCatalogAddons(authKey).catch(() => []);
      if (cancelled) return;
      for (const base of addonBasesForOrigin(addons, origin)) {
        if (base === direct) continue;
        if (await attempt(base)) return;
        if (cancelled) return;
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [
    meta.id,
    meta.type,
    meta.addonOrigin,
    addonNative,
    authKey,
    cinemetaFull?.videos?.length,
    prioritizeMetadataAddons,
  ]);

  useEffect(() => {
    if (meta.type !== "series") return;
    if (prioritizeMetadataAddons) return;
    // A plugin's own item is answered by the provider, not by a metadata service, and its id names
    // no title one of them could resolve: `capstan:provider:url` is Cinemeta's 404, and a 404 here
    // is not harmless. It lands, sets state, and re-runs the effects below it, and each re-run
    // aborts whatever stream query was in flight — so a plugin that had streams to give appeared to
    // have none twice before one query happened to finish inside a cycle.
    //
    // The origin check above covers an addon but not a plugin: a plugin's origin carries the base it
    // was installed from rather than a manifest, so `addonOrigin.base` is set for an addon and this
    // is what is left. `resolveMeta` has nothing to resolve for these ids either way.
    if (isCapstanId(meta.id)) return;
    if (!/^(tt\d|tmdb:|kitsu:|mal:|anilist:|anidb:|simkl:)/.test(meta.id)) return;
    if (cinemetaFull?.videos && cinemetaFull.videos.length > 0) return;
    let cancelled = false;
    resolveMeta(authKey, narrowMediaType(meta.type), meta.id, {
      preferAddons: true,
      requireVideos: true,
    })
      .then((full) => {
        if (cancelled || !full?.videos?.length) return;
        keepProviderListing(full);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [
    meta.id,
    meta.type,
    meta.addonOrigin?.base,
    authKey,
    cinemetaFull?.videos?.length,
    prioritizeMetadataAddons,
  ]);

  useEffect(() => {
    noteLocalImdbId(meta.id, detail?.imdbId);
    const isNuvioActiveMode =
      (settings.accountProvider === "nuvio" || isNuvioProviderActive()) && isNuvioSignedIn();
    if (isNuvioActiveMode) {
      let cancelled = false;
      Promise.all([pullWatchProgressFromNuvio(), pullWatchedItemsFromNuvio()])
        .then(([progressItems, watchedItems]) => {
          if (cancelled) return;
          const profileIndex = resolveNuvioProfileIndex();
          const baseWatched = watchedItems || readCachedWatchedItems(profileIndex);
          const safeWatchedItems = applyPendingWatchedItems(baseWatched, profileIndex);
          const targetIds = new Set<string>();
          if (meta.id) targetIds.add(meta.id);
          if (detail?.imdbId) targetIds.add(detail.imdbId);
          if (detail?.id != null) {
            const tid = String(detail.id);
            targetIds.add(tid);
            targetIds.add(`series:${tid}`);
            targetIds.add(`tmdb:${tid}`);
          }
          const initialTargetIds = Array.from(targetIds);
          for (const id of initialTargetIds) {
            const clean = id.replace(/^(series|movie|tmdb):/, "");
            targetIds.add(clean);
            targetIds.add(`series:${clean}`);
            targetIds.add(`tmdb:${clean}`);
          }

          const watchedKeys = new Set<string>();
          for (const w of safeWatchedItems) {
            if (targetIds.has(w.content_id) && w.season != null && w.episode != null) {
              watchedKeys.add(`${w.season}:${w.episode}`);
            }
          }
          const matches = progressItems.filter((p) => targetIds.has(p.content_id));
          for (const m of matches) {
            if (m.season != null && m.episode != null && m.season >= 1 && m.episode >= 1) {
              const dur = m.duration_seconds || 1;
              if (m.progress_seconds > dur * 0.9) {
                watchedKeys.add(`${m.season}:${m.episode}`);
              }
              // Prior episodes in the same season and prior seasons must NEVER be synthesized as watched in Nuvio mode!
              // In Nuvio mode, watched episodes are tracked granularly in safeWatchedItems.
              if (!isNuvioActiveMode) {
                for (let ep = 1; ep < m.episode; ep++) {
                  watchedKeys.add(`${m.season}:${ep}`);
                }
                if (m.season > 1 && detail?.seasons) {
                  for (const sn of detail.seasons) {
                    if (sn.seasonNumber >= 1 && sn.seasonNumber < m.season) {
                      for (let ep = 1; ep <= (sn.episodeCount || 50); ep++) {
                        watchedKeys.add(`${sn.seasonNumber}:${ep}`);
                      }
                    }
                  }
                }
              }
            }
          }
          // Only reconcile/prune local watched episodes if we received a fresh, authoritative
          // server snapshot from Nuvio cloud (watchedItems !== null)! Never prune based on
          // a stale or throttled local cache fallback!
          if (watchedItems !== null) {
            const serverEpisodeKeys = new Set<string>();
            for (const it of safeWatchedItems) {
              if (
                typeof it.season === "number" &&
                typeof it.episode === "number" &&
                it.content_id
              ) {
                serverEpisodeKeys.add(`${it.content_id}|${it.season}|${it.episode}`);
              }
            }
            const { changed } = reconcileNuvioWatchedEpisodes(
              profileIndex,
              serverEpisodeKeys,
              targetIds,
            );
            if (changed) {
              void reconcileNuvioWatched(profileIndex, { force: true });
            }
          }

          const localManual = manualEpisodeKeys(meta.id, [
            detail?.imdbId,
            detail?.id != null ? String(detail.id) : null,
          ]);
          for (const k of localManual.watched) watchedKeys.add(k);
          for (const k of localManual.unwatched) watchedKeys.delete(k);
          setStremioWatched(new Set(watchedKeys));
          if (matches.length > 0) {
            matches.sort((a, b) => {
              const ta = a.updated_at ? Date.parse(a.updated_at) : 0;
              const tb = b.updated_at ? Date.parse(b.updated_at) : 0;
              return tb - ta;
            });
            let latest = matches[0];
            if (latest.season != null && latest.episode != null) {
              const dur = latest.duration_seconds || 1;
              const isFinished = latest.progress_seconds > dur * 0.9;
              if (isFinished) {
                const curSeasonObj = detail?.seasons?.find((s) => s.seasonNumber === latest.season);
                const hasSeasonBoundary =
                  curSeasonObj &&
                  typeof curSeasonObj.episodeCount === "number" &&
                  curSeasonObj.episodeCount > 0;
                let nextSeason = latest.season;
                let nextEpisode = latest.episode + 1;
                // Only the season's episode count proves a next episode exists; at the finale or with an unknown count keep the finished checkpoint.
                let hasNextEpisode = hasSeasonBoundary;

                if (
                  hasSeasonBoundary &&
                  latest.season != null &&
                  latest.episode >= curSeasonObj.episodeCount
                ) {
                  const nextSeasonObj = detail?.seasons?.find(
                    (s) => s.seasonNumber === latest.season! + 1,
                  );
                  // A season summary without a known episode count does not prove its episode 1 exists yet.
                  if (nextSeasonObj && (nextSeasonObj.episodeCount ?? 0) > 0) {
                    nextSeason = nextSeasonObj.seasonNumber;
                    nextEpisode = 1;
                  } else {
                    hasNextEpisode = false;
                  }
                }

                if (hasNextEpisode) {
                  const immediateInProgress = matches.find(
                    (m) => m.season === nextSeason && m.episode === nextEpisode,
                  );
                  if (
                    immediateInProgress &&
                    (immediateInProgress.progress_seconds || 0) <
                      (immediateInProgress.duration_seconds || 1) * 0.9
                  ) {
                    latest = immediateInProgress;
                  } else {
                    latest = {
                      ...latest,
                      season: nextSeason,
                      episode: nextEpisode,
                      progress_seconds: 0,
                    };
                  }
                }
              }
            }
            if (latest) {
              const offsetMs = Math.max(0, (latest.progress_seconds || 0) * 1000);
              const rawRowT =
                typeof latest.last_watched === "number"
                  ? latest.last_watched
                  : latest.updated_at
                    ? Date.parse(latest.updated_at)
                    : 0;
              const rowT = Number.isFinite(rawRowT) && rawRowT > 0 ? rawRowT : undefined;
              // Zero-position rows are Next Up hints, not progress; keep their
              // source timestamp so an import never lifts a dismissal by itself.
              if (offsetMs > 0) {
                if (latest.season != null && latest.episode != null) {
                  adoptRemoteResume(meta.id, offsetMs, rowT ?? 0, latest.season, latest.episode);
                  setNuvioEpisodeProgress({
                    season: latest.season,
                    episode: latest.episode,
                    t: rowT ?? Date.now(),
                  });
                } else {
                  adoptRemoteResume(meta.id, offsetMs, rowT ?? 0);
                }
              }
            }
          }
        })
        .catch(() => {});
      return () => {
        cancelled = true;
      };
    }
    if (!authKey || meta.id.startsWith("simkl:")) return;
    const candidates: string[] = [];
    if (meta.id.startsWith("tt")) candidates.push(meta.id);
    if (detail?.imdbId?.startsWith("tt") && !candidates.includes(detail.imdbId)) {
      candidates.push(detail.imdbId);
    }
    if (!meta.id.startsWith("tt") && CLOUD_OK.test(meta.id)) candidates.push(meta.id);
    if (candidates.length === 0) return;
    let cancelled = false;
    void (async () => {
      for (const cid of candidates) {
        const item = await libraryGetOne(authKey, cid).catch(() => null);
        if (cancelled) return;
        if (item) {
          setLibraryItem(item);
          return;
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [
    authKey,
    meta.id,
    detail?.imdbId,
    detail?.id,
    settings.accountProvider,
    profileTick,
    nuvioWatchedTick,
  ]);

  useEffect(() => {
    let cancelled = false;
    const isNuvioActiveMode =
      (settings.accountProvider === "nuvio" || isNuvioProviderActive()) && isNuvioSignedIn();
    if (isNuvioActiveMode) return;
    decodeWatchedEpisodes(libraryItem?.state?.watched, cinemetaFull?.videos)
      .then((keys) => {
        if (!cancelled) setStremioWatched(keys);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [
    libraryItem?.state?.watched,
    cinemetaFull?.videos,
    settings.accountProvider,
    nuvioWatchedTick,
    profileTick,
    meta.id,
  ]);

  useEffect(() => {
    if (!libraryItem?.state) return;
    const st = libraryItem.state;
    if (!st.timeOffset || st.timeOffset <= 0) return;
    const rawMt = libraryItem._mtime as unknown;
    const stremioT = typeof rawMt === "number" ? rawMt : Date.parse(String(rawMt ?? ""));
    if (!Number.isFinite(stremioT)) return;
    if (isCwDismissed(libraryItem)) return;
    if (libraryItem.type === "movie") {
      if (adoptRemoteResume(meta.id, st.timeOffset, stremioT)) {
        if (import.meta.env.DEV)
          console.info(
            `[stremio-resume] movie ${meta.id}: synced ${st.timeOffset}ms from Stremio (mtime=${libraryItem._mtime})`,
          );
      }
      return;
    }
    const se = episodeFromVideoId(st.video_id);
    const season = st.season ?? se?.season;
    const episode = st.episode ?? se?.episode;
    if (!isAnime && libraryItem.type === "series" && season && episode) {
      if (adoptRemoteResume(meta.id, st.timeOffset, stremioT, season, episode)) {
        if (import.meta.env.DEV)
          console.info(
            `[stremio-resume] series ${meta.id} S${season}E${episode}: synced ${st.timeOffset}ms from Stremio (mtime=${libraryItem._mtime})`,
          );
      }
    }
  }, [libraryItem, meta.id, isAnime]);

  useEffect(() => {
    let cancelled = false;
    let generation = 0;
    // A plugin names an id of its own only sometimes. When it does, the same loaders that describe
    // every other title can describe this one too; when it does not, there is nothing to resolve
    // and the item keeps the provider's own answer alone.
    if (
      addonNative &&
      !capstanCanonicalId &&
      !(prioritizeMetadataAddons && (meta.type === "movie" || meta.type === "series"))
    ) {
      setLoading(false);
      return;
    }
    const load = (refreshing = false) => {
      const request = ++generation;
      if (!refreshing) setLoading(true);
      setAnimeUnavailable(null);
      // Consume a user retry once, and only for the anime load it was meant
      // for. A detected TMDB row first renders as non-anime while detection
      // settles; the following anime pass must still force the refresh.
      const retryAttempt = animeRetry.id === meta.id ? animeRetry.attempt : 0;
      const forceRefresh =
        isAnime &&
        retryAttempt > 0 &&
        (retryConsumed.current.id !== meta.id || retryAttempt > retryConsumed.current.attempt);
      if (forceRefresh) retryConsumed.current = { id: meta.id, attempt: retryAttempt };
      // The catalogue types a row from the first type its provider declares, which is wrong for any
      // provider that carries both movies and series. The bridge said which it returned, so the
      // record is asked for as that kind rather than as the guess.
      const sourceLookup = capstanCanonicalId
        ? { ...meta, id: capstanCanonicalId, type: capstanMeta?.kind ?? meta.type }
        : meta;
      // Some Stremio catalogs use the bare tmdb:123 ID instead of tmdb:tv:123.
      const lookup = /^tmdb:\d+$/.test(sourceLookup.id)
        ? {
            ...sourceLookup,
            id: sourceLookup.id.replace(
              "tmdb:",
              sourceLookup.type === "series" ? "tmdb:tv:" : "tmdb:movie:",
            ),
          }
        : sourceLookup;
      let applyAnimeExtras: (() => void) | undefined;
      const work = settingsRef.current.addonOnlyMetadata
        ? cinemetaDetails(lookup)
        : isAnime
          ? animeDetails(
              settingsRef.current,
              detectedKitsu != null ? { ...meta, id: `kitsu:${detectedKitsu}` } : lookup,
              (earlyEpisodes, kitsuId) => {
                if (cancelled || request !== generation) return;
                setAnimeCanonicalId(`kitsu:${kitsuId}`);
                setAnimeEpisodes(earlyEpisodes);
              },
              0,
              forceRefresh ? 0 : undefined,
            ).then((res) => {
              if (cancelled || request !== generation) return null;
              if (!res) {
                setAnimeUnavailable(meta.id);
                if (detectedKitsu != null) {
                  failedKitsu.current = detectedKitsu;
                  setDetectedKitsu(null);
                }
                return null;
              }
              if (animeDetailUnavailable(res)) setAnimeUnavailable(meta.id);
              setAnimeEpisodes(res.episodes);
              // Only record identities after this detail request has resolved. The
              // previous page's canonical state must not seed a newly opened title.
              const canonical = `kitsu:${res.kitsuId}`;
              // The detail provider may show a parent TV series for a one-episode
              // special. Never save the parent's identity under that special's ID.
              // A multi-episode ONA/OVA is its own entry, so format alone must not
              // disqualify it from recording the canonical mapping.
              const isSideEntry = res.requestedKitsuId !== res.kitsuId;
              if (!isSideEntry) recordAnimeCwId(meta.id, canonical);
              const seriesImdb = res.detail.imdbId;
              // Standalone specials can share a parent series' IMDb id. Only an
              // actual multi-episode show (or a movie) can record the shared alias.
              if (
                seriesImdb?.startsWith("tt") &&
                seriesImdb !== meta.id &&
                !isSideEntry &&
                (meta.type === "movie" || res.episodes.length > 1)
              ) {
                recordAnimeCwId(seriesImdb, canonical);
              }
              if (!refreshing) setFranchise([]);
              void res.franchisePromise
                .then((fr) => {
                  if (!cancelled && request === generation) setFranchise(fr);
                })
                .catch(() => {});
              void res.enrichPromise
                .then((eps) => {
                  if (!cancelled && request === generation) setAnimeEpisodes(eps);
                })
                .catch(() => {});
              void res.heroBgPromise
                .then((bg) => {
                  if (cancelled || request !== generation || !bg) return;
                  setEnrichedBg(bg);
                  saveAnimeArt(meta.id, res.detail.kind, { bg });
                })
                .catch(() => {});
              // Install the base detail before subscribing: on a warm cache this
              // promise can settle before the shared work.then below runs.
              applyAnimeExtras = () => {
                void res.extrasPromise
                  .then((patch) => {
                    if (cancelled || request !== generation) return;
                    setDetail((prev) => (prev ? mergeAnimeDetailExtras(prev, patch) : prev));
                    if (patch.gallery?.backdrops?.length) setBackdrops(patch.gallery.backdrops);
                    saveAnimeArt(meta.id, res.detail.kind, {
                      logo: patch.logo,
                      backdrops: patch.gallery?.backdrops,
                    });
                  })
                  .catch(() => {});
              };
              setAnimeCanonicalId(`kitsu:${res.kitsuId}`);
              setStreamers(res.streamers);
              setBackdrops(res.backdrops);
              return res.detail;
            })
          : settingsRef.current.tmdbKey
            ? tmdbDetails(settingsRef.current.tmdbKey, lookup).then(
                (d) => d ?? cinemetaDetails(lookup),
              )
            : cinemetaDetails(lookup);
      work
        .then((d) => {
          if (cancelled || request !== generation) return;
          // The provider named the id, so it is the provider's claim that has to hold up: if the
          // record it points at is not this title, the page is better off without it.
          if (
            d &&
            capstanCanonicalId &&
            !titlesAgree(capstanMeta?.meta.name || meta.name, d.title)
          ) {
            setDetail(null);
            setLoading(false);
            return;
          }
          setDetail((prev) => {
            if (!d) return refreshing ? prev : d;
            if (
              prev &&
              isAnime &&
              !idAnime &&
              (settingsRef.current.translateTitles || settingsRef.current.translateDescriptions)
            ) {
              const lang =
                settingsRef.current.tmdbLanguage || settingsRef.current.uiLanguage || "en";
              const pickedTitle = settingsRef.current.translateTitles
                ? pickLocalizedText([{ text: prev.title }, { text: d.title }], {
                    forName: true,
                    lang,
                  })
                : undefined;
              const pickedOverview = settingsRef.current.translateDescriptions
                ? pickLocalizedText([{ text: prev.overview }, { text: d.overview }], { lang })
                : undefined;
              return {
                ...d,
                title: pickedTitle ?? (settingsRef.current.translateTitles ? prev.title : d.title),
                overview:
                  pickedOverview ??
                  (settingsRef.current.translateDescriptions ? prev.overview : d.overview),
                tagline: settingsRef.current.translateDescriptions ? prev.tagline : d.tagline,
              };
            }
            return d;
          });
          setLoading(false);
          applyAnimeExtras?.();
        })
        .catch(() => {
          if (cancelled || request !== generation) return;
          setLoading(false);
          if (isAnime) setAnimeUnavailable(meta.id);
        });
    };
    const onWake = () => {
      if (!isAnime || document.visibilityState !== "visible") return;
      const lookup = capstanCanonicalId
        ? { ...meta, id: capstanCanonicalId, type: capstanMeta?.kind ?? meta.type }
        : meta;
      const seed = detectedKitsu != null ? { ...meta, id: `kitsu:${detectedKitsu}` } : lookup;
      if (animeDetailsNeedRefresh(settingsRef.current, seed)) load(true);
    };
    load();
    window.addEventListener("focus", onWake);
    document.addEventListener("visibilitychange", onWake);
    return () => {
      cancelled = true;
      window.removeEventListener("focus", onWake);
      document.removeEventListener("visibilitychange", onWake);
    };
  }, [
    meta.id,
    meta.type,
    settings.tmdbKey,
    settings.fanartKey,
    settings.addonOnlyMetadata,
    settings.metadataAddonOrder,
    settings.tvdbKey,
    settings.tmdbLanguage,
    isAnime,
    addonNative,
    detectedKitsu,
    capstanCanonicalId,
    animeRetry,
  ]);

  useEffect(() => {
    if (!isAnime || animeUnavailable !== meta.id) return;
    const match = /^(mal|anilist):([1-9]\d*)$/.exec(meta.id);
    if (!match) return;
    let cancelled = false;
    void anilistAnimeEntry(
      Number(match[2]),
      match[1] as "mal" | "anilist",
      animeRetry.id === meta.id ? 0 : undefined,
    )
      .then((entry) => {
        if (!entry || cancelled) return;
        setAnimeCatalog({
          id: meta.id,
          description: entry.description
            ? htmlToText(entry.description).replace(/\s+/g, " ")
            : undefined,
          background: entry.bannerImage ?? undefined,
        });
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [isAnime, meta.id, animeUnavailable, animeRetry]);

  useEffect(() => {
    if (!detail) return;
    const profile = profileFromDetail(detail);
    trackEvent(meta.id, "open", profile);
    const t = setTimeout(() => trackEvent(meta.id, "dwell", profile), 8000);
    return () => clearTimeout(t);
  }, [detail, meta.id]);

  useEffect(() => {
    setScores(null);
    const imdbId = detail?.imdbId ?? (meta.id.startsWith("tt") ? meta.id : null);
    if (
      !imdbId ||
      !settings.omdbKey ||
      (settings.addonOnlyMetadata && ratingChain && !ratingChain.includes("omdb"))
    )
      return;
    let cancelled = false;
    omdbScores(settings.omdbKey, imdbId).then((s) => {
      if (!cancelled) setScores(s);
    });
    return () => {
      cancelled = true;
    };
  }, [detail?.imdbId, meta.id, settings.omdbKey, settings.addonOnlyMetadata, ratingChain]);

  useEffect(() => {
    setCinemetaRating(null);
    if (isAnime || !settings.showImdbDetail) return;
    const imdb = meta.id.startsWith("tt") ? meta.id : detail?.imdbId;
    if (!imdb || !imdb.startsWith("tt")) return;
    if (
      detailImdbRating({
        id: meta.id,
        inline: meta.imdbRating,
        fullId: cinemetaFull?.id,
        full: cinemetaFull?.imdbRating,
        detailId: detail?.imdbId,
        detail: detail?.rating,
        detailSource: detail?.ratingSource,
      })
    )
      return;
    let cancelled = false;
    fetchDetailImdbRating(imdb, narrowMediaType(meta.type), fetchCinemetaMeta)
      .then((value) => {
        if (!cancelled && value) setCinemetaRating(value);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [
    meta.id,
    meta.type,
    meta.imdbRating,
    detail?.imdbId,
    detail?.rating,
    detail?.ratingSource,
    cinemetaFull?.id,
    cinemetaFull?.imdbRating,
    isAnime,
    settings.showImdbDetail,
  ]);

  useEffect(() => {
    if (!settings.omdbKey || !detail) return;
    const queue = [...detail.recommendations.slice(0, 6), ...detail.similar.slice(0, 6)];
    for (const m of queue) {
      tmdbImdbId(settings.tmdbKey, m.id).then((id) => {
        if (id) omdbPrefetch(settings.omdbKey, id);
      });
    }
  }, [detail, settings.tmdbKey, settings.omdbKey]);

  useEffect(() => {
    setWatchProviders([]);
    if (isAnime || !settings.tmdbKey || !detail) return;
    const k = detail.kind;
    if ((k !== "movie" && k !== "tv") || !Number.isFinite(Number(detail.id))) return;
    let cancelled = false;
    tmdbWatchProviders(settings.tmdbKey, k, detail.id, settings.region)
      .then((p) => {
        if (!cancelled) setWatchProviders(p);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [detail, isAnime, settings.tmdbKey, settings.region]);

  const rawTitle = sourceText.title ?? detail?.title ?? meta.name;
  const title = isAnime ? stripFranchiseSuffix(rawTitle) : rawTitle;
  const poster =
    sourceText.poster ??
    (prioritizeMetadataAddons
      ? (detail?.poster ?? cinemetaFull?.poster ?? meta.poster)
      : (meta.poster ?? cinemetaFull?.poster ?? detail?.poster));
  const listSeed: ListItemInput = {
    id: meta.id,
    type: meta.type,
    name: title || meta.name,
    poster: poster,
  };
  const overview =
    seasonArt?.description ||
    sourceText.description ||
    (isAnime
      ? detail?.overview ||
        meta.description ||
        cinemetaFull?.description ||
        (animeCatalog?.id === meta.id ? animeCatalog.description : undefined)
      : (detail?.overview ??
        (meta.id.startsWith("tmdb:") ? "" : (meta.description ?? cinemetaFull?.description)))) ||
    "";
  const tagline = detail?.tagline ?? "";
  const detailCast = sourceText.cast ?? detail?.cast ?? [];
  const pinnedLogo = useTitleLogo(meta.id);
  const animeArt = isAnime
    ? peekAnimeArt(meta.id, detail?.kind ?? animeArtworkKind(meta))
    : undefined;
  const stableBackdrop = useStableAsset(
    isAnime
      ? [
          animeArt?.bg,
          enrichedBg,
          meta.background !== meta.poster ? meta.background : undefined,
          animeCatalog?.id === meta.id ? animeCatalog.background : undefined,
        ]
      : [
          sourceText.backdrop,
          animeArt?.bg,
          meta.background,
          cinemetaFull?.background,
          detail?.backdrop,
        ],
    meta.id,
  );
  // Anime resolves curated 16:9 art after the page opens; letting it replace the cached
  // artwork avoids pinning an older promo image for the whole visit.
  const textlessBackdrops = detail?.textlessBackdrops;
  const firstTextlessBackdrop = textlessBackdrops?.[0];
  const primaryBackdrop =
    pinnedBackdropHi ||
    sourceText.backdrop ||
    (prioritizeMetadataAddons
      ? (detail?.backdrop ?? cinemetaFull?.background ?? meta.background)
      : isAnime
        ? ((detail?.kind === "movie" ? firstTextlessBackdrop : undefined) ??
          enrichedBg ??
          animeArt?.bg)
        : firstTextlessBackdrop
          ? (detail?.backdrop ?? firstTextlessBackdrop)
          : stableBackdrop) ||
    (isAnime ? undefined : loading ? undefined : meta.poster) ||
    undefined;
  const backdropPool = useMemo(() => {
    const seen = new Set<string>();
    const pool: string[] = [];
    for (const b of [primaryBackdrop, ...(textlessBackdrops ?? backdrops)]) {
      const hi = toHiResBackdrop(b ?? undefined, settings.heroFullQuality);
      if (!hi || seen.has(hi)) continue;
      seen.add(hi);
      pool.push(hi);
    }
    return pool;
  }, [primaryBackdrop, backdrops, textlessBackdrops, settings.heroFullQuality]);
  const reducedMotion = useReducedMotion();
  const carouselOn =
    settings.heroBackdropCarousel && !pinnedBackdrop && backdropPool.length >= 2 && !reducedMotion;
  useEffect(() => {
    if (!carouselOn) return;
    const id = window.setInterval(() => {
      setBackdropIdx((i) => (i + 1) % backdropPool.length);
    }, 12000);
    return () => window.clearInterval(id);
  }, [carouselOn, backdropPool.length]);
  const backdrop =
    seasonArt?.background ||
    (carouselOn
      ? backdropPool[backdropIdx] || primaryBackdrop
      : isAnime
        ? primaryBackdrop
        : backdropPool[0] || primaryBackdrop);
  const stableLogo = useStableAsset(
    isAnime ? [ownLogo, detail?.logo] : [detail?.logo, meta.logo],
    meta.id,
  );
  const logo =
    pinnedLogo ||
    seasonArt?.logo ||
    sourceText.logo ||
    (prioritizeMetadataAddons ? (detail?.logo ?? cinemetaFull?.logo ?? meta.logo) : stableLogo) ||
    (isAnime && !loading ? meta.logo : undefined);
  const year = detail?.year ?? meta.releaseInfo ?? cinemetaFull?.releaseInfo;
  const releaseYearNum = parseAwardYear(year);
  const imdbRatingValue = detailImdbRating({
    id: meta.id,
    inline: meta.imdbRating,
    fullId: cinemetaFull?.id,
    full: cinemetaFull?.imdbRating,
    detailId: detail?.imdbId,
    detail: detail?.rating,
    detailSource: detail?.ratingSource,
    cinemeta: cinemetaRating,
    omdb: scores?.imdbRating,
    harbor: harborImdbRating,
  });
  const malRating = useMalRating(
    isAnime
      ? { ...meta, id: animeCanonicalId ?? meta.id, imdbRating: detail?.rating ?? meta.imdbRating }
      : undefined,
  );
  const primaryRating = isAnime
    ? { value: malRating, source: "imdb" as const }
    : chainedPrimaryRating({
        chain: ratingChain,
        sourceRatings: sourceText.sourceRatings,
        omdb: scores?.imdbRating,
        detail: detail?.rating,
        fallback: imdbRatingValue ?? meta.imdbRating,
      });
  const rating = primaryRating.value;
  const runtime = detail?.runtime ?? capstanMeta?.meta.runtime;
  const genres = detail?.genres ?? meta.genres ?? cinemetaFull?.genres ?? [];
  const similar = detail?.similar ?? NO_METAS;
  const filmDiscovery =
    isWindowsDesktop() &&
    (meta.type === "movie" || meta.type === "series") &&
    !isAnime &&
    !addonNative;
  const recommendations = useMoreLikeThis(
    meta,
    detail,
    !isAnime && !detectingAnime && !addonNative && !filmDiscovery,
  );
  const shownRecommendations = useHideAnimeMetas(recommendations);
  const shownSimilar = useHideAnimeMetas(similar);
  const { crew: sharedCrewFilms, reasons: graphReasons } = useGraphReasons(
    detail?.imdbId ?? undefined,
    isAnime,
  );
  const reasonedRecommendations = useMemo(
    () => orderByReason(shownRecommendations, graphReasons),
    [shownRecommendations, graphReasons],
  );
  const reasonedSimilar = useMemo(
    () => orderByReason(shownSimilar, graphReasons),
    [shownSimilar, graphReasons],
  );
  const liveAwards = useAwards(detail?.imdbId ?? undefined, meta.type === "series");
  const awards = useMemo(
    () => mergeBundledAwards(liveAwards, meta.name, releaseYearNum ?? undefined),
    [liveAwards, meta.name, releaseYearNum],
  );
  const heroAwardSummary = pickHeroAwards(awardSummary(awards));
  const awardsInDescription = (settings.theme.preset as string) === "elegantfin";
  const renderHeroAwards = () => {
    if (isAnime) {
      const animeName =
        animeAwardLookupName(releaseYearNum, title, meta.name, detail?.title) ??
        stickyAwardName.current;
      if (animeName) {
        stickyAwardName.current = animeName;
        return <CrunchyrollAwardsCorner name={animeName} year={releaseYearNum} inline />;
      }
    }
    if (heroAwardSummary.length > 0) {
      return <HeroAwardsCorner summary={heroAwardSummary} inline />;
    }
    const resolved =
      animeAwardLookupName(releaseYearNum, title, meta.name, detail?.title) ??
      stickyAwardName.current;
    if (resolved) stickyAwardName.current = resolved;
    if (resolved) return <CrunchyrollAwardsCorner name={resolved} year={releaseYearNum} inline />;
    return null;
  };
  const awardsNode = renderHeroAwards();
  const heroAwardsInline = awardsInDescription ? awardsNode : null;
  const heroAwardsCorner = awardsInDescription ? null : awardsNode;
  const heroAccolades = (
    <AccoladeBadges imdbId={detail?.imdbId ?? (meta.id.startsWith("tt") ? meta.id : null)} />
  );
  const mangaAdaptationPoster = anilistExtra?.adaptations?.find(
    (n) => n.mediaType === "manga" && n.poster,
  )?.poster;
  const mangaAwardCorner =
    isAnime && !awardsInDescription ? (
      <MangaAwardCorner title={title || meta.name} fallbackPoster={mangaAdaptationPoster} />
    ) : null;
  const isSeries =
    detail?.kind != null
      ? detail.kind === "tv"
      : capstanMeta
        ? capstanMeta.kind === "series"
        : meta.type === "series";
  const seriesWatchedVer = useSyncExternalStore(
    subscribeManualWatched,
    manualWatchedVersion,
    manualWatchedVersion,
  );
  const heatmapImdbId =
    detail?.imdbId ??
    animeEpisodes.find((episode) => episode.imdbId)?.imdbId ??
    (meta.id.startsWith("tt") ? meta.id : null);
  const episodeHeatmapRatings = useHarborEpisodeRatings(heatmapImdbId);
  const embeddedAnimeHeatmapRatings = useMemo(() => {
    const ratings = new Map<string, number>();
    for (const episode of animeEpisodes) {
      const season = episode.imdbSeason;
      const number = episode.imdbEpisode;
      const rating = episode.rating;
      if (
        !episode.ratingIsImdb ||
        season == null ||
        number == null ||
        typeof rating !== "number" ||
        !Number.isFinite(rating) ||
        rating <= 0 ||
        rating > 10
      ) {
        continue;
      }
      ratings.set(`${season}:${number}`, rating);
    }
    return ratings;
  }, [animeEpisodes]);
  // Anime parts can have separate IMDb entries. The episode view already
  // resolves those ratings through Harbor, so retain its verified coordinates
  // instead of asking a different source or guessing a season mapping.
  const animeHeatmapRatings =
    animeHeatmapRatingState.scope === meta.id ? animeHeatmapRatingState.ratings : EMPTY_RATINGS_MAP;
  const heatmapRatings = useMemo(
    () =>
      isAnime
        ? new Map([
            ...episodeHeatmapRatings,
            ...embeddedAnimeHeatmapRatings,
            ...animeHeatmapRatings,
          ])
        : episodeHeatmapRatings,
    [isAnime, episodeHeatmapRatings, embeddedAnimeHeatmapRatings, animeHeatmapRatings],
  );
  const [heatmapJump, setHeatmapJump] = useState<HeatmapJump | null>(null);
  const jumpToHeatmapEpisode = useCallback((season: number, episode: number) => {
    setHeatmapJump((previous) => ({ season, episode, nonce: (previous?.nonce ?? 0) + 1 }));
  }, []);
  const heatmapWatchedEpisodes = useMemo(() => {
    const anchorIds = [detail?.imdbId, detail?.id != null ? String(detail.id) : null];
    if (!isAnime) {
      const manual = manualEpisodeKeys(meta.id, anchorIds);
      const watched = new Set(manual.watched);
      for (const key of manual.unwatched) watched.delete(key);
      return watched;
    }
    // Anime rows are marked under their own Harbor entry and the provider's numbering, while the
    // heatmap cells use IMDb numbering. Report each loaded row under its IMDb coordinate instead
    // of reading the raw keys, which also hold a `1:<number>` compatibility key per marked row.
    const manualByOwner = new Map<string, ManualWatchedKeys>();
    const rows: AnimeWatchedRow[] = [];
    for (const episode of animeEpisodes) {
      const owner = episode.sourceMetaId ?? meta.id;
      if (!manualByOwner.has(owner)) {
        manualByOwner.set(owner, manualEpisodeKeys(owner, owner === meta.id ? anchorIds : []));
      }
      rows.push({
        owner,
        season: animeSeasonKey(episode),
        episode: episode.number,
        imdbSeason: episode.imdbSeason ?? episode.seasonNumber,
        imdbEpisode: episode.imdbEpisode ?? episode.number,
        imdbMapped: episode.imdbSeason != null && episode.imdbEpisode != null,
      });
    }
    return animeWatchedImdbKeys(rows, manualByOwner);
  }, [animeEpisodes, detail?.id, detail?.imdbId, isAnime, meta.id, seriesWatchedVer]);
  const heatmapWatchedComplete =
    heatmapRatings.size > 0 &&
    [...heatmapRatings.keys()].every((coordinate) => heatmapWatchedEpisodes.has(coordinate));
  // A plugin's own episodes are the ones that actually stream, so a resolved record may describe
  // the title but must not take the list away from the player. It only supplies the list when the
  // provider offered none.
  const episodeFromProvider = episodeSource?.kind === "tmdb" || episodeSource?.kind === "tvdb";
  const episodeListDetail = episodeFromProvider ? episodeSource?.detail : detail;
  const episodeSeasons = episodeSource?.seasons ?? episodeListDetail?.seasons ?? [];
  const episodeListImdbId =
    episodeSource?.imdbId ??
    episodeListDetail?.imdbId ??
    (meta.id.startsWith("tt") ? meta.id : null);
  const episodeListTvId = episodeListDetail?.id ?? 0;
  const episodeVideos =
    episodeSource?.kind === "addon" ? episodeSource.videos : cinemetaFull?.videos;
  const heatmapEpisodeInfo = useMemo(() => {
    const info = new Map<string, EpisodeHeatmapEpisodeInfo>();
    for (const episode of animeEpisodes) {
      const season = episode.imdbSeason ?? episode.seasonNumber;
      const number = episode.imdbEpisode ?? episode.number;
      if (season == null || number == null) continue;
      info.set(`${season}:${number}`, {
        title: episode.title,
        thumbnail: episode.thumbnail,
        fallbackThumbnail: episode.thumbnailFallback,
        released: episode.airdate,
        runtime: episode.length,
      });
    }
    for (const episode of episodeVideos ?? []) {
      if (episode.season == null || episode.episode == null) continue;
      const key = `${episode.season}:${episode.episode}`;
      const existing = info.get(key);
      info.set(key, {
        title: existing?.title ?? episode.title ?? episode.name,
        thumbnail: existing?.thumbnail ?? episode.thumbnail,
        fallbackThumbnail: existing?.fallbackThumbnail ?? episode.thumbnail,
        released: existing?.released ?? episode.released ?? episode.firstAired,
        runtime: existing?.runtime ?? episode.runtime,
      });
    }
    return info;
  }, [animeEpisodes, episodeVideos]);
  // An addon's own videos are the episode source for its native anime entries.
  // Without this, type "anime" has no Kitsu identity and the page shows no list.
  const addonEpisodeList = addonNative && (episodeVideos?.length ?? 0) > 0;
  const providerEpisodeList =
    addonNative && ((capstanMeta?.meta.videos?.length ?? 0) > 0 || addonEpisodeList);
  // Addon seasons describe the addon's own `videos`; a configured TMDB/TVDB
  // episode source uses the provider's own season list instead.
  const tmdbEpisodeList =
    (episodeFromProvider || !prioritizeMetadataAddons) &&
    !providerEpisodeList &&
    episodeSeasons.length > 0;
  const traktResolution = useMemo((): IdResolution => {
    if (isAnime) return { ok: false, reason: "anime" };
    const imdbId = detail?.imdbId ?? (meta.id.startsWith("tt") ? meta.id : null);
    const tmdbId = detail?.id;
    if (isSeries && (imdbId || (tmdbId && detail?.kind === "tv"))) {
      const ids: Record<string, string | number> = {};
      if (imdbId) ids.imdb = imdbId;
      if (tmdbId) ids.tmdb = tmdbId;
      return { ok: true, target: { kind: "show", ids } } as IdResolution;
    }
    if (!isSeries && (imdbId || tmdbId)) {
      const ids: Record<string, string | number> = {};
      if (imdbId) ids.imdb = imdbId;
      if (tmdbId) ids.tmdb = tmdbId;
      return { ok: true, target: { kind: "movie", ids } } as IdResolution;
    }
    return stremioIdToTraktTarget(meta.id);
  }, [meta.id, isSeries, isAnime, detail?.imdbId, detail?.id, detail?.kind]);
  const playMeta = useMemo<Meta>(
    () => ({
      ...meta,
      name: title,
      alternateTitles: [
        ...new Set(
          [
            meta.name,
            cinemetaFull?.name,
            detail?.originalTitle,
            ...(detail?.altTitles ?? []),
            ...(meta.alternateTitles ?? []),
          ].filter(
            (candidate): candidate is string =>
              typeof candidate === "string" && candidate.trim().length > 0,
          ),
        ),
      ],
      // The stream request is typed from this, and for a native addon it is passed through whole
      // (`episode-pipeline-input.ts:77`). The catalogue types a row from the first type its provider
      // declares, so a provider carrying both movies and series has its series asked for as a movie
      // -- and the episode branch is then never reached, which is a silent zero streams. The
      // provider's own word is the one that decides.
      type: capstanMeta ? capstanMeta.kind : meta.type,
      logo,
      background: backdrop,
      seasonPosters: detailSeasonPosters ?? meta.seasonPosters,
      originalLanguage: detail?.originalLanguage || meta.originalLanguage,
      releaseDate: detail?.releaseDate ?? meta.releaseDate,
      releaseInfo: detail?.year ?? meta.releaseInfo ?? cinemetaFull?.releaseInfo,
      behaviorHints: meta.behaviorHints ?? cinemetaFull?.behaviorHints,
      videos: episodeVideos ?? meta.videos,
    }),
    [
      meta,
      title,
      capstanMeta?.kind,
      logo,
      backdrop,
      detail?.releaseDate,
      detail?.year,
      detail?.originalTitle,
      detail?.altTitles,
      detail?.originalLanguage,
      cinemetaFull?.name,
      cinemetaFull?.releaseInfo,
      cinemetaFull?.behaviorHints,
      episodeVideos,
      detailSeasonPosters,
    ],
  );

  useEffect(() => {
    if (!isAnime) return;
    const seasonMeta: Meta = {
      id: animeCanonicalId ?? meta.id,
      type: meta.type,
      name: title || meta.name,
    };
    const seed = peekCachedLogo(settings.tmdbKey, seasonMeta, { preferOwn: true });
    if (seed) setOwnLogo(seed);
    let cancelled = false;
    resolveLogo(settings.tmdbKey, seasonMeta, { preferOwn: true })
      .then((u) => {
        if (!cancelled && u) setOwnLogo(u);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [isAnime, animeCanonicalId, meta.id, meta.type, meta.name, title, settings.tmdbKey]);

  useSyncExternalStore(subscribeMovieWatched, movieWatchedVersion, movieWatchedVersion);
  const isNuvio = settings.accountProvider === "nuvio" || isNuvioProviderActive();
  const watchedMark =
    meta.type === "movie" &&
    (isMovieWatchedLocal(meta.id, [detail?.imdbId]) ||
      (!isNuvio && stremioMovieWatched(libraryItem)));
  const markThisMovieWatched = async () => {
    const next = !watchedMark;
    const previousLibraryItem = libraryItem;
    if (previousLibraryItem?.state) {
      const state = optimisticMovieWatchedState(previousLibraryItem.state, next);
      if (state) setLibraryItem({ ...previousLibraryItem, state });
    }
    const revert = () => {
      if (previousLibraryItem) setLibraryItem(previousLibraryItem);
    };
    let result: MediaActionResult | null;
    try {
      result = await setMovieWatchedWithConfirmation(meta, next, {
        imdbId: detail?.imdbId,
        title: title || meta.name,
        onUnsafeProvider: next ? "skip" : "block",
      });
    } catch (cause) {
      revert();
      emitListToast(
        cause instanceof Error
          ? cause.message.split("\n").join(" · ")
          : t("The action could not be completed."),
        "error",
      );
      return;
    }
    if (!result) {
      revert();
      return;
    }
    if (
      !result.outcomes.some(
        (outcome) => outcome.provider === "Harbor" && outcome.status === "updated",
      )
    )
      revert();
    notifyTrackerStatusChanged();
    try {
      requireMediaActionSuccess(result);
    } catch (cause) {
      emitListToast(
        cause instanceof Error
          ? cause.message.split("\n").join(" · ")
          : t("The action could not be completed."),
        "error",
      );
    }
  };

  const localCwVer = useSyncExternalStore(subscribeLocalCw, localCwVersion, localCwVersion);
  useEffect(() => {
    if (!isNuvio) return;
    void reconcileNuvioWatched(undefined, { force: true });
    const onFocus = () => {
      if (document.visibilityState === "visible") {
        void reconcileNuvioWatched(undefined, { force: true });
      }
    };
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onFocus);
    return () => {
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onFocus);
    };
  }, [isNuvio, profileTick]);

  const upcoming = !loading && isTitleUpcoming(detail, meta);
  const currentFranchiseId = animeCanonicalId ?? meta.id;

  const lastPlay = useMemo(() => {
    if (episodeHint) return episodeHint;
    if (isAnime) return lastPlayedEpisode(meta.id);
    const candidates: Array<{ season: number; episode: number; t: number }> = [];
    const rawIds = [
      meta.id,
      detail?.imdbId ?? null,
      detail?.id != null ? String(detail.id) : null,
      detail?.id != null ? `tmdb:tv:${detail.id}` : null,
      detail?.id != null ? `tmdb:${detail.id}` : null,
    ].filter((x): x is string => !!x);
    const expandedIds = new Set<string>();
    for (const rid of rawIds) {
      expandedIds.add(rid);
      const clean = rid.replace(/^(series|movie|tmdb):/, "").replace(/^tv:/, "");
      if (clean) {
        expandedIds.add(clean);
        expandedIds.add(`tmdb:${clean}`);
        expandedIds.add(`series:${clean}`);
      }
    }
    const ids = Array.from(expandedIds);
    for (const id of ids) {
      const lc = localCwEntry(id);
      if (
        lc?.type === "series" &&
        typeof lc.season === "number" &&
        typeof lc.episode === "number" &&
        lc.season >= 1 &&
        lc.episode >= 1
      ) {
        candidates.push({ season: lc.season, episode: lc.episode, t: lc.t });
      }
      const lp = lastPlayedEpisode(id);
      if (lp && lp.season >= 1 && lp.episode >= 1) {
        candidates.push({ season: lp.season, episode: lp.episode, t: lp.t });
      }
    }
    const st = libraryItem?.state;
    if (libraryItem?.type === "series" && st && (st.timeOffset ?? 0) > 0) {
      const se = episodeFromVideoId(st.video_id);
      const season = st.season ?? se?.season;
      const episode = st.episode ?? se?.episode;
      if (
        typeof season === "number" &&
        typeof episode === "number" &&
        season >= 1 &&
        episode >= 1
      ) {
        const mt = Date.parse(libraryItem._mtime ?? st.lastWatched ?? "");
        candidates.push({ season, episode, t: Number.isFinite(mt) ? mt : 0 });
      }
    }
    if (
      nuvioEpisodeProgress &&
      typeof nuvioEpisodeProgress.season === "number" &&
      typeof nuvioEpisodeProgress.episode === "number" &&
      nuvioEpisodeProgress.season >= 1 &&
      nuvioEpisodeProgress.episode >= 1
    ) {
      candidates.push(nuvioEpisodeProgress);
    }

    const now = Date.now();
    const orderedVideos = (cinemetaFull?.videos ?? [])
      .map((v) => ({
        season: v.season ?? 1,
        episode: v.episode ?? v.number ?? 0,
        released: v.released ?? v.firstAired,
      }))
      .filter((v) => {
        if (v.season < 1 || v.episode < 1) return false;
        const at = v.released ? Date.parse(v.released) : NaN;
        // An announced but unreleased episode is not resumable yet.
        return !Number.isFinite(at) || at <= now;
      })
      .map(({ season, episode }) => ({ season, episode }))
      .sort((a, b) => a.season - b.season || a.episode - b.episode);
    const orderedFromDetail: Array<{ season: number; episode: number }> = [];
    // Counts are a fallback only when no video list exists; rebuilding from counts would bring back an unaired listed episode.
    const hasVideoMetadata = (cinemetaFull?.videos?.length ?? 0) > 0;
    if (!hasVideoMetadata && detail?.seasons) {
      for (const s of detail.seasons) {
        if (s.seasonNumber >= 1 && s.episodeCount) {
          for (let ep = 1; ep <= s.episodeCount; ep++) {
            orderedFromDetail.push({ season: s.seasonNumber, episode: ep });
          }
        }
      }
    }
    const allOrdered = orderedVideos.length > 0 ? orderedVideos : orderedFromDetail;

    const isWatched = (s: number, e: number): boolean => {
      const man = manualWatchedState(meta.id, s, e, ids);
      if (man !== undefined) return man;
      if (stremioWatched.has(`${s}:${e}`)) return true;
      for (const id of ids) {
        const entry = readResumeEntry(id, s, e);
        if (entry && entry.ms > 0 && typeof entry.pct === "number" && entry.pct >= 0.9) return true;
      }
      return false;
    };

    let highestWatchedIdx = -1;
    for (let i = 0; i < allOrdered.length; i++) {
      if (isWatched(allOrdered[i].season, allOrdered[i].episode)) {
        highestWatchedIdx = i;
      }
    }

    const eligible = candidates.filter((c) =>
      ids.every((id) => manualWatchedState(id, c.season, c.episode, ids) !== false),
    );

    if (eligible.length > 0) {
      eligible.sort((a, b) => b.t - a.t);
      const top = eligible[0];
      const topWatched = isWatched(top.season, top.episode);
      const topIdx = allOrdered.findIndex(
        (v) => v.season === top.season && v.episode === top.episode,
      );

      if (topWatched) {
        if (topIdx >= 0) {
          for (let i = topIdx + 1; i < allOrdered.length; i++) {
            if (!isWatched(allOrdered[i].season, allOrdered[i].episode)) {
              return allOrdered[i];
            }
          }
          return null;
        }
        return advancePastFinished(
          meta.id,
          { season: top.season, episode: top.episode },
          allOrdered,
          stremioWatched,
          isAnime,
        );
      }

      if (!topWatched) {
        if (topIdx >= 0) {
          return { season: top.season, episode: top.episode };
        }
        // If top does not exist in allOrdered, it could be an overflow episode (e.g. S1E8 when S1 only has 7 eps)
        const seasonEps = allOrdered.filter((v) => v.season === top.season);
        const maxEpInSeason = seasonEps.reduce((m, v) => Math.max(m, v.episode), 0);
        if (seasonEps.length > 0 && top.episode > maxEpInSeason) {
          const nextSeasonEp = allOrdered.find(
            (v) => v.season > top.season && !isWatched(v.season, v.episode),
          );
          if (nextSeasonEp) return nextSeasonEp;
          return null; // Series fully finished!
        }
        if (highestWatchedIdx >= 0 && highestWatchedIdx + 1 < allOrdered.length) {
          return allOrdered[highestWatchedIdx + 1];
        }
        // A stored checkpoint missing from the metadata list (an S01E11 hint) is not playable; fall through to the metadata-backed branches.
      }
    }

    if (highestWatchedIdx >= 0) {
      for (let i = highestWatchedIdx + 1; i < allOrdered.length; i++) {
        if (!isWatched(allOrdered[i].season, allOrdered[i].episode)) {
          return allOrdered[i];
        }
      }
      return null;
    }

    return null;
  }, [
    meta.id,
    detail?.imdbId,
    detail?.id,
    detail?.seasons,
    libraryItem,
    nuvioEpisodeProgress,
    isAnime,
    episodeHint,
    seriesWatchedVer,
    localCwVer,
    stremioWatched,
    cinemetaFull?.videos,
  ]);

  useEffect(() => {
    if (loading) return;
    let targetEp: PlayEpisode | undefined;
    if (isSeries) {
      if (isAnime) {
        targetEp = animePlayEpisode(animeEpisodes, lastPlay, idAnime, animeCanonicalId);
      } else {
        const lp = lastPlay || { season: 1, episode: 1 };
        targetEp = { season: lp.season, episode: lp.episode };
        const v = cinemetaFull?.videos?.find(
          (x) => x.season === lp.season && x.episode === lp.episode,
        );
        if (v) targetEp.imdbId = v.id;
      }
    }
    prefetchSegments(playMeta, targetEp);
  }, [
    loading,
    isSeries,
    isAnime,
    lastPlay,
    idAnime,
    animeCanonicalId,
    animeEpisodes,
    cinemetaFull?.videos,
    playMeta,
  ]);

  const episodeName = useCallback(
    (season: number, episode: number): string | undefined => {
      for (const videos of [playMeta.videos, cinemetaFull?.videos]) {
        const match = videos?.find(
          (v) => (v.season ?? 1) === season && (v.episode ?? v.number) === episode,
        );
        const name =
          specificEpisodeTitle(match?.name, episode) ?? specificEpisodeTitle(match?.title, episode);
        if (name) return name;
      }
      return undefined;
    },
    [playMeta.videos, cinemetaFull?.videos],
  );

  const trackPlaybackLaunch = useCallback(async (launch: () => Promise<void>) => {
    setPendingPlayRequests((pending) => pending + 1);
    try {
      await launch();
    } finally {
      setPendingPlayRequests((pending) => pending - 1);
    }
  }, []);

  const smartPlay = useCallback(
    async (forcePicker = false) => {
      if (inSession) claimHost(true);
      const opts = { autoPlay: !forcePicker && settings.instantPlay, resume: !forcePicker };
      const launch = async (episode: PlayEpisode | undefined) => {
        if (
          isSeries &&
          !isAnime &&
          episode &&
          !specificEpisodeTitle(episode.name, episode.episode)
        ) {
          const selected = episode;
          const known = episodeName(selected.season, selected.episode);
          const tmdbId = detail?.kind === "tv" ? Number(detail.id) : NaN;
          const fetched =
            !known && settings.tmdbKey && Number.isFinite(tmdbId)
              ? await tmdbSeasonEpisodes(settings.tmdbKey, tmdbId, selected.season).catch(() => [])
              : [];
          const matched = fetched.find((item) => item.episodeNumber === selected.episode);
          episode = {
            ...selected,
            name: known ?? specificEpisodeTitle(matched?.name, selected.episode),
            overview: selected.overview ?? matched?.overview,
          };
        }
        const stream = () => openPicker(playMeta, episode, opts);
        if (forcePicker) {
          stream();
          return;
        }
        const tmdbMatch = meta.id.match(/^tmdb:(?:movie|tv):(\d+)$/);
        const identity = {
          tmdbId: tmdbMatch ? Number(tmdbMatch[1]) : undefined,
          imdbId: detail?.imdbId ?? (meta.id.startsWith("tt") ? meta.id : undefined),
        };
        const connections = mediaServerConnections();
        const indexed = await mediaServerItems();
        const serverItems = matchingServerItems(
          indexed,
          identity,
          isSeries ? "series" : "movie",
          episode?.season,
          episode?.episode,
        );
        const serverCopies = serverPlayableCopies(serverItems, connections);
        const local = resolveLocalPlayVersions(playMeta, episode ?? null, detail?.imdbId);
        const decision = decidePlaybackSource(settings, local.length, serverCopies);
        if (decision.kind === "online") {
          stream();
          return;
        }
        if (decision.kind === "local" && local[0]) {
          openPlayer(localPlayerSrc(local[0], isAnime, episode));
          return;
        }
        const playServer = async (copy: (typeof serverCopies)[number]) => {
          const connection = connections.find((entry) => entry.id === copy.connectionId);
          const item = serverItems.find(
            (entry) => entry.connectionId === copy.connectionId && entry.id === copy.itemId,
          );
          if (!connection || !item) return;
          const src = await createMediaServerPlayerSrc({
            meta: playMeta,
            imdbId: identity.imdbId,
            episode,
            connection,
            item,
            versionId: copy.version.id,
          });
          openPlayer(src);
        };
        if (decision.kind === "home-server") {
          await playServer(decision.copy);
          return;
        }
        if (decision.kind === "chooser") {
          openLocalVersions({
            title: playMeta.name,
            poster: playMeta.poster,
            entries: local,
            onPlayLocal: (entry) => openPlayer(localPlayerSrc(entry, isAnime, episode)),
            serverCopies,
            onPlayServer: (copy) => trackPlaybackLaunch(() => playServer(copy)),
            onStream: stream,
          });
          return;
        }
      };
      if (!isSeries) {
        if (meta.type === "other" && cinemetaFull?.videos?.length) {
          const first = cinemetaFull.videos[0];
          await launch({
            season: first.season ?? 0,
            episode: first.episode ?? 1,
            name: first.name ?? first.title,
            videoId: first.id,
            still: first.thumbnail,
          });
          return;
        }
        await launch(undefined);
        return;
      }
      if (isAnime) {
        await launch(animePlayEpisode(animeEpisodes, lastPlay, idAnime, animeCanonicalId));
        return;
      }
      if (lastPlay) {
        await launch({
          season: lastPlay.season,
          episode: lastPlay.episode,
          name: episodeName(lastPlay.season, lastPlay.episode),
        });
        return;
      }
      if (isNuvio) {
        const progressItems = await pullWatchProgressFromNuvio().catch(() => []);
        const matches = progressItems.filter(
          (p) => p.content_id === meta.id || (detail?.imdbId && p.content_id === detail.imdbId),
        );
        matches.sort((a, b) => {
          const ta = a.updated_at ? Date.parse(a.updated_at) : 0;
          const tb = b.updated_at ? Date.parse(b.updated_at) : 0;
          return tb - ta;
        });
        const now = Date.now();
        const hasVideoMetadata = (cinemetaFull?.videos?.length ?? 0) > 0;
        const metadataEpisodes = (cinemetaFull?.videos ?? []).flatMap((video) => {
          const season = video.season ?? 0;
          const episode = video.episode ?? video.number ?? 0;
          if (season < 1 || episode < 1) return [];
          const releasedRaw = video.released ?? video.firstAired;
          const released = releasedRaw ? Date.parse(releasedRaw) : NaN;
          // An announced but unreleased episode is not playable yet.
          return Number.isFinite(released) && released > now ? [] : [{ season, episode }];
        });
        const coordsOf = (row: (typeof matches)[number]) =>
          typeof row.season === "number" &&
          typeof row.episode === "number" &&
          row.season >= 1 &&
          row.episode >= 1
            ? { season: row.season, episode: row.episode }
            : null;
        const isListed = (coords: { season: number; episode: number }) =>
          !hasVideoMetadata ||
          metadataEpisodes.some((e) => e.season === coords.season && e.episode === coords.episode);
        // A cloud row can hint at a missing episode: with metadata only a released listed episode plays, without it only a row the user started.
        let matched: (typeof matches)[number] | undefined;
        if (hasVideoMetadata) {
          matched = matches.find((row) => {
            const coords = coordsOf(row);
            return coords != null && isListed(coords) && (row.progress_seconds || 0) > 0;
          });
          matched ??= matches.find((row) => {
            const coords = coordsOf(row);
            return coords != null && isListed(coords);
          });
        } else {
          matched = matches.find((row) => {
            const coords = coordsOf(row);
            return coords != null && (row.progress_seconds || 0) > 0;
          });
        }
        let launchCoords = matched ? coordsOf(matched) : null;
        if (matched && launchCoords) {
          const dur = matched.duration_seconds || 1;
          const isFinished = matched.progress_seconds > dur * 0.9;
          if (isFinished) {
            // Only the real episode list proves another episode exists; without it only a later row the user started may stand in, never episode + 1.
            if (hasVideoMetadata) {
              const next = nextEpisodeAfter(metadataEpisodes, launchCoords);
              if (next) launchCoords = next;
            } else {
              const subsequent = matches.find((m) => {
                const coords = coordsOf(m);
                return (
                  coords != null &&
                  (coords.season > launchCoords!.season ||
                    (coords.season === launchCoords!.season &&
                      coords.episode > launchCoords!.episode)) &&
                  (m.progress_seconds || 0) > 0
                );
              });
              const next = subsequent ? coordsOf(subsequent) : null;
              if (next) launchCoords = next;
            }
          }
          await launch({
            season: launchCoords.season,
            episode: launchCoords.episode,
            name: episodeName(launchCoords.season, launchCoords.episode),
          });
          return;
        }
      }
      if (authKey) {
        const candidates: string[] = [];
        if (meta.id.startsWith("tt")) candidates.push(meta.id);
        if (detail?.imdbId?.startsWith("tt") && !candidates.includes(detail.imdbId)) {
          candidates.push(detail.imdbId);
        }
        if (!meta.id.startsWith("tt") && CLOUD_OK.test(meta.id)) candidates.push(meta.id);
        for (const cid of candidates) {
          const item = await libraryGetOne(authKey, cid).catch(() => null);
          const st = item?.state;
          if (st && (st.timeOffset ?? 0) > 0) {
            const se = episodeFromVideoId(st.video_id);
            const season = st.season ?? se?.season;
            const episode = st.episode ?? se?.episode;
            if (
              typeof season === "number" &&
              typeof episode === "number" &&
              season >= 1 &&
              episode >= 1
            ) {
              await launch({ season, episode, name: episodeName(season, episode) });
              return;
            }
          }
          if (item) break;
        }
      }
      // Last resort: the first released episode; a list with only future episodes has nothing playable, so air dates still apply.
      const releasedNow = Date.now();
      const firstReleased = (cinemetaFull?.videos ?? [])
        .map((video) => ({
          season: video.season ?? 0,
          episode: video.episode ?? video.number ?? 0,
          released: video.released ?? video.firstAired,
        }))
        .filter((video) => {
          if (video.season < 1 || video.episode < 1) return false;
          const at = video.released ? Date.parse(video.released) : NaN;
          return !Number.isFinite(at) || at <= releasedNow;
        })
        .sort((a, b) => a.season - b.season || a.episode - b.episode)[0];
      if (firstReleased) {
        await launch({
          season: firstReleased.season,
          episode: firstReleased.episode,
          name: episodeName(firstReleased.season, firstReleased.episode),
        });
        return;
      }
      if ((cinemetaFull?.videos?.length ?? 0) > 0) return;
      await launch({ season: 1, episode: 1, name: episodeName(1, 1) });
    },
    [
      isSeries,
      isAnime,
      idAnime,
      animeCanonicalId,
      animeEpisodes,
      lastPlay,
      openPicker,
      openPlayer,
      playMeta,
      settings.instantPlay,
      settings.playbackSourcePreference,
      settings.preferredMediaServerId,
      inSession,
      claimHost,
      authKey,
      meta.id,
      detail?.imdbId,
      episodeName,
      settings.tmdbKey,
      detail?.kind,
      detail?.id,
      trackPlaybackLaunch,
    ],
  );
  const animeResumeTarget =
    isAnime && lastPlay
      ? animePlayEpisode(animeEpisodes, lastPlay, idAnime, animeCanonicalId)
      : undefined;
  const smartPlayLabel =
    inSession && !liveContext
      ? t("Play Together")
      : isSeries && lastPlay
        ? t("Resume S{s}:E{e}", {
            s:
              (lastPlay as { displaySeason?: number }).displaySeason ??
              animeResumeTarget?.imdbSeason ??
              lastPlay.season,
            e: animeResumeTarget?.imdbEpisode ?? lastPlay.episode,
          })
        : !isSeries && startsInTheMiddle(readResumeEntry(meta.id), settings)
          ? t("Resume")
          : t("Play");

  const isDroppableSeries =
    !liveContext &&
    meta.type !== "movie" &&
    (isSeries || isAnime || meta.type === "series" || meta.type === "anime");
  const canDropTitle = useCanDropShow(
    isDroppableSeries
      ? {
          id: meta.id,
          type: isAnime ? "anime" : "series",
          imdbId: detail?.imdbId ?? (meta.id.startsWith("tt") ? meta.id : null),
          animeId: isAnime ? (animeCanonicalId ?? meta.id) : null,
        }
      : null,
  );
  const [dropConfirmOpen, setDropConfirmOpen] = useState(false);
  const handleDropTitle = async () => {
    const displayTitle = title || meta.name;
    const result = await dropContextTitle(
      {
        id: meta.id,
        type: isAnime ? "anime" : "series",
        name: displayTitle,
        poster: poster,
        imdbId: detail?.imdbId ?? (meta.id.startsWith("tt") ? meta.id : null),
        background: meta.background,
      },
      { animeId: isAnime ? (animeCanonicalId ?? meta.id) : null },
    );
    requireMediaActionSuccess(result);
    emitListToast(t("Dropped {title}", { title: displayTitle }));
  };

  const playOnTrigger = usePlayOnTrigger(() => ({
    meta,
    episode: lastPlay ? { season: lastPlay.season, episode: lastPlay.episode } : undefined,
  }));

  // The plugin's own line, as the pills read it: the navigation payload's copy when there is one,
  // otherwise the page's. Every resolution is its own pill, best first, and HDR rides with them.
  // The `Listing details` pill is gone: it carried the raw line, and the line is a fallback the user
  // asked not to see. Sizes live only in the tooltip now, which is the trade that removal makes.
  const listing = meta.listingExtras ?? cinemetaFull?.listingExtras;
  const listingResolutions = listing?.resolutions ?? [];
  const listingQuality = listing?.quality ?? [];

  const heroPills = (
    <>
      {year && (
        <Pill
          onClick={() => {
            const n = Number(String(year).slice(0, 4));
            if (Number.isFinite(n)) {
              openFilter({ kind: "year", mediaType: isSeries ? "tv" : "movie", value: n });
            }
          }}
        >
          {year}
        </Pill>
      )}
      {/* What the plugin wrote on its listing line, in full.
       *
       * A poster can only afford a couple of badges, so a listing naming six languages and four
       * qualities showed two of each and counted the rest. Here there is room for all of them: every
       * language, and every quality as its own pill, best first.
       *
       * Read from the navigation `meta` first, which is the object the poster's own strip read and
       * so the one known to carry these: this page never consulted it, and every merge between
       * fetched metas was preserving a field that was already in scope and never looked at. The
       * page's own copy is only a fallback, for the case where an item is opened by an id with no
       * navigation payload behind it.
       *
       * `pluginQuality` above is the provider's own quality field, which is a different thing from
       * what its line says, and both are worth having when they disagree. */}
      {listing?.languages.map((language) => (
        <Pill key={`lang:${language}`}>{language}</Pill>
      ))}
      {/* Every resolution the listing names, best first, then high dynamic range, then how the file
          was made. The `Listing details` pill is gone — the user asked for the readings rather than
          the raw line, which means the sizes and the provider's own tags now live only in the
          poster's tooltip. */}
      {listingResolutions.map((r) => (
        <Pill key={`resolution:${r}`}>{r}</Pill>
      ))}
      {/* High dynamic range, shown whenever the plugin said the file has any: there is room for it
          among the pills where there is none on the artwork, and it is not worth a setting of its
          own when saying nothing simply shows nothing. */}
      {listing?.hdr && <Pill>{listing.hdr}</Pill>}
      {listingQuality.map((q) => (
        <Pill key={`quality:${q}`}>{q}</Pill>
      ))}
      {capstanMeta?.contentRating && <Pill>{capstanMeta.contentRating}</Pill>}
      {inLocalLibrary && (
        <HoverTooltip label={t("In your local library")} side="top" align="center" arrow>
          <Pill>
            <LocalLibraryBrand className="h-[17px] w-[17px]" />
          </Pill>
        </HoverTooltip>
      )}
      {titleHomeServers.map((connection) => {
        const provider = mediaServerProviderName(connection.provider);
        return (
          <HoverTooltip
            key={connection.id}
            label={t("Available in {name}", { name: provider })}
            sublabel={connection.name !== provider ? connection.name : undefined}
            side="top"
            align="center"
            arrow
          >
            <Pill>
              <MediaServerBrand provider={connection.provider} name={connection.name} compact />
            </Pill>
          </HoverTooltip>
        );
      })}
      {meta.addonOrigin ? (
        <span className="flex items-center gap-2 rounded-full bg-canvas/80 py-1 ps-1.5 pe-3 text-[12.5px] font-medium text-ink-muted">
          {meta.addonOrigin.logo ? (
            <img
              src={meta.addonOrigin.logo}
              alt=""
              draggable={false}
              className="h-5 w-5 rounded-full object-cover"
            />
          ) : (
            <span className="flex h-5 w-5 items-center justify-center rounded-full bg-raised text-[10px] font-semibold text-ink">
              {meta.addonOrigin.name.charAt(0).toUpperCase()}
            </span>
          )}
          {meta.addonOrigin.name}
        </span>
      ) : (
        <div className="flex flex-wrap items-center gap-3">
          {genres.slice(0, 3).map((g) => {
            const map = isSeries ? TV_GENRES : MOVIE_GENRES;
            const id = map[g];
            return (
              <Pill
                key={g}
                onClick={
                  id
                    ? () =>
                        openFilter({
                          kind: "genre",
                          mediaType: isSeries ? "tv" : "movie",
                          name: g,
                          id,
                        })
                    : undefined
                }
              >
                {g}
              </Pill>
            );
          })}
        </div>
      )}
    </>
  );
  // What comes last stands last: the length and the ratings are looked up after the page is there,
  // and before the genres they pushed them aside while one was reading.
  const lateHeroPills = (
    <>
      {runtime && (
        <HoverTooltip
          label={t("Average time")}
          align="center"
          disabled={detail?.kind === "movie" || (!isSeries && !isAnime)}
          className="shrink-0"
        >
          <Pill
            onClick={() => {
              if (isSeries) {
                document
                  .querySelector("[data-episodes], [data-anime-episodes]")
                  ?.scrollIntoView({ behavior: "smooth", block: "start" });
                return;
              }
              const minutes = parseInt(String(runtime), 10);
              if (Number.isFinite(minutes)) {
                openFilter({ kind: "runtime", mediaType: "movie", value: minutes });
              }
            }}
          >
            {runtime}
          </Pill>
        </HoverTooltip>
      )}
      {!runtime && loading && <span aria-hidden className="w-[63px]" />}
      <HeroRatings
        rating={rating}
        isAnime={isAnime}
        scores={scores}
        mdblist={mdblist}
        imdbId={detail?.imdbId ?? (meta.id.startsWith("tt") ? meta.id : null)}
        mediaType={meta.type === "movie" ? "movie" : "show"}
        ratingChain={ratingChain}
        ratingSource={primaryRating.source}
        animeImdbRating={harborImdbRating}
        onOpenUrl={openUrl}
      />
      {heroAccolades}
    </>
  );

  const hasHeroProviders = isAnime ? streamers.length > 0 : watchProviders.length > 0;
  const hasHeroAside = !!(heroAwardsInline || hasHeroProviders);
  const stableSeasonSynopsis = !liveContext && !addonEpisodeList && isAnime && franchise.length > 1;
  const synopsisPending = !overview && !stableSeasonSynopsis && loading && !liveContext;
  const hasSynopsis = !!overview || stableSeasonSynopsis || synopsisPending;
  const heroGridColumns =
    hasSynopsis && hasHeroAside ? "xl:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]" : "";

  return (
    <main
      ref={scrollRef}
      className="harbor-detail-enter absolute inset-0 z-30 overflow-y-auto bg-canvas"
    >
      <section className="relative" data-scroll-anchor="detail-hero">
        <div
          data-tauri-drag-region
          data-tv-hero-zone
          data-detail-hero
          className="harbor-bleed-stremio relative h-[78vh] min-h-[640px] overflow-hidden"
        >
          {/* The artwork can take seconds. The poster that was just pressed is already here. */}
          {meta.poster && !isTvBuild() && (
            <img
              src={meta.poster}
              alt=""
              aria-hidden
              className="absolute inset-0 h-full w-full scale-110 object-cover opacity-50 blur-2xl"
            />
          )}
          {carouselOn ? (
            backdropPool.map((b, i) => (
              <img
                key={b}
                src={b}
                alt=""
                decoding="async"
                fetchPriority={i === 0 ? "high" : "low"}
                loading={i < 3 ? "eager" : "lazy"}
                className={`absolute inset-0 h-full w-full object-cover transition-opacity duration-[1200ms] ${i === backdropIdx ? "opacity-100" : "opacity-0"}`}
              />
            ))
          ) : backdrop ? (
            <HeroBackdrop
              key={meta.id}
              url={backdrop}
              fallbacks={backdropPool}
              fullQuality={settings.heroFullQuality}
            />
          ) : (
            <div className="absolute inset-0 animate-pulse bg-white/[0.02]" />
          )}
          {!playerOpen && settings.detailTrailerAutoplay && trailerCandidate && (
            <DetailHeroTrailer candidateIds={trailerCandidates} paused={backgroundTrailerPaused} />
          )}
          <div className="absolute inset-0 bg-gradient-to-t from-canvas via-canvas/55 via-45% to-transparent" />
          <div className="absolute inset-0 bg-gradient-to-r rtl:bg-gradient-to-l from-canvas/85 via-canvas/35 to-transparent" />

          <div data-detail-copy className="absolute inset-x-0 bottom-0 px-12 pb-14">
            <div
              ref={meta.type === "movie" && !liveContext ? movieContextRef : undefined}
              className={awardsInDescription ? "max-w-3xl" : undefined}
            >
              {tagline && !loading && !detectingAnime && (
                <p
                  data-detail-tagline
                  className={`mb-4 text-[14px] font-medium uppercase tracking-[0.2em] ${
                    awardsInDescription
                      ? "text-white/85 [text-shadow:0_1px_12px_rgba(0,0,0,0.7)]"
                      : "max-w-3xl text-ink-subtle"
                  }`}
                >
                  {tagline}
                </p>
              )}
              <TitlePlate title={title} logo={logo} />
              {import.meta.env.DEV && settings.metadataSourceLabels && !loading && (
                <div className="mt-3 flex flex-wrap gap-1.5">
                  {(
                    [
                      ["Title", sourceText.sourceNames?.title],
                      ["Description", sourceText.sourceNames?.description],
                      ["Poster", sourceText.sourceNames?.poster],
                      ["Backdrop", sourceText.sourceNames?.backdrop],
                      ["Logo", sourceText.sourceNames?.logo],
                      ["Season posters", sourceText.sourceNames?.seasonPosters],
                      ["Season synopsis", seasonSynopsisSource],
                      ["Episodes", episodeSource?.sourceName],
                      ["Cast", sourceText.sourceNames?.cast],
                      ["Trailers", sourceText.sourceNames?.trailers],
                    ] as Array<[string, string | undefined]>
                  ).flatMap(([label, source]) =>
                    source ? (
                      <span
                        key={label}
                        className="rounded border border-white/15 bg-black/35 px-1.5 py-1 text-[10px] font-medium text-white/75 backdrop-blur"
                      >
                        {label}: <span className="text-white">{source}</span>
                      </span>
                    ) : (
                      []
                    ),
                  )}
                </div>
              )}
              {awardsInDescription ? (
                <div className="mt-6 flex flex-wrap items-center gap-3 text-[13px] font-medium text-ink-muted">
                  {heroPills}
                  {lateHeroPills}
                </div>
              ) : (
                <HeroPillRow
                  late={lateHeroPills}
                  awards={
                    (heroAwardsCorner || mangaAwardCorner) && (
                      <>
                        {mangaAwardCorner}
                        {heroAwardsCorner}
                      </>
                    )
                  }
                >
                  {heroPills}
                </HeroPillRow>
              )}
              <MovieReleaseCountdowns detail={detail} />
              <div
                data-harbor-hero-actions
                ref={actionRowRef}
                className={`mt-9 flex ${awardsInDescription ? "" : "w-full max-w-full "}items-center gap-3 [&>*]:shrink-0`}
              >
                {upcoming ? (
                  <UpcomingCta detail={detail} onTry={() => trackPlaybackLaunch(smartPlay)} />
                ) : (
                  <PlayModeHint>
                    <button
                      {...playOnTrigger}
                      data-tv-initial-focus
                      onClick={() => trackPlaybackLaunch(smartPlay)}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        void trackPlaybackLaunch(() => smartPlay(true));
                      }}
                      className="flex h-12 items-center gap-2.5 rounded-full bg-ink px-7 text-[15px] font-semibold text-canvas transition-all duration-300 hover:scale-[1.03] active:scale-[0.98]"
                    >
                      <Play size={18} fill="currentColor" />
                      <span
                        key={smartPlayLabel}
                        className="inline-block transition-all duration-200 animate-in fade-in slide-in-from-bottom-1"
                      >
                        {smartPlayLabel}
                      </span>
                    </button>
                  </PlayModeHint>
                )}
                <LibraryActionButton
                  input={{
                    id: meta.id,
                    type: meta.type,
                    name: title || meta.name,
                    poster: poster,
                    imdbId: detail?.imdbId,
                    background: meta.background,
                    logo: ownLogo || meta.logo,
                    description: meta.description,
                    releaseInfo: meta.releaseInfo,
                    imdbRating: meta.imdbRating,
                    genres: meta.genres,
                    posterShape:
                      ((meta as unknown as Record<string, unknown>).posterShape as
                        | "POSTER"
                        | "SQUARE"
                        | "LANDSCAPE") || "POSTER",
                    animeId: isAnime ? (animeCanonicalId ?? meta.id) : null,
                  }}
                  inWatchlist={inWatchlist}
                  canDrop={canDropTitle}
                  onDrop={() => setDropConfirmOpen(true)}
                  syncLabel={
                    isNuvio
                      ? t("Synced to Nuvio Cloud")
                      : traktConnected
                        ? t("Synced to Trakt")
                        : t("Saved locally. Connect Trakt in Settings to sync.")
                  }
                />
                {actionStage < 2 && animeIdentity && animeTrackerId && (
                  <AddToAnilistButton
                    key={`anilist:${animeTrackerId}`}
                    harborId={animeTrackerId}
                    title={title || meta.name}
                  />
                )}
                {actionStage < 2 && animeIdentity && animeTrackerId && (
                  <AddToMalButton
                    key={`mal:${animeTrackerId}`}
                    harborId={animeTrackerId}
                    title={title || meta.name}
                  />
                )}
                {actionStage < 2 && listTrackerId && (
                  <AddToSimklButton
                    key={`simkl:${listTrackerId}`}
                    harborId={listTrackerId}
                    title={title || meta.name}
                    type={meta.type === "movie" ? "movie" : "series"}
                  />
                )}
                {actionStage < 2 && listTrackerId && (
                  <AddToPmdbButton
                    key={`pmdb:${listTrackerId}`}
                    harborId={listTrackerId}
                    title={title || meta.name}
                    type={meta.type === "movie" ? "movie" : "series"}
                  />
                )}
                {!liveContext && (
                  <RateButton
                    target={ratingTarget(
                      {
                        id: meta.id,
                        name: title || meta.name,
                        poster: poster,
                      },
                      isAnime ? "anime" : isSeries ? "series" : "movie",
                    )}
                  />
                )}
                {actionStage >= 1 ? (
                  <HeroActionOverflow
                    meta={meta}
                    isFav={isFav}
                    onToggleFavorite={() =>
                      toggleFavorite({
                        id: meta.id,
                        type: meta.type,
                        name: title || meta.name,
                        poster: poster,
                      })
                    }
                    hasTrailer={!!trailerCandidate}
                    onTrailer={openHeroTrailer}
                    canDownload={meta.type === "movie"}
                    showWatched={settings.showWatchedButton && meta.type === "movie"}
                    watchedMark={watchedMark}
                    onWatched={markThisMovieWatched}
                    showSync={actionStage >= 2}
                    listItem={listSeed}
                    simkl={
                      listTrackerId
                        ? {
                            harborId: listTrackerId,
                            type: meta.type === "movie" ? "movie" : "series",
                          }
                        : null
                    }
                    anilist={isAnime && animeTrackerId ? { harborId: animeTrackerId } : null}
                    mal={animeIdentity && animeTrackerId ? { harborId: animeTrackerId } : null}
                    pmdb={
                      listTrackerId
                        ? {
                            harborId: listTrackerId,
                            type: meta.type === "movie" ? "movie" : "series",
                          }
                        : null
                    }
                  />
                ) : (
                  <>
                    <HoverTooltip
                      label={isFav ? t("Favorited") : t("Add to favorites")}
                      align="center"
                      className="shrink-0"
                    >
                      <button
                        type="button"
                        onClick={() =>
                          toggleFavorite({
                            id: meta.id,
                            type: meta.type,
                            name: title || meta.name,
                            poster: poster,
                          })
                        }
                        aria-label={isFav ? t("Remove from favorites") : t("Add to favorites")}
                        className={`group flex h-12 w-12 items-center justify-center rounded-full transition-[transform,background-color] duration-200 active:scale-[0.94] ${
                          isFav
                            ? "bg-accent/20 text-accent hover:bg-accent/22"
                            : "bg-canvas/80 text-ink hover:bg-canvas/95"
                        }`}
                      >
                        <PopIcon
                          active={isFav}
                          activeIcon={<UiIcon name="unfavorite" className="h-5 w-5" />}
                          inactiveIcon={<UiIcon name="favorite" className="h-5 w-5" />}
                        />
                      </button>
                    </HoverTooltip>
                    <HoverTooltip
                      label={t("Add to list")}
                      align="center"
                      disabled={addToListOpen}
                      className="shrink-0"
                    >
                      <button
                        ref={addToListRef}
                        type="button"
                        onClick={() => setAddToListOpen((v) => !v)}
                        aria-label={t("Add to list")}
                        className="group flex h-12 w-12 items-center justify-center rounded-full bg-canvas/80 text-ink transition-[transform,background-color] duration-200 hover:bg-canvas/95 active:scale-[0.94]"
                      >
                        <UiIcon name="list" className="h-5 w-5" />
                      </button>
                    </HoverTooltip>
                    <AddToListMenu
                      item={listSeed}
                      anchorRef={addToListRef}
                      open={addToListOpen}
                      onClose={() => setAddToListOpen(false)}
                    />
                    {settings.showWatchedButton && meta.type === "movie" && (
                      <HoverTooltip
                        label={watchedMark ? t("Marked watched") : t("Mark watched")}
                        align="center"
                        className="shrink-0"
                      >
                        <button
                          type="button"
                          onClick={markThisMovieWatched}
                          aria-label={t("Mark watched")}
                          className={`group flex h-12 w-12 items-center justify-center rounded-full transition-[transform,background-color] duration-200 active:scale-[0.94] ${
                            watchedMark
                              ? "bg-accent/20 text-accent"
                              : "bg-canvas/80 text-ink hover:bg-canvas/95"
                          }`}
                        >
                          <PopIcon
                            active={watchedMark}
                            activeIcon={<UiIcon name="mark-unwatched" className="h-5 w-5" />}
                            inactiveIcon={<UiIcon name="mark-watched" className="h-5 w-5" />}
                          />
                        </button>
                      </HoverTooltip>
                    )}
                    {trailerCandidate && (
                      <HoverTooltip label={t("Watch trailer")} align="center" className="shrink-0">
                        <button
                          type="button"
                          onClick={openHeroTrailer}
                          onPointerEnter={prefetchTrailer}
                          onFocus={prefetchTrailer}
                          aria-label={t("Watch trailer")}
                          className="group flex h-12 w-12 items-center justify-center rounded-full bg-canvas/80 text-ink transition-[transform,background-color] duration-200 hover:bg-canvas/95 active:scale-[0.94]"
                        >
                          <UiIcon name="trailer" className="h-5 w-5" />
                        </button>
                      </HoverTooltip>
                    )}
                    {meta.type === "movie" && <EpisodeDownloadButton meta={meta} variant="bar" />}
                  </>
                )}
                {(meta.type === "series" || isAnime) && (
                  <ReminderButton
                    id={meta.id}
                    type="series"
                    name={title || meta.name}
                    poster={poster}
                  />
                )}
                {!liveContext && (
                  <button
                    type="button"
                    onClick={() =>
                      requestShareToDm({
                        type: "title",
                        mediaType:
                          meta.type === "movie"
                            ? "movie"
                            : isAnime || meta.type === "anime"
                              ? "anime"
                              : "series",
                        id: meta.id,
                        title: title || meta.name,
                        poster: poster || undefined,
                      })
                    }
                    title={t("Send to a friend")}
                    aria-label={t("Send to a friend")}
                    className="flex h-12 items-center gap-2 rounded-full bg-canvas/80 px-5 text-[14px] font-medium text-ink-muted transition-colors hover:bg-canvas/95 hover:text-ink"
                  >
                    <Send size={16} /> {t("Send to a friend")}
                  </button>
                )}
                {liveContext && (
                  <button
                    type="button"
                    onClick={promoteMetaToRoot}
                    className="flex h-12 items-center gap-2 rounded-full bg-canvas/80 px-5 text-[14px] font-medium text-ink-muted transition-colors hover:bg-canvas/95 hover:text-ink"
                  >
                    {meta.type === "series" || meta.type === "tv"
                      ? t("Open in TV Shows")
                      : meta.type === "anime"
                        ? t("Open in Anime")
                        : t("Open in Movies")}
                  </button>
                )}
                {!liveContext && (
                  <TitleReviewsEntry
                    className="ms-auto"
                    target={ratingTarget(
                      { id: meta.id, name: title || meta.name, poster: poster },
                      isAnime ? "anime" : isSeries ? "series" : "movie",
                    )}
                  />
                )}
              </div>
              {!upcoming && <PlayModeTip />}
            </div>
          </div>
        </div>
      </section>

      <div {...contentDrag} data-detail-content className="flex flex-col gap-16 px-12 pb-24 pt-14">
        {(hasSynopsis || hasHeroAside) && (
          <div
            data-scroll-anchor="detail-overview"
            className={`grid min-w-0 grid-cols-1 items-start gap-8 xl:gap-10 ${heroGridColumns}`}
          >
            {synopsisPending ? (
              <SynopsisSkeleton />
            ) : (
              hasSynopsis && <Synopsis text={overview ?? ""} stableHeight={stableSeasonSynopsis} />
            )}
            {hasHeroAside && (
              <div className="flex min-w-0 flex-col gap-6">
                {isAnime && streamers.length > 0 && <StreamingLinks streamers={streamers} />}
                {!isAnime && watchProviders.length > 0 && <WatchOn providers={watchProviders} />}
                {heroAwardsInline}
              </div>
            )}
          </div>
        )}
        {loading &&
          !(isAnime && animeEpisodes.length > 1) &&
          (meta.type === "series" || isAnime) &&
          (meta.type === "movie" || /^(MOVIE|OVA|SPECIAL|MUSIC)$/i.test(meta.animeFormat ?? "") ? (
            <MovieEntrySkeleton />
          ) : (
            <EpisodeGridSkeleton />
          ))}

        {!liveContext &&
          !addonEpisodeList &&
          isAnime &&
          (animeEpisodes.length > 1 || franchise.length > 1) && (
            <FadeInUp>
              <AnimeEpisodes
                meta={playMeta}
                pageActive={active}
                episodes={animeEpisodes}
                franchise={franchise}
                currentId={currentFranchiseId}
                scrollRef={scrollRef}
                trackId={animeCanonicalId ?? undefined}
                episodeHint={episodeHint}
                imdbId={
                  detail?.imdbId ??
                  animeEpisodes.find((e) => e.imdbId)?.imdbId ??
                  (meta.id.startsWith("tt") ? meta.id : null)
                }
                onSeasonArt={handleSeasonArt}
                onCanonicalEntry={onSeasonCanonicalEntry}
                onSeasonPosters={handleSeasonPosters}
                localizedOverview={localizedAnimeOverview}
                seasonOverviews={detail?.seasonOverviews}
                tmdbTvId={detail?.tmdbTvId}
                tmdbSeasons={detail?.seasons}
                seasonPosters={sourceText.seasonPosters ?? detail?.seasonPosters}
                onHeatmapRatings={onAnimeHeatmapRatings}
                heatmapJump={heatmapJump}
              />
            </FadeInUp>
          )}

        {!liveContext &&
          !loading &&
          !addonEpisodeList &&
          animeUnavailable === meta.id &&
          animeEpisodes.length === 0 &&
          franchise.length <= 1 &&
          (isAnime || !tmdbEpisodeList) &&
          meta.type !== "movie" &&
          meta.animeFormat?.toLowerCase() !== "movie" && (
            <div className="flex items-center gap-4 rounded-xl bg-elevated/50 p-5" role="status">
              <p className="text-sm text-ink-muted">{t("Episode information is unavailable")}</p>
              <button
                type="button"
                className="rounded-full bg-ink px-4 py-2 text-sm font-medium text-canvas"
                onClick={() => {
                  failedKitsu.current = null;
                  setAnimeRetry((prev) => ({
                    id: meta.id,
                    attempt: prev.id === meta.id ? prev.attempt + 1 : 1,
                  }));
                }}
              >
                {t("Retry")}
              </button>
            </div>
          )}

        {!liveContext && tmdbEpisodeList && !isAnime && isSeries && (
          <FadeInUp>
            <SeriesEpisodes
              meta={playMeta}
              pageActive={active}
              tvId={episodeListTvId}
              imdbId={episodeListImdbId}
              seasons={episodeSeasons}
              seasonPosters={sourceText.seasonPosters ?? episodeListDetail?.seasonPosters}
              lastEpisodeAir={episodeListDetail?.lastEpisodeAir}
              scrollRef={scrollRef}
              cinemetaVideos={episodeVideos}
              stremioWatched={stremioWatched}
              resumeSeason={lastPlay?.season}
              resumeEpisode={lastPlay?.episode}
              seasonOverviewsBySource={sourceText.seasonOverviewsBySource}
              synopsisOrder={sourceText.chains?.seasonSynopsis}
              onSeasonPosters={handleSeasonPosters}
              orderProviderOverride={
                episodeSource?.kind === "tvdb"
                  ? "tvdb"
                  : episodeSource?.kind === "tmdb"
                    ? "tmdb"
                    : undefined
              }
              heatmapJump={heatmapJump}
            />
          </FadeInUp>
        )}

        {!liveContext &&
          !loading &&
          !tmdbEpisodeList &&
          (!isAnime || addonEpisodeList) &&
          (isSeries ||
            (addonNative &&
              (meta.type === "anime" ||
                meta.type === "channel" ||
                meta.type === "tv" ||
                meta.type === "other"))) &&
          episodeVideos &&
          (addonNative ? episodeVideos.length > 0 : hasNumberedEpisodes(episodeVideos)) && (
            <FadeInUp>
              <CinemetaEpisodes
                meta={playMeta}
                pageActive={active}
                runtime={runtime}
                tmdbTvId={
                  detail?.tmdbTvId ??
                  (detail?.kind === "tv" && detail.id > 0 ? detail.id : undefined)
                }
                seasonPosters={sourceText.seasonPosters ?? detail?.seasonPosters}
                seasonBackdrops={detail?.seasonBackdrops}
                seasons={detail?.seasons}
                seasonOverviewsBySource={sourceText.seasonOverviewsBySource}
                synopsisOrder={sourceText.chains?.seasonSynopsis}
                onSeasonSynopsisSource={setSeasonSynopsisSource}
                onSeasonPosters={handleSeasonPosters}
                imdbId={detail?.imdbId ?? (meta.id.startsWith("tt") ? meta.id : null)}
                heatmapJump={heatmapJump}
                videos={episodeVideos}
                stremioWatched={stremioWatched}
                resumeSeason={lastPlay?.season}
                resumeEpisode={lastPlay?.episode}
                scrollRef={scrollRef}
              />
            </FadeInUp>
          )}

        {(() => {
          const railSections: DetailSection[] = [];
          if (isAnime && nextAiring) {
            railSections.push({
              key: "animeAiring",
              label: t("Airing"),
              minHeight: 90,
              node: (
                <AnimeAiringBanner
                  nextAiring={nextAiring}
                  reminderSeed={{
                    id: meta.id,
                    name: title || meta.name,
                    poster: poster,
                  }}
                />
              ),
            });
          }
          if (
            detail &&
            (detail.directors.length > 0 || detail.creators.length > 0 || detail.writers.length > 0)
          ) {
            railSections.push({
              key: "crew",
              label: t("Crew"),
              minHeight: 160,
              node: (
                <div className="grid grid-cols-1 gap-x-12 gap-y-6 pb-12 sm:grid-cols-2 lg:grid-cols-3">
                  {detail.directors.length > 0 && (
                    <Credit
                      label={detail.directors.length === 1 ? t("Director") : t("Directors")}
                      people={detail.directors}
                    />
                  )}
                  {detail.creators.length > 0 && (
                    <Credit
                      label={detail.creators.length === 1 ? t("Creator") : t("Creators")}
                      people={detail.creators}
                    />
                  )}
                  {detail.writers.length > 0 && (
                    <Credit
                      label={detail.writers.length === 1 ? t("Writer") : t("Writers")}
                      people={detail.writers.slice(0, 6)}
                    />
                  )}
                  {detail.producers.length > 0 && (
                    <Credit label={t("Producers")} people={detail.producers.slice(0, 6)} />
                  )}
                  {detail.cinematography.length > 0 && (
                    <Credit label={t("Cinematography")} people={detail.cinematography} />
                  )}
                  {detail.composer.length > 0 && (
                    <Credit label={t("Music")} people={detail.composer} />
                  )}
                  {detail.editor.length > 0 && (
                    <Credit
                      label={detail.editor.length === 1 ? t("Editor") : t("Editors")}
                      people={detail.editor}
                    />
                  )}
                  <SharedCrewLine films={sharedCrewFilms} />
                </div>
              ),
            });
          }
          if (detailCast.length > 0) {
            railSections.push({
              key: "cast",
              label: t("Cast"),
              minHeight: 240,
              node: <DetailCastRail cast={detailCast} scrollKey={`meta:${meta.id}:cast`} />,
            });
          }
          if (capstanMeta && capstanMeta.cast.length > 0 && detailCast.length === 0) {
            railSections.push({
              key: "cast",
              label: t("Cast"),
              minHeight: 240,
              node: (
                <DetailProviderCastRail
                  cast={capstanMeta.cast}
                  scrollKey={`meta:${meta.id}:cast`}
                />
              ),
            });
          }
          if (isAnime && animeCharacters.length > 0) {
            railSections.push({
              key: "animeCharacters",
              label: t("Characters"),
              minHeight: 240,
              node: (
                <DetailCharacterRail
                  characters={animeCharacters}
                  scrollKey={`meta:${meta.id}:characters`}
                />
              ),
            });
          }

          // Always register this rail so a hidden section remains restorable even when
          // the title has no IMDb ID yet. ContentRails only mounts visible rails.
          railSections.push({
            key: "parentsGuide",
            label: t("Content Advisory"),
            minHeight: 60,
            node: (
              <ParentsGuidePanel
                meta={meta}
                imdbId={(meta.id.startsWith("tt") ? meta.id : null) ?? detail?.imdbId ?? null}
              />
            ),
          });
          if (detail?.collection) {
            railSections.push({
              key: "collection",
              label: t("Collection"),
              node: <CollectionRow collection={detail.collection} currentId={meta.id} />,
            });
          }
          if (filmDiscovery) {
            railSections.push({
              key: "moreLikeThis",
              label: t("More Like This"),
              eager: settings.filmAuto,
              node: (
                <FilmDiscovery
                  key={JSON.stringify([
                    activeProfileId(),
                    meta.type,
                    meta.id,
                    settings.filmProvider,
                    settings.filmProvider === "gemini"
                      ? settings.filmGeminiModel
                      : settings.filmModel,
                    settings.filmAuto,
                  ])}
                  active={active && !detectingAnime}
                  seed={meta}
                  imdb={detail?.imdbId}
                  items={
                    reasonedRecommendations.length
                      ? reasonedRecommendations
                      : (capstanMeta?.recommendations ?? [])
                  }
                  reasons={graphReasons}
                />
              ),
            });
          } else if (reasonedRecommendations.length > 0) {
            railSections.push({
              key: "moreLikeThis",
              label: t("More Like This"),
              node: (
                <DetailRecommendationRail
                  title={t("More Like This")}
                  scrollKey={`meta:${meta.id}:more`}
                  items={reasonedRecommendations}
                  reasons={graphReasons}
                />
              ),
            });
          }
          if (
            !filmDiscovery &&
            capstanMeta &&
            capstanMeta.recommendations.length > 0 &&
            reasonedRecommendations.length === 0
          ) {
            railSections.push({
              key: "moreLikeThis",
              label: t("More Like This"),
              node: (
                <DetailRecommendationRail
                  title={t("More Like This")}
                  scrollKey={`meta:${meta.id}:more`}
                  items={capstanMeta.recommendations}
                />
              ),
            });
          }
          if (reasonedSimilar.length > 0) {
            railSections.push({
              key: "similar",
              label: t("You Might Also Like"),
              node: (
                <DetailRecommendationRail
                  title={t("You Might Also Like")}
                  scrollKey={`meta:${meta.id}:similar`}
                  items={reasonedSimilar}
                  reasons={graphReasons}
                />
              ),
            });
          }
          if (isAnime && anilistExtra && anilistExtra.relatedAnime.length > 0) {
            railSections.push({
              key: "animeRelated",
              label: t("Related Anime"),
              minHeight: 240,
              node: (
                <AnimeRelatedRail
                  title={t("Related Anime")}
                  nodes={anilistExtra.relatedAnime}
                  onOpen={(node) =>
                    openMeta({
                      id: `anilist:${node.anilistId}`,
                      type: node.format === "Movie" ? "movie" : "series",
                      name: node.title,
                      poster: node.poster,
                    })
                  }
                />
              ),
            });
          }
          if (isAnime && anilistExtra && anilistExtra.adaptations.length > 0) {
            railSections.push({
              key: "animeAdaptations",
              label: t("Adaptations"),
              minHeight: 240,
              node: (
                <AnimeRelatedRail
                  title={t("Adaptations")}
                  nodes={anilistExtra.adaptations}
                  badgeCollections
                  onOpen={async (node) => {
                    const { searchManga } = await import("@/lib/manga/api");
                    const found = (await searchManga(node.title, 0))[0];
                    openManga(found?.id);
                  }}
                />
              ),
            });
          }
          if (detail) {
            railSections.push({
              key: "mediaGallery",
              label: t("Media"),
              minHeight: 210,
              node: (
                <MediaGallery
                  detail={detail}
                  trailerCandidates={trailerCandidates}
                  title={title}
                  metaId={meta.id}
                  onPlayTrailer={openGalleryTrailer}
                />
              ),
            });
          }
          if (isAnime || stickyAwardName.current) {
            railSections.push({
              key: "animeAwards",
              label: t("Awards"),
              minHeight: 160,
              node: (
                <AnimeAwardsBlock
                  name={
                    animeAwardLookupName(releaseYearNum, title, meta.name, detail?.title) ??
                    stickyAwardName.current ??
                    title
                  }
                  year={releaseYearNum}
                />
              ),
            });
          }
          if (detail && awards) {
            railSections.push({
              key: "awards",
              label: t("Awards & Recognition"),
              minHeight: 200,
              node: (
                <AwardsBlock
                  awards={awards}
                  imdbId={detail.imdbId ?? (meta.id.startsWith("tt") ? meta.id : null)}
                  kind={isSeries ? "series" : "movie"}
                />
              ),
            });
          }
          if (
            isAnime &&
            anilistExtra &&
            (anilistExtra.nativeTitle ||
              anilistExtra.synonyms.length > 0 ||
              (anilistExtra.englishTitle &&
                anilistExtra.englishTitle.toLowerCase() !== title.toLowerCase()) ||
              (anilistExtra.romajiTitle &&
                anilistExtra.romajiTitle.toLowerCase() !== title.toLowerCase()))
          ) {
            railSections.push({
              key: "animeTitles",
              label: t("Titles"),
              minHeight: 120,
              node: <AnimeTitlesBlock details={anilistExtra} primaryTitle={title} />,
            });
          }
          if (detail) {
            railSections.push({
              key: "info",
              label: t("Information"),
              minHeight: 200,
              node: <InfoBlock detail={detail} isAnime={isAnime} />,
            });
          }
          if (isAnime && anilistExtra && anilistExtra.statusDistribution.length > 0) {
            railSections.push({
              key: "animeStats",
              label: t("Statistics"),
              minHeight: 200,
              node: <AnimeStatsDonut slices={anilistExtra.statusDistribution} />,
            });
          }
          if (!isAnime && settings.showTraktComments === true) {
            railSections.push({
              key: "traktComments",
              label: t("Comments"),
              minHeight: 120,
              node: <TraktComments resolution={traktResolution} />,
            });
          }
          if (isAnime && settings.showAnilistComments === true) {
            railSections.push({
              key: "anilistComments",
              label: t("AniList Comments"),
              minHeight: 120,
              node: <AnilistComments harborId={animeCanonicalId ?? meta.id} />,
            });
          }
          if (!isAnime && settings.letterboxd.enabled && meta.type !== "series") {
            railSections.push({
              key: "letterboxdReviews",
              label: t("Letterboxd Reviews"),
              minHeight: 120,
              node: (
                <LetterboxdReviews
                  meta={meta}
                  imdbId={detail?.imdbId ?? (meta.id.startsWith("tt") ? meta.id : null)}
                />
              ),
            });
          }
          if (isSeries || isAnime) {
            railSections.push({
              key: "episodeHeatmap",
              label: t("Episode Heatmap"),
              minHeight: 180,
              node: (
                <EpisodeHeatmap
                  ratings={heatmapRatings}
                  imdbId={heatmapImdbId}
                  showTitle={title || meta.name}
                  episodeInfo={heatmapEpisodeInfo}
                  watchedComplete={heatmapWatchedComplete}
                  watchedEpisodes={heatmapWatchedEpisodes}
                  tmdbKey={isAnime ? undefined : settings.tmdbKey}
                  tvId={isAnime ? undefined : episodeListTvId}
                  runtimeScope={meta.id}
                  useTmdbRuntime={
                    !isAnime &&
                    episodeSource?.kind !== "tvdb" &&
                    (settings.episodeOrderProvider === "tmdb" || !settings.tvdbKey)
                  }
                  onScrollToEpisode={jumpToHeatmapEpisode}
                />
              ),
            });
          }

          if (railSections.length === 0) return null;
          return <DetailLayoutEditor sections={railSections} />;
        })()}

        {!loading && !detail && !cinemetaFull && !isAnime && !addonNative && !settings.tmdbKey && (
          <div className="rounded-2xl bg-canvas/50 px-6 py-12 text-center text-[14px] text-ink-muted">
            {t("Add a TMDB key in Settings to see cast, related titles, and trailers here.")}
          </div>
        )}
      </div>
      <BackToTop scrollRef={scrollRef} />
      {manualTrailerId && (
        <TrailerOverlay
          id={manualTrailerId}
          candidateIds={manualTrailer?.kind === "hero" ? trailerCandidates : undefined}
          title={title}
          logo={logo}
          onClose={() => setManualTrailer(null)}
        />
      )}
      {dropConfirmOpen && (
        <DropShowConfirmModal
          title={title || meta.name}
          onClose={() => setDropConfirmOpen(false)}
          onConfirm={handleDropTitle}
        />
      )}
    </main>
  );
}
