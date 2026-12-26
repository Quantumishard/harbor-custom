import { franchiseDedupKey } from "@/lib/providers/jikan";
import { franchiseRootSync } from "@/lib/providers/anime-franchise-root";
import { isMobilePhoneLayout, isTvBuild } from "@/lib/platform";
import { libraryGroupHomeRows } from "@/lib/library-groups";
import {
  createContext,
  memo,
  startTransition,
  useContext,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { BackToTop } from "@/components/back-to-top";
import { HeroCarousel, type Slide } from "@/components/hero-carousel";
import { Profiled } from "@/components/profiled";
import { isProfilerRunning, recordRender } from "@/lib/memory-profiler";
import { CollectionsRow } from "@/components/collections-row";
import { TmdbNudge, useTmdbNudgeShown } from "@/components/nudge";
import { FloatingPageActions } from "@/components/floating-page-actions";
import { Row, ScrollRootContext } from "@/components/row";
import {
  applyHomeRowCustomization,
  effectiveOrder,
  leadWithUnplacedRows,
  resetHomeRows,
  COLLECTIONS_ROW,
  pinnedSpot,
  STREAMING_ROW,
  TOP10_ROW,
  type PinnedSpot,
  type HomeRowCustomization,
} from "@/lib/home-customization";
import { useCustomLists } from "@/lib/custom-lists";
import { useCollectionRowsForPage } from "@/lib/page-collection-rows";
import { useHideAnimeRows, useHideAnimeSlides } from "@/lib/anime-hide";
import { TopRankCard } from "@/components/top-rank-card";
import { HARBOR_CHART_MIN, HarborRankCard } from "@/themes/harbor/harbor-rank-card";
import { useHarborRows } from "@/themes/harbor/use-harbor-rows";
import { setTop10Metas } from "@/lib/top10-set";
import { fetchHeroFeed } from "@/lib/feed/hero-pool";
import { subscribeInstalledAddons } from "@/lib/addon-store";
import { hasTmdbProviderAddon, loadAddonRows, cachedUserAddons, type AddonRow } from "@/lib/addons";
import { PAUSES_MS } from "@/lib/recent-failures";
import { isAnimeRow } from "@/views/anime";
import { buildArabicHomeRows } from "@/lib/arabic/home-rows";
import { buildRussianHomeRows } from "@/lib/russian/home-rows";
import { resolveAddonOrigin } from "@/lib/nuvio/nuvio-addon-registry";
import { isNuvioProviderActive, resolveNuvioProfileIndex } from "@/lib/nuvio/nuvio-sync";
import { isNuvioSignedIn } from "@/lib/nuvio/nuvio-client";
import { useAuth } from "@/lib/auth";
import { anyProfileSharesStremioWith, useProfiles } from "@/lib/profiles";
import { type Meta } from "@/lib/cinemeta";
import { t, useT, useUiLanguage } from "@/lib/i18n";
import { useSettings, type StreamingService } from "@/lib/settings";
import { PosterScene } from "@/components/poster-scene";
import { startupMarkOnce } from "@/lib/startup-trace";
import { useContentDrag } from "@/lib/window-drag";
import { trackEvent } from "@/lib/discover";
import { publishResumeStates } from "@/lib/hover-preview/store";
import { clearResume, readResumeEntry, saveResumeBatch } from "@/lib/resume";
import { dismissCw, isCwDismissed, useCwDismissVersion } from "@/lib/cw-dismiss";
import { cwDismissGroup } from "@/lib/cw-dismiss-group";
import { clearLocalCw, listLocalCwMerged, localCwSourceEnabled } from "@/lib/local-cw";
import {
  dismissManualWatched,
  manualWatchedLibraryItems,
  manualWatchedVersion,
  subscribeManualWatched,
} from "@/lib/manual-watched";
import { repairLibraryNames } from "@/lib/stremio-repair";
import { reconcileRemoteWatched } from "@/lib/stremio-watched-pull";
import { isCorruptAnimeEntry } from "@/lib/anime-cw-repair";
import { absorbCloudAnimeCw } from "@/lib/anime-cw-absorb";
import {
  cwTitleKey,
  cwWarmIdentityKey,
  dedupeAnimeCw,
  warmCwAnimeIdentities,
} from "@/lib/cw-anime-identity";
import { sortCwFinal } from "@/lib/cw-order";
import { isFurther } from "@/lib/cw-dedupe";
import { buildCwShareSnapshot } from "@/lib/cw-share-snapshot";
import { copyText } from "@/lib/clipboard-text";
import {
  reconcileCompletedMovies,
  movieCompletionAliasWarmRows,
  isCompletedMovieCheckpoint,
} from "@/lib/cw-movie-completion";
import { cwCacheOwnerKey } from "@/lib/cw-derived-caches";
import {
  cwAnimeVersion,
  cwAnimeWarmEnd,
  cwAnimeWarmStart,
  cwCaptureCohort,
  cwMarkEmptyState,
  cwMarkFirstVisible,
  cwMutation,
} from "@/lib/cw-instrumentation";
import {
  ANIME_CLOUD_ID,
  CW_FINISHED_RATIO,
  cwSortKey,
  episodeFromVideoId,
  isAnimeCwItem,
  isCwAdvanceSource,
  isCwMember,
  libraryIfChanged,
  type LibraryItem,
} from "@/lib/stremio";
import { useTrakt } from "@/lib/trakt/provider";
import { buildTraktHomeRows } from "@/lib/trakt/home-rails";
import { fetchWatchedKeySet } from "@/lib/trakt/history";
import { peekTraktWatched } from "@/lib/trakt/watched-keys";
import { homeHistory } from "./home/home-history";
import { collapseWatchedKeys, isTitleWatched } from "@/lib/watched-title";
import { useWatchedFlagIds } from "@/lib/watched-flag";
import { useStateOf } from "@/lib/use-state-of";
import { useMovieWatchedIds } from "@/lib/movie-watched";
import {
  detectAnimeForCw,
  useDetectedAnimeVersion,
  warmCwAnimeRoomAliases,
} from "@/lib/anime-detect";
import { buildSimklHomeRows } from "@/lib/simkl/home-rails";
import {
  loadSimklWatchedMap,
  loadSimklStatusMap,
  simklWatchedForId,
  statusForId,
  peekSimklWatchedMap,
  type WatchlistStatus,
} from "@/lib/simkl/list-status";
import { removeExternalCwItem, setExternalCwSources, useExternalCw } from "@/lib/feed/external-cw";
import { useSimkl } from "@/lib/simkl/provider";
import { useAnilistWatchedMap } from "@/lib/anilist/use-watched-map";
import { useMediaFavorites, type MediaEntry } from "@/lib/media-favorites";
import { useLocalWatchlist } from "@/lib/local-watchlist";
import { useScrollMemory, useHomeReset, useViewActions } from "@/lib/view";
import { CustomizableRows, RowAddonTag } from "./home/customizable-rows";
import { sceneHomeEnabled } from "@/lib/scene/scene-page";
import { CustomizeBar } from "./home/customize-bar";
import { CWSection } from "./home/cw-section";
import { NewEpisodesSection } from "./home/new-episodes-section";
import { useNewEpisodes } from "./home/hooks/use-new-episodes";
import { useCwAdvance } from "./home/hooks/use-cw-advance";
import { usePinnedRows } from "./home/hooks/use-pinned-rows";
import { useHomeRowEdits } from "./home/hooks/use-home-row-edits";
import {
  buildAnimeHomeRows,
  buildCinemetaRows,
  buildTmdbRows,
  isStreamingServiceRow,
  MAX_PER_ROW,
  mergeRows,
} from "./home/home-rows";
import type { HomeRow } from "./home/home-types";
import { addMissingRows, mergeLoadedHomeRows } from "./home/merge-loaded-rows";
import { RowSkeleton } from "./home/row-skeleton";
import { NothingCame } from "@/components/nothing-came";
import { addonOnlyMetadata } from "@/lib/metadata-policy";
import { usesBuiltInStyles } from "@/lib/theme";
import { AddSourceModal } from "@/components/add-source-modal";
import type { SourceRow } from "@/lib/custom-sources";

function baseCwId(id: string): string {
  return id.replace(/^(series|movie|tmdb):/, "").trim();
}

/** A manual/local card belongs to the same title as an existing row when any
 *  canonical id matches or the normalized display title is identical. */
function sameCwCard(a: LibraryItem, b: LibraryItem): boolean {
  const aIds = new Set([a._id, ...(a.altIds ?? [])].map((id) => baseCwId(id)).filter(Boolean));
  for (const id of [b._id, ...(b.altIds ?? [])]) {
    if (id && aIds.has(baseCwId(id))) return true;
  }
  const aTitle = cwTitleKey(a);
  return !!aTitle && aTitle === cwTitleKey(b);
}

function unrepresentedCwItems(manual: LibraryItem[], pool: LibraryItem[]): LibraryItem[] {
  const out: LibraryItem[] = [];
  for (const item of manual) {
    if (pool.some((existing) => sameCwCard(existing, item))) continue;
    if (out.some((existing) => sameCwCard(existing, item))) continue;
    out.push(item);
  }
  return out;
}

const NO_SEASONAL_ROWS: HomeRow[] = [];

type BuiltRows = Awaited<ReturnType<typeof buildCinemetaRows>>;
const NO_ROWS: BuiltRows = { rows: [], hero: [], heroRows: [], failed: 0, missing: 0 };
const FAILED_ROWS: BuiltRows = { ...NO_ROWS, failed: 1, missing: 1 };
/** When a Home that has nothing, or none of its own rows, is built again. */
const REBUILD_AFTER_MS = [1500, 3000, 6000, ...PAUSES_MS];

type HomeProps = {
  active?: boolean;
  onReady?: () => void;
  seasonalInvitation?: ReactNode;
  seasonalInvitationPlacement?: "small" | "below-hero";
  /** Rows a seasonal event adds to Home; they can be moved and hidden like any other row. */
  seasonalRows?: HomeRow[];
};

const HomeActive = createContext(true);

export function Home({ active = true, ...props }: HomeProps) {
  const scrollRef = useRef<HTMLElement>(null);
  useScrollMemory("home", scrollRef, active, false, { rowsArriveLater: true });

  // On TV useScrollMemory already handles the sidebar reset on moved pages.
  const none = useRef<HTMLElement>(null);
  useHomeReset(isTvBuild() ? none : scrollRef);

  return (
    <HomeActive.Provider value={active}>
      <HomeContent {...props} scrollRef={scrollRef} />
    </HomeActive.Provider>
  );
}

// Parking Home should only switch its listeners and scroll handling, without
// rebuilding the carousel and all the mounted rows behind the next page.
function HomeActivity({
  history,
  heroReady,
  onReady,
  rebuildIfEmpty,
  syncLibrary,
}: {
  history: ReturnType<typeof homeHistory>;
  heroReady: boolean;
  onReady?: () => void;
  rebuildIfEmpty: () => void;
  syncLibrary: (active: boolean) => void | (() => void);
}) {
  const active = useContext(HomeActive);
  useLayoutEffect(() => history.setActive(active), [history, active]);
  useEffect(() => {
    if (!active || !heroReady) return;
    startupMarkOnce("home.ready");
    onReady?.();
  }, [active, heroReady, onReady]);
  useEffect(() => {
    if (!active) return;

    const onVisible = () => {
      if (document.visibilityState === "visible") rebuildIfEmpty();
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("online", rebuildIfEmpty);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("online", rebuildIfEmpty);
    };
  }, [active, rebuildIfEmpty]);

  useEffect(() => syncLibrary(active), [active, syncLibrary]);
  return null;
}

function HomeEditActions({ children, onLeave }: { children: ReactNode; onLeave: () => void }) {
  const active = useContext(HomeActive);
  return (
    <FloatingPageActions onBack={active ? onLeave : undefined}>{children}</FloatingPageActions>
  );
}

const HomeContent = memo(function HomeContent({
  scrollRef,
  onReady,
  seasonalInvitation,
  seasonalInvitationPlacement = "small",
  seasonalRows = NO_SEASONAL_ROWS,
}: Omit<HomeProps, "active"> & { scrollRef: React.RefObject<HTMLElement | null> }) {
  const selfStarted = isProfilerRunning() ? performance.now() : null;
  const { authKey, user } = useAuth();
  const { activeProfile, profiles } = useProfiles();
  const { settings, update } = useSettings();
  const harborRows = useHarborRows();
  const isNuvioProvider = settings.accountProvider === "nuvio";
  const hideSharedCw =
    !isNuvioProvider &&
    settings.cwPerProfile &&
    anyProfileSharesStremioWith(activeProfile, profiles);
  const heroFull = settings.heroFull;
  const contentDrag = useContentDrag();
  const t = useT();
  const uiLang = useUiLanguage();
  const [editMode, setEditMode] = useState(false);
  const [isAddSourceModalOpen, setAddSourceModalOpen] = useState(false);
  const [rows, setRows] = useState<HomeRow[]>([]);
  const [animeRows, setAnimeRows] = useState<HomeRow[]>([]);
  const [arabicRows, setArabicRows] = useState<HomeRow[]>([]);
  const [russianRows, setRussianRows] = useState<HomeRow[]>([]);
  const [traktRows, setTraktRows] = useState<HomeRow[]>([]);
  const [simklRows, setSimklRows] = useState<HomeRow[]>([]);
  const externalCw = useExternalCw(
    isNuvioProvider ||
      (!hideSharedCw &&
        (settings.cwSources.trakt || settings.cwSources.simkl || settings.cwSources.publicmetadb)),
  );
  useEffect(() => {
    setExternalCwSources({
      trakt: settings.cwSources.trakt,
      simkl: settings.cwSources.simkl,
      publicmetadb: settings.cwSources.publicmetadb,
      nuvio: isNuvioProvider,
    });
  }, [
    settings.cwSources.trakt,
    settings.cwSources.simkl,
    settings.cwSources.publicmetadb,
    isNuvioProvider,
  ]);
  const [traktWatched, setTraktWatched] = useState<Set<string>>(() => peekTraktWatched());
  const [simklWatchedMap, setSimklWatchedMap] = useState<Map<string, Set<string>>>(() =>
    peekSimklWatchedMap(),
  );
  const [simklStatusMap, setSimklStatusMap] = useState<Map<string, WatchlistStatus>>(
    () => new Map(),
  );
  const [history] = useState(homeHistory);
  const { localWatched, localCwVer, animeIdsVersion } = useSyncExternalStore(
    history.subscribe,
    history.snapshot,
  );
  const [heroPool, setHeroPool] = useState<Meta[]>([]);
  const [heroRows, setHeroRows] = useState<string[]>([]);
  const [heroReady, setHeroReady] = useState(false);
  useEffect(() => {
    if (rows.length > 0) startupMarkOnce("home.rows-committed");
  }, [rows]);
  useEffect(() => {
    if (heroReady) startupMarkOnce("home.hero-ready");
  }, [heroReady]);
  const [items, setItems] = useStateOf<LibraryItem[]>(isNuvioProvider ? null : authKey, []);
  const cwVersion = useCwDismissVersion();
  const [tmdbProvidedByAddon, setTmdbProvidedByAddon] = useState(false);
  const [addonsTick, setAddonsTick] = useState(0);
  const [buildTick, setBuildTick] = useState(0);
  const [asked, setAsked] = useState<"waiting" | "came" | "failed">("waiting");
  const { isConnected: traktConnected, session: traktSession } = useTrakt();
  const { isConnected: simklConnected } = useSimkl();
  const rowsRef = useRef<HomeRow[]>([]);
  const loadingRef = useRef(new Map<string, NonNullable<HomeRow["fetcher"]>>());
  useEffect(() => {
    rowsRef.current = rows;
  }, [rows]);

  const loadMore = useCallback((rowKey: string) => {
    const row = rowsRef.current.find((r) => r.key === rowKey);
    if (!row || !row.fetcher || !row.hasMore || row.metas.length === 0) return;
    if (loadingRef.current.get(rowKey) === row.fetcher) return;
    if (row.metas.length >= MAX_PER_ROW) return;
    loadingRef.current.set(rowKey, row.fetcher);
    const next = row.page + 1;
    return row
      .fetcher(next)
      .then((more) => {
        setRows((rs) =>
          rs.map((r) => {
            if (r.key !== rowKey || r.fetcher !== row.fetcher) return r;
            const ids = new Set(r.metas.map((m) => m.id));
            const fresh = more.filter((m) => !ids.has(m.id));
            const combined = [...r.metas, ...fresh];
            const reachedCap = combined.length >= MAX_PER_ROW;
            return {
              ...r,
              metas: reachedCap ? combined.slice(0, MAX_PER_ROW) : combined,
              page: next,
              hasMore: !reachedCap && fresh.length > 0,
            };
          }),
        );
      })
      .catch(() => {})
      .finally(() => {
        if (loadingRef.current.get(rowKey) === row.fetcher) loadingRef.current.delete(rowKey);
      });
  }, []);

  useEffect(() => subscribeInstalledAddons(() => setAddonsTick((t) => t + 1)), []);

  const builtTickRef = useRef(buildTick);
  const rebuildIfEmpty = useCallback(() => {
    if (rowsRef.current.length > 0) return;
    setBuildTick((n) => n + 1);
  }, []);
  useEffect(() => {
    let cancelled = false;
    let retryTimer: number | null = null;
    let cancelPause: (() => void) | undefined;
    let rebuilds = 0;
    const answers = new Map<string, Meta[] | null>();
    let finishedAddons: AddonRow[] | undefined;
    // While Home tries again by itself, what it says stays. Another account or source loads anew.
    if (builtTickRef.current === buildTick) setAsked("waiting");
    builtTickRef.current = buildTick;
    const build = async () => {
      startupMarkOnce("home.build-start");
      const isClassic = settings.homeMode === "classic";

      let source: () => Promise<BuiltRows> = isClassic
        ? async () => NO_ROWS
        : settings.tmdbKey
          ? () => buildTmdbRows(settings, answers)
          : () => buildCinemetaRows(answers);
      let built = await source().catch(() => FAILED_ROWS);
      if (cancelled) return;
      if (!isClassic && settings.tmdbKey && built.rows.length === 0) {
        source = () => buildCinemetaRows(answers);
        built = await source().catch(() => FAILED_ROWS);
      }
      if (cancelled) return;
      startupMarkOnce("home.build-done");
      startupMarkOnce("home.data-ready");
      const ownMissing = built.rows.length === 0 && built.missing > 0;
      let degraded = built.failed > 0 || ownMissing;
      const commitRows = (next: HomeRow[]) => {
        const commit = () =>
          setRows((prev) =>
            degraded && next.length === 0 && prev.length > 0
              ? prev
              : mergeLoadedHomeRows(prev, next),
          );
        // On the TV the first transition can starve behind hero and badge
        // updates for several seconds. Mount the primary rows alongside the
        // hero so the scene doesn't paint a temporary set of lower shelves.
        if (sceneHomeEnabled() && !rowsRef.current.length && next.length) commit();
        else startTransition(commit);
      };
      if (built.rows.length) commitRows(mergeRows(built.rows, []));
      if (!degraded || built.hero.length > 0) {
        setHeroPool(built.hero);
        setHeroRows(built.heroRows);
      }
      setHeroReady(true);
      if (settings.heroFeed && settings.heroFeed !== "classic") {
        const feed = await fetchHeroFeed(settings.heroFeed).catch(() => [] as Meta[]);
        if (!cancelled && feed.length >= 4) {
          setHeroPool(feed);
          setHeroRows([]);
        }
      }

      if (cancelled) return;
      const dedupRows = isClassic ? false : !settings.homeShowAllAddonRows;
      let unanswered = 0;
      const withAddons = async (own: HomeRow[]) => {
        if (finishedAddons) return mergeRows(own, finishedAddons, { dedup: dedupRows });
        const addons = await loadAddonRows(authKey, {
          dedup: dedupRows,
          onFailed: (n) => {
            unanswered = n;
          },
        }).catch(() => {
          unanswered = 1;
          return [] as AddonRow[];
        });
        const classicSource = settings.classicCatalogSource;
        const classicFiltered =
          classicSource === "all"
            ? addons
            : classicSource === "nuvio"
              ? addons.filter((a) => {
                  const o = resolveAddonOrigin(a.more?.base || a.key);
                  return o === "nuvio" || o === "both";
                })
              : addons.filter((a) => {
                  const o = resolveAddonOrigin(a.more?.base || a.key);
                  return o === "stremio" || o === "both";
                });
        const usable = isClassic
          ? classicFiltered
          : addons.filter((a) => !isAnimeRow(a) && !isStreamingServiceRow(a.name));
        if (!unanswered) finishedAddons = usable;
        return mergeRows(own, usable, { dedup: dedupRows });
      };
      const nextRows = await withAddons(built.rows);
      if (cancelled) return;
      if (unanswered > 0) degraded = true;
      const nothing = nextRows.length === 0 && degraded && !addonOnlyMetadata();
      commitRows(nextRows);
      startTransition(() => setAsked(nothing ? "failed" : "came"));
      const halfMissing = nextRows.length === 0 || ownMissing;
      if (degraded && halfMissing && rebuilds < REBUILD_AFTER_MS.length) {
        retryTimer = window.setTimeout(run, REBUILD_AFTER_MS[rebuilds++]);
      }

      if (authKey) {
        const installed = await cachedUserAddons(authKey).catch(() => []);
        if (cancelled) return;
        setTmdbProvidedByAddon(hasTmdbProviderAddon(installed));
      }
      if (halfMissing) return;
      // One source that sleeps now would otherwise be missing until Harbor is closed.
      let own = built;
      for (const pause of PAUSES_MS) {
        const ownWhole = own.failed === 0 && own.missing === 0;
        if (ownWhole && unanswered === 0) return;
        await new Promise<void>((done) => {
          cancelPause = done;
          retryTimer = window.setTimeout(done, pause);
        });
        if (cancelled) return;
        if (!ownWhole) {
          const again = await source().catch(() => FAILED_ROWS);
          if (cancelled) return;
          own = again;
        }
        const late = await withAddons(own.rows);
        if (cancelled) return;
        startTransition(() => setRows((prev) => addMissingRows(prev, late)));
      }
    };
    const run = () => {
      void build().catch((error) => {
        console.error(error);
        if (!cancelled) setAsked("failed");
      });
    };
    run();
    return () => {
      cancelled = true;
      if (retryTimer != null) window.clearTimeout(retryTimer);
      cancelPause?.();
    };
  }, [
    authKey,
    settings.tmdbKey,
    settings.tmdbLanguage,
    settings.region,
    settings.homeMode,
    settings.classicCatalogSource,
    settings.homeShowAllAddonRows,
    settings.heroFeed,
    addonsTick,
    buildTick,
  ]);

  useEffect(() => {
    if (settings.hideContent.anime || settings.homeMode === "classic") {
      setAnimeRows([]);
      return;
    }
    let cancelled = false;
    (async () => {
      const built = await buildAnimeHomeRows();
      if (cancelled) return;
      setAnimeRows(built);
    })().catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [settings.hideContent.anime, settings.homeMode]);

  useEffect(() => {
    if (uiLang !== "ar" || settings.homeMode === "classic" || !settings.tmdbKey) {
      setArabicRows([]);
      return;
    }
    let cancelled = false;
    buildArabicHomeRows(settings.tmdbKey)
      .then((rs) => {
        if (!cancelled) setArabicRows(rs);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [uiLang, settings.homeMode, settings.tmdbKey, settings.tmdbLanguage]);

  useEffect(() => {
    if (uiLang !== "ru" || settings.homeMode === "classic" || !settings.tmdbKey) {
      setRussianRows([]);
      return;
    }
    let cancelled = false;
    buildRussianHomeRows(settings.tmdbKey)
      .then((rs) => {
        if (!cancelled) setRussianRows(rs);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [uiLang, settings.homeMode, settings.tmdbKey, settings.tmdbLanguage]);

  useEffect(() => {
    if (!traktConnected) {
      setTraktRows([]);
      setTraktWatched(new Set());
      return;
    }
    let cancelled = false;
    buildTraktHomeRows(settings.tmdbKey)
      .then((rs) => {
        if (!cancelled) setTraktRows(rs);
      })
      .catch(() => {});
    fetchWatchedKeySet()
      .then((set) => {
        if (!cancelled) {
          setTraktWatched(set);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [traktConnected, traktSession, activeProfile?.id, settings.tmdbKey]);

  useEffect(() => {
    if (!simklConnected) {
      setSimklRows([]);
      return;
    }
    let cancelled = false;
    buildSimklHomeRows(settings)
      .then((rs) => {
        if (!cancelled) setSimklRows(rs);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [
    simklConnected,
    settings.tmdbKey,
    settings.simklHomeRailsEnabled,
    settings.simklUpNextRailEnabled,
    settings.simklTrendingRailEnabled,
    settings.simklGranularFilters,
  ]);

  useEffect(() => {
    if (!simklConnected) {
      setSimklWatchedMap(new Map());
      setSimklStatusMap(new Map());
      return;
    }
    let cancelled = false;
    loadSimklWatchedMap()
      .then((map) => {
        if (!cancelled) setSimklWatchedMap(map);
      })
      .catch(() => {});
    loadSimklStatusMap()
      .then((map) => {
        if (!cancelled) setSimklStatusMap(map);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [simklConnected]);

  const trackedRef = useRef<Set<string>>(new Set());
  const syncLibrary = useCallback(
    (active: boolean) => {
      if (isNuvioProvider || !authKey) return;
      let cancelled = false;
      const load = () => {
        libraryIfChanged(authKey)
          .then((libItems) => {
            if (cancelled) return;
            const view = libItems.some(isCorruptAnimeEntry)
              ? libItems.filter((i) => !isCorruptAnimeEntry(i))
              : libItems;
            setItems(view);
            if (!hideSharedCw && !isNuvioProvider) absorbCloudAnimeCw(view);
            if (!isNuvioProvider) reconcileRemoteWatched(view);
            const importKey = `harbor.discover.libImported.${user?._id ?? "anon"}`;
            let importedSince = 0;
            try {
              importedSince = Number(localStorage.getItem(importKey) ?? 0) || 0;
            } catch {}
            const resumeEntries: {
              id: string;
              ms: number;
              season?: number;
              episode?: number;
              t?: number;
            }[] = [];
            for (const i of libItems) {
              const rawMt = i._mtime as unknown;
              const mt = typeof rawMt === "number" ? rawMt : Date.parse(String(rawMt ?? ""));
              // A dismissed card must not get its resume re-created from a library
              // timestamp; genuine progress is already visible to isCwDismissed.
              if (i.state?.timeOffset && i.state.timeOffset > 0 && !isCwDismissed(i)) {
                const vid = i.state.video_id ?? "";
                const kitsuThreeSeg =
                  /^(kitsu|mal|anilist|anidb):/.test(i._id) && vid.split(":").length === 3;
                const se = kitsuThreeSeg ? null : episodeFromVideoId(i.state.video_id);
                const s = i.state.season ?? (kitsuThreeSeg ? 1 : se?.season);
                const e =
                  i.state.episode ?? (kitsuThreeSeg ? Number(vid.split(":")[2]) : se?.episode);
                const local = readResumeEntry(i._id, s, e);
                if (!local || (Number.isFinite(mt) && mt > local.t)) {
                  resumeEntries.push({
                    id: i._id,
                    ms: i.state.timeOffset,
                    season: s,
                    episode: e,
                    t: Number.isFinite(mt) ? mt : undefined,
                  });
                }
              }
              if ((i.removed && !i.temp) || trackedRef.current.has(i._id)) continue;
              trackedRef.current.add(i._id);
              if (!Number.isFinite(mt) || Date.now() - mt > 14 * 864e5) continue;
              if (importedSince > 0 && mt <= importedSince) continue;
              const offset = i.state?.timeOffset ?? 0;
              const duration = i.state?.duration ?? 0;
              const progress = duration > 0 ? offset / duration : 0;
              const flagged = (i.state?.flaggedWatched ?? 0) > 0;
              if (flagged || progress > 0.85) trackEvent(i._id, "watched", undefined, mt);
              else if (progress > 0.05) trackEvent(i._id, "play", undefined, mt);
              else if (!i.temp) trackEvent(i._id, "watchlist", undefined, mt);
            }
            saveResumeBatch(resumeEntries);
            try {
              localStorage.setItem(importKey, String(Date.now()));
            } catch {}
            void repairLibraryNames(authKey, libItems, user?._id ?? "", settings.tmdbKey);
          })
          .catch(console.error);
      };
      load();
      if (active) {
        let debounce: number | null = null;
        const refresh = () => {
          if (document.visibilityState !== "visible" || debounce != null) return;
          debounce = window.setTimeout(() => {
            debounce = null;
            load();
          }, 600);
        };
        window.addEventListener("focus", refresh);
        document.addEventListener("visibilitychange", refresh);
        const poll = window.setInterval(refresh, 30000);
        return () => {
          cancelled = true;
          if (debounce != null) window.clearTimeout(debounce);
          window.removeEventListener("focus", refresh);
          document.removeEventListener("visibilitychange", refresh);
          window.clearInterval(poll);
        };
      }
      return () => {
        cancelled = true;
      };
    },
    [authKey, hideSharedCw, isNuvioProvider, setItems, user?._id, settings.tmdbKey],
  );

  const [nuvioProfileSwitching, setNuvioProfileSwitching] = useState(false);
  useEffect(() => {
    let timer: any = null;
    const onProfile = () => {
      setNuvioProfileSwitching(true);
      setBuildTick((n) => n + 1);
      clearTimeout(timer);
      timer = setTimeout(() => setNuvioProfileSwitching(false), 300);
    };
    window.addEventListener("harbor:nuvio-profile-changed", onProfile);
    window.addEventListener("harbor:account-provider-changed", onProfile);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("harbor:nuvio-profile-changed", onProfile);
      window.removeEventListener("harbor:account-provider-changed", onProfile);
    };
  }, []);

  const manualWatchedVer = useSyncExternalStore(subscribeManualWatched, manualWatchedVersion);
  const animeDetectVer = useDetectedAnimeVersion();
  const stremioWatchedIds = useMemo(() => {
    const s = new Set<string>();
    for (const i of items) if ((i.state?.flaggedWatched ?? 0) > 0) s.add(i._id);
    return s;
  }, [items]);
  const localCwItems = useMemo<LibraryItem[]>(() => {
    void localCwVer;
    return listLocalCwMerged(isNuvioProvider ? false : hideSharedCw)
      .filter((e) => isNuvioProvider || localCwSourceEnabled(e, settings.cwSources))
      .map((e) => ({
        _id: e.id,
        type: e.type,
        name: e.name,
        poster: e.poster,
        background: e.background,
        isAnime: e.isAnime,
        state: {
          timeOffset: e.positionMs,
          duration: e.durationMs,
          season: e.season,
          episode: e.episode,
          video_id:
            e.videoId ??
            (e.season != null && e.episode != null
              ? `${e.id}:${e.season}:${e.episode}`
              : undefined),
          flaggedWatched: e.durationMs > 0 && e.positionMs / e.durationMs >= 0.9 ? 1 : 0,
          lastWatched: new Date(e.t).toISOString(),
        },
        upNext: e.type === "series" && e.positionMs === 0,
        external: (e as any).external,
        removed: false,
        temp: false,
        _ctime: new Date(e.t).toISOString(),
        _mtime: new Date(e.t).toISOString(),
        local: true,
      }));
  }, [localCwVer, hideSharedCw, activeProfile?.id, isNuvioProvider, settings.cwSources]);
  // Warm only potential completed/incomplete movie pairs. Matching titles are
  // discovery hints, NEVER proof; suppression needs verified IMDb/TMDB aliases.
  useEffect(() => {
    if (isNuvioProvider) return;
    const pool = [
      ...(!hideSharedCw && settings.cwSources.library
        ? items.filter((i) => !ANIME_CLOUD_ID.test(i._id))
        : []),
      ...localCwItems.filter((i) => i.external !== "nuvio"),
    ];
    if (!hideSharedCw)
      pool.push(
        ...externalCw.filter((row) =>
          row.external === "trakt"
            ? settings.cwSources.trakt
            : row.external === "simkl"
              ? settings.cwSources.simkl
              : row.external === "publicmetadb"
                ? settings.cwSources.publicmetadb
                : false,
        ),
      );
    const candidates = movieCompletionAliasWarmRows(pool);
    if (candidates.length > 0)
      void warmCwAnimeIdentities(candidates, { tmdbKey: settings.tmdbKey }).catch(() => {});
  }, [
    items,
    externalCw,
    localCwItems,
    hideSharedCw,
    isNuvioProvider,
    settings.cwSources,
    settings.tmdbKey,
  ]);

  const continueWatching = useMemo(() => {
    const disabledSources = new Set<string>();
    if (!settings.cwSources.simkl) disabledSources.add("simkl");
    if (!settings.cwSources.trakt) disabledSources.add("trakt");
    if (!settings.cwSources.publicmetadb) disabledSources.add("publicmetadb");

    const externalAllowed = externalCw.filter((i) => {
      if (!i.external) return false;
      if (i.external === "nuvio") return true;
      if (disabledSources.has(i.external)) return false;
      if (hideSharedCw) return false;
      if (i.external === "simkl" || i.external === "trakt" || i.external === "publicmetadb") {
        if (i.upNext || i.waitingForAir || i.caughtUp) return true;
        // Completion evidence from an enabled tracker must remain in the pool
        // until the older local/IMDb/TMDB checkpoint is reconciled.
        if (isCompletedMovieCheckpoint(i)) return true;
        // A finished series checkpoint is advancement input, never a static card: keep it so the worker resolves it; display hides it meanwhile.
        if (i.type === "series") return true;
        const offset = i.state?.timeOffset ?? 0;
        const dur = i.state?.duration ?? 0;
        if (offset <= 0 || (i.state?.flaggedWatched ?? 0) > 0) return false;
        if (dur > 0 && offset / dur >= CW_FINISHED_RATIO) return false;
      }
      return true;
    });

    // Local checkpoints are a source too, since the Nuvio cloud row can lag: a further episode wins, a same-episode pause only when newer.
    const eligibleExternal: LibraryItem[] = [];
    const externalByKey = new Map<string, LibraryItem>();
    for (const i of externalAllowed) {
      // Only an eligible external checkpoint may suppress the local fallback; a dismissed or filtered row must not hide a valid local one.
      if (isCwDismissed(i)) continue;
      if (!isCwMember(i) && !isCwAdvanceSource(i)) continue;
      if ((settings.animeOnlyInAnimeRoom || settings.hideContent.anime) && isAnimeCwItem(i))
        continue;
      eligibleExternal.push(i);
      for (const key of [i._id, i._id.replace(/^(series|movie|tmdb):/, ""), ...(i.altIds ?? [])])
        if (!externalByKey.has(key)) externalByKey.set(key, i);
    }
    const rankOf = (i: LibraryItem): number =>
      (i.state?.season ?? 0) * 100000 + (i.state?.episode ?? 0);
    const suppressedExternal = new Set<LibraryItem>();
    const localSources = localCwItems.filter((i) => {
      if (i.type !== "series" || (i.state?.timeOffset ?? 0) <= 0) return false;
      const keys = [i._id, i._id.replace(/^(series|movie|tmdb):/, ""), ...(i.altIds ?? [])];
      const ext = keys.map((key) => externalByKey.get(key)).find(Boolean);
      if (!ext) return true;
      const localWins = rankOf(i) > rankOf(ext) || (rankOf(i) === rankOf(ext) && isFurther(i, ext));
      if (localWins) suppressedExternal.add(ext);
      return localWins;
    });
    const effectiveExternal = eligibleExternal.filter((i) => !suppressedExternal.has(i));
    const cwBase = isNuvioProvider
      ? [...effectiveExternal, ...localSources]
      : hideSharedCw
        ? []
        : [
            ...(settings.cwSources.library ? items.filter((i) => !ANIME_CLOUD_ID.test(i._id)) : []),
            ...effectiveExternal.filter((i) => i.external !== "nuvio"),
          ];
    // A finished movie must remain in the source pool long enough to veto an
    // OLDER incomplete checkpoint (including one under a verified IMDb/TMDB
    // alias). isCwMember discards finished movies, so reconcile BEFORE it.
    const cwPool = isNuvioProvider
      ? cwBase
      : [...cwBase, ...localCwItems.filter((i) => i.external !== "nuvio")];
    const eligible = reconcileCompletedMovies(cwPool)
      .rows.filter(
        (i) =>
          (i.type as string) !== "other" &&
          !i._id.startsWith("iptv:") &&
          !isCwDismissed(i) &&
          (isCwMember(i) || isCwAdvanceSource(i)) &&
          (!isNuvioProvider ? i.external !== "nuvio" : true) &&
          !((settings.animeOnlyInAnimeRoom || settings.hideContent.anime) && isAnimeCwItem(i)),
      )
      .map((i) => ({ i, k: cwSortKey(i) }))
      .sort((a, b) => b.k - a.k)
      .map((e) => e.i);

    const manual = manualWatchedLibraryItems();
    let candidateEligible = eligible;
    if (manual.length > 0 && !isNuvioProvider) {
      const manualToAdd: LibraryItem[] = [];
      for (const m of manual) {
        if (!isCwMember(m) || isCwDismissed(m) || m.external === "nuvio") continue;
        if ((settings.animeOnlyInAnimeRoom || settings.hideContent.anime) && isAnimeCwItem(m)) {
          continue;
        }
        if (eligible.some((e) => sameCwCard(e, m))) continue;
        if (manualToAdd.some((e) => sameCwCard(e, m))) continue;
        manualToAdd.push(m);
      }
      if (manualToAdd.length > 0) candidateEligible = [...eligible, ...manualToAdd];
    }

    return sortCwFinal(dedupeAnimeCw(candidateEligible)).slice(0, 100);
  }, [
    items,
    externalCw,
    localCwItems,
    cwVersion,
    animeIdsVersion,
    settings.animeOnlyInAnimeRoom,
    settings.hideContent.anime,
    settings.cwSources.trakt,
    settings.cwSources.simkl,
    settings.cwSources.publicmetadb,
    hideSharedCw,
    animeDetectVer,
    manualWatchedVer,
    isNuvioProvider,
    settings.cwSources,
  ]);
  useEffect(() => {
    cwAnimeVersion(animeIdsVersion);
  }, [animeIdsVersion]);
  // Equivalent card arrays may be recreated by provider updates and deduping.
  // Warm only when a source identity/checkpoint or the account owner changes.
  const cwWarmBatchKey = useMemo(
    () =>
      continueWatching
        .map((item) => cwWarmIdentityKey(item))
        .sort()
        .join("||"),
    [continueWatching],
  );
  const cwWarmOwner = cwCacheOwnerKey();
  const cwWarmItemsRef = useRef(continueWatching);
  cwWarmItemsRef.current = continueWatching;
  useEffect(() => {
    if (!cwWarmBatchKey) return;
    cwAnimeWarmStart();
    void warmCwAnimeIdentities(cwWarmItemsRef.current, { tmdbKey: settings.tmdbKey })
      .catch(() => {})
      .finally(cwAnimeWarmEnd);
  }, [cwWarmBatchKey, cwWarmOwner, settings.tmdbKey]);
  const resurfaceLibrary = useMemo(() => {
    const disabledSources = new Set<string>();
    if (!settings.cwSources.simkl) disabledSources.add("simkl");
    if (!settings.cwSources.trakt) disabledSources.add("trakt");
    if (!settings.cwSources.publicmetadb) disabledSources.add("publicmetadb");

    const manual = manualWatchedLibraryItems();
    if (isNuvioProvider) {
      const externalSeries = externalCw.filter((i) => {
        if (!i.external || i.type !== "series") return false;
        if (disabledSources.has(i.external)) return false;
        if (i.external === "simkl" || i.external === "trakt" || i.external === "publicmetadb") {
          if (i.upNext || i.waitingForAir || i.caughtUp) return true;
          // Finished series checkpoints stay available as advancement inputs.
          if (i.type === "series") return true;
          const offset = i.state?.timeOffset ?? 0;
          const dur = i.state?.duration ?? 0;
          if (offset <= 0 || (i.state?.flaggedWatched ?? 0) > 0) return false;
          if (dur > 0 && offset / dur >= CW_FINISHED_RATIO) return false;
        }
        return i.external === "nuvio" || i.external === "trakt" || i.external === "simkl";
      });
      const externalIds = new Set(externalSeries.map((i) => i._id));
      const cleanExternalIds = new Set(
        externalSeries.map((i) => i._id.replace(/^(series|movie|tmdb):/, "")),
      );
      const nuvioPool = [
        ...externalSeries,
        ...localCwItems.filter(
          (i) =>
            i.type === "series" &&
            !externalIds.has(i._id) &&
            !cleanExternalIds.has(i._id.replace(/^(series|movie|tmdb):/, "")),
        ),
      ];
      if (manual.length === 0) return nuvioPool;
      const usable = unrepresentedCwItems(manual, nuvioPool);
      if (usable.length === 0) return nuvioPool;
      const overrideIds = new Set(usable.map((i) => i._id));
      return [...nuvioPool.filter((i) => !overrideIds.has(i._id)), ...usable];
    }
    const externalForStremio = hideSharedCw
      ? []
      : externalCw.filter((i) => {
          if (!i.external || i.external === "nuvio" || i.type !== "series") return false;
          return !disabledSources.has(i.external);
        });
    const pool = [
      ...(hideSharedCw || !settings.cwSources.library
        ? []
        : items.filter((i) => !ANIME_CLOUD_ID.test(i._id))),
      ...localCwItems.filter((i) => i.type === "series" && i.external !== "nuvio"),
      ...externalForStremio,
    ];
    if (manual.length === 0) return pool;
    const usable = unrepresentedCwItems(manual, pool);
    if (usable.length === 0) return pool;
    const overrideIds = new Set(usable.map((i) => i._id));
    return [...pool.filter((i) => !overrideIds.has(i._id)), ...usable];
  }, [
    items,
    localCwItems,
    manualWatchedVer,
    isNuvioProvider,
    externalCw,
    settings.cwSources,
    hideSharedCw,
  ]);
  const anilistCwIds = useMemo(
    () => continueWatching.filter((i) => /^(kitsu|mal|anilist):/.test(i._id)).map((i) => i._id),
    [continueWatching],
  );
  const anilistWatchedMap = useAnilistWatchedMap(anilistCwIds);

  const cwProgressPool = useMemo(
    () => [...items, ...localCwItems, ...externalCw],
    [items, localCwItems, externalCw],
  );
  const cwItems = useCwAdvance(
    continueWatching,
    settings.tmdbKey,
    settings.cwAdvanceNext,
    resurfaceLibrary,
    settings.animeOnlyInAnimeRoom || settings.hideContent.anime ? "exclude" : "all",
    manualWatchedVer,
    traktWatched,
    simklWatchedMap,
    anilistWatchedMap,
    simklStatusMap,
    animeDetectVer,
    settings.episodeHiding,
    settings.animeCwEnd,
    cwProgressPool,
  );

  const copyCurrentCw = useCallback(async (): Promise<boolean> => {
    const sources = {
      library:
        !isNuvioProvider && !hideSharedCw && settings.cwSources.library
          ? items.filter((item) => !ANIME_CLOUD_ID.test(item._id))
          : [],
      local: isNuvioProvider ? [] : localCwItems.filter((item) => item.external !== "nuvio"),
      external: externalCw.filter((item) =>
        item.external === "nuvio"
          ? isNuvioProvider
          : !isNuvioProvider &&
            !hideSharedCw &&
            (item.external === "simkl"
              ? settings.cwSources.simkl
              : item.external === "trakt"
                ? settings.cwSources.trakt
                : item.external === "publicmetadb"
                  ? settings.cwSources.publicmetadb
                  : false),
      ),
      manual: isNuvioProvider ? [] : manualWatchedLibraryItems(),
    };
    const snapshot = buildCwShareSnapshot({
      sources,
      eligible: continueWatching,
      displayed: cwItems,
      flags: {
        perProfile: settings.cwPerProfile,
        sharedHidden: hideSharedCw,
        accountProvider: settings.accountProvider,
        enabledSources: {
          library: settings.cwSources.library,
          local: settings.cwSources.local,
          trakt: settings.cwSources.trakt,
          simkl: settings.cwSources.simkl,
          publicmetadb: settings.cwSources.publicmetadb,
        },
      },
    });
    return copyText(JSON.stringify(snapshot, null, 2));
  }, [
    items,
    localCwItems,
    externalCw,
    continueWatching,
    cwItems,
    isNuvioProvider,
    hideSharedCw,
    settings.cwSources,
    settings.accountProvider,
    settings.cwPerProfile,
  ]);

  useEffect(() => {
    void detectAnimeForCw(items);
  }, [items]);

  // The IMDb anime can be detected while its TMDB CW alias is still unknown.
  // Verify external IDs for watched entries, then re-filter on detection bump.
  useEffect(() => {
    if (!settings.animeOnlyInAnimeRoom && !settings.hideContent.anime) return;
    void warmCwAnimeRoomAliases(
      cwProgressPool.filter((item) => isCwMember(item)),
      settings.tmdbKey,
    );
  }, [
    cwProgressPool,
    settings.animeOnlyInAnimeRoom,
    settings.hideContent.anime,
    settings.tmdbKey,
    animeDetectVer,
  ]);

  useEffect(() => {
    publishResumeStates(cwItems);
  }, [cwItems]);

  const onDismissCw = useCallback(
    (item: LibraryItem) => {
      if (item.cwMembers?.length) return dismissCw(item, authKey);
      const copies = cwDismissGroup(
        item,
        [...items, ...externalCw, ...localCwItems, ...resurfaceLibrary],
        franchiseDedupKey,
        franchiseRootSync,
      );
      for (const copy of copies) {
        if (copy.manualWatched) dismissManualWatched(copy._id);
        if (copy.external === "nuvio" || isNuvioProvider) {
          const slot = resolveNuvioProfileIndex();
          removeExternalCwItem(copy);
          clearLocalCw(copy._id, `nuvio-${slot}`);
          clearResume(copy._id, undefined, undefined, `nuvio-${slot}`);
        }
        dismissCw(copy, copy.local || copy.external || copy.manualWatched ? null : authKey);
      }
    },
    [authKey, items, externalCw, localCwItems, resurfaceLibrary, isNuvioProvider],
  );

  const onDismissAllCw = useCallback(() => {
    for (const item of cwItems) onDismissCw(item);
  }, [cwItems, onDismissCw]);

  const { items: favItems } = useMediaFavorites();
  const { items: localItems } = useLocalWatchlist();
  const personalRows = useMemo<HomeRow[]>(() => {
    const toMetas = (m: Map<string, MediaEntry>): Meta[] =>
      [...m.values()]
        .sort((a, b) => b.addedAt - a.addedAt)
        .map((e) => ({
          id: e.id,
          type: e.type,
          name: e.name,
          poster: e.poster,
          addonOrigin: e.addonOrigin,
          videos: e.videos,
        }));
    const out: HomeRow[] = [];
    if (favItems.size > 0) {
      out.push({
        key: "harbor-favorites",
        type: "movie",
        name: "Favorites",
        metas: toMetas(favItems),
        page: 1,
        hasMore: false,
        noDedup: true,
      });
    }
    if (localItems.size > 0) {
      out.push({
        key: "harbor-watchlist",
        type: "movie",
        name: "My Watchlist",
        metas: toMetas(localItems),
        page: 1,
        hasMore: false,
        noDedup: true,
      });
    }
    return out;
  }, [favItems, localItems]);

  const heroSourceRow = useMemo<HomeRow | null>(() => {
    const key = settings.homeRows.heroSource;
    if (!key) return null;
    const all = [
      ...seasonalRows,
      ...personalRows,
      ...traktRows,
      ...simklRows,
      ...rows,
      ...animeRows,
    ];
    const hit = all.find((r) => r.key === key);
    return hit && hit.metas.some((m) => m.background || m.poster) ? hit : null;
  }, [
    settings.homeRows.heroSource,
    seasonalRows,
    personalRows,
    traktRows,
    simklRows,
    rows,
    animeRows,
  ]);

  const watchedFlags = useWatchedFlagIds();
  const movieWatchedIds = useMovieWatchedIds();
  const heroWatched = useMemo(() => {
    const traktKeys = collapseWatchedKeys(traktWatched);
    return (m: Meta) =>
      isTitleWatched(m, {
        traktKeys,
        localWatched,
        stremioWatched: stremioWatchedIds,
        watchedFlags,
        movieWatched: movieWatchedIds,
      }) ||
      simklWatchedForId(simklWatchedMap, m.id).size > 0 ||
      (m.type === "movie" && statusForId(simklStatusMap, m.id) === "completed");
  }, [
    traktWatched,
    localWatched,
    stremioWatchedIds,
    simklWatchedMap,
    simklStatusMap,
    watchedFlags,
    movieWatchedIds,
  ]);

  const heroSlides = useMemo<Slide[]>(() => {
    const skipWatched = settings.hideWatchedInHero;
    const watched = (m: Meta) => skipWatched && heroWatched(m);
    const seen = new Set<string>();
    const out: Slide[] = [];
    const push = (m: Meta) => {
      if (typeof m.id !== "string" || seen.has(m.id)) return;
      seen.add(m.id);
      const fm = m as typeof m & {
        rank?: number;
        rankLabel?: string;
        sources?: Array<{ label: string; rank: number }>;
      };
      out.push({
        meta: m,
        rank: {
          label: fm.rankLabel ?? (m.type === "series" ? "TV" : "Movies"),
          position: fm.rank ?? out.length + 1,
          sources: fm.sources,
        },
      });
    };
    const ordered = (metas: Meta[]) => [
      ...metas.filter((m) => m.background),
      ...metas.filter((m) => !m.background && m.poster),
    ];
    if (heroSourceRow) {
      for (const m of ordered(heroSourceRow.metas)) {
        if (watched(m)) continue;
        push(m);
        if (out.length >= 4) break;
      }
    } else if (skipWatched && heroRows.length > 0) {
      for (const key of heroRows) {
        const row = rows.find((r) => r.key === key);
        const next = row?.metas.find(
          (m) =>
            typeof m.id === "string" &&
            (m.background || m.poster) &&
            !seen.has(m.id) &&
            !watched(m),
        );
        if (next) push(next);
        if (out.length >= 4) break;
      }
      // A degraded rebuild can drop the remembered source rows while the pool is
      // still valid; fall back to it so the hero never disappears this way.
      if (out.length < 4) {
        for (const m of heroPool) {
          if (watched(m)) continue;
          push(m);
          if (out.length >= 4) break;
        }
      }
    } else {
      for (const m of heroPool) {
        if (watched(m)) continue;
        push(m);
        if (out.length >= 4) break;
      }
    }
    return out;
  }, [heroPool, heroSourceRow, heroRows, rows, settings.hideWatchedInHero, heroWatched]);

  const shownRows = useHideAnimeRows(rows);
  const shownHeroSlides = useHideAnimeSlides(heroSlides);
  const showHero = !heroReady || shownHeroSlides.length > 0 || editMode;
  const mobilePreview = isMobilePhoneLayout();
  const { openGrid } = useViewActions();
  const tmdbNudge = useTmdbNudgeShown(tmdbProvidedByAddon || settings.homeMode === "classic");

  const displayed = useMemo(() => {
    const FIRST_PAGE = 20;
    const seen = new Set<string>();
    for (const s of shownHeroSlides) seen.add(s.meta.id);
    const isClassic = settings.homeMode === "classic";
    if (isClassic) {
      return { top10: [] as Meta[], top10Title: "", rest: shownRows };
    }
    const firstRow = shownRows[0];
    const firstRowHead = (firstRow?.metas ?? []).slice(0, FIRST_PAGE);
    const top10 = firstRowHead
      .filter((m) => typeof m.id === "string" && !seen.has(m.id))
      .slice(0, 10);
    for (const m of top10) seen.add(m.id);
    const rest: HomeRow[] = [];
    for (const row of shownRows.slice(1)) {
      const head = row.metas.slice(0, FIRST_PAGE);
      const tail = row.metas.slice(FIRST_PAGE);
      const filteredHead = row.noDedup ? head : head.filter((m) => !seen.has(m.id));
      if (!row.noDedup && filteredHead.length < 4) continue;
      for (const m of filteredHead) seen.add(m.id);
      rest.push({ ...row, metas: [...filteredHead, ...tail] });
    }
    return { top10, top10Title: firstRow?.name ?? "", rest };
  }, [shownRows, shownHeroSlides, settings.homeMode]);

  const top10 = displayed.top10;
  useEffect(() => {
    setTop10Metas(top10);
  }, [top10]);
  const restRows = displayed.rest;
  const top10Source = shownRows[0]?.name ?? "";
  const top10Title = top10Source.toLowerCase().includes("top")
    ? t(top10Source)
    : t("Top 10 {name}", { name: t(top10Source) });

  const homeRowsCustom = useMemo(
    () => leadWithUnplacedRows(settings.homeRows, seasonalRows),
    [settings.homeRows, seasonalRows],
  );
  const newEpisodesHidden = homeRowsCustom.hidden.includes("new-episodes");
  const {
    episodes: newEpisodes,
    dismissOne: dismissNewEpisode,
    dismissAll: dismissAllNewEpisodes,
  } = useNewEpisodes(cwItems, settings.homeNewEpisodes && !newEpisodesHidden);

  const sourceRows = useMemo<HomeRow[]>(() => {
    const uniqueSources = new Map<string, SourceRow>();
    for (const sr of homeRowsCustom.customSources || []) {
      if (!uniqueSources.has(sr.id)) uniqueSources.set(sr.id, sr);
    }
    return Array.from(uniqueSources.values()).map((sr) => ({
      key: `source-${sr.id}`,
      type: "movie",
      name: sr.title,
      metas: [],
      page: 1,
      hasMore: false,
      sourceRow: sr,
      noDedup: true,
    }));
  }, [homeRowsCustom.customSources]);

  const customLists = useCustomLists();
  const listHomeRows = useMemo<HomeRow[]>(() => {
    const ids = homeRowsCustom.listRows ?? [];
    if (ids.length === 0) return [];
    const byId = new Map(customLists.map((l) => [l.id, l]));
    const out: HomeRow[] = [];
    for (const id of ids) {
      const l = byId.get(id);
      if (!l || l.items.length === 0) continue;
      out.push({
        key: `list-${l.id}`,
        type: "movie",
        name: l.name,
        metas: l.items.map((it) => ({
          id: it.id,
          type: it.type,
          name: it.name,
          poster: it.poster,
        })),
        page: 1,
        hasMore: false,
        noDedup: true,
      });
    }
    return out;
  }, [customLists, homeRowsCustom.listRows]);
  const availableListRows = useMemo(
    () =>
      customLists
        .filter((l) => l.items.length > 0 && !(homeRowsCustom.listRows ?? []).includes(l.id))
        .map((l) => ({ id: l.id, name: l.name })),
    [customLists, homeRowsCustom.listRows],
  );

  const homeCollections = useCollectionRowsForPage("home");
  const collectionHomeRows = useMemo<HomeRow[]>(
    () =>
      homeCollections
        .filter((c) => c.items.length > 0)
        .map((c) => ({
          key: `collection-${c.id}`,
          type: "movie" as const,
          name: c.name,
          metas: c.items.map((it) => ({
            id: it.id,
            type: it.type,
            name: it.name,
            poster: it.poster,
          })),
          page: 1,
          hasMore: false,
          noDedup: true,
        })),
    [homeCollections],
  );

  const pinnedRows = usePinnedRows();
  const filterableRows = useMemo(
    () => [
      ...seasonalRows,
      ...listHomeRows,
      ...collectionHomeRows,
      ...pinnedRows,
      ...arabicRows,
      ...russianRows,
      ...personalRows,
      ...traktRows,
      ...simklRows,
      ...restRows,
      ...animeRows,
    ],
    [
      seasonalRows,
      listHomeRows,
      collectionHomeRows,
      pinnedRows,
      arabicRows,
      russianRows,
      personalRows,
      traktRows,
      simklRows,
      restRows,
      animeRows,
    ],
  );
  const shownFilterableRows = useHideAnimeRows(filterableRows);
  const enabledServices = useMemo(
    () =>
      settings.tmdbKey
        ? (Object.keys(settings.streaming) as StreamingService[]).filter(
            (s) => settings.streaming[s],
          )
        : [],
    [settings.tmdbKey, settings.streaming],
  );
  const streamingRow = useMemo<HomeRow | null>(
    () =>
      settings.homeMode === "classic" || enabledServices.length === 0
        ? null
        : {
            key: STREAMING_ROW,
            type: "movie",
            name: "Your Streaming",
            metas: [],
            page: 1,
            hasMore: false,
            noDedup: true,
            services: enabledServices,
          },
    [settings.homeMode, enabledServices],
  );
  const top10AddonName = shownRows[0]?.addonName;
  const top10ViewAllTitle = t(displayed.top10Title);
  const top10Row = useMemo<HomeRow | null>(
    () =>
      settings.homeMode === "classic" || top10.length < 10
        ? null
        : {
            key: TOP10_ROW,
            type: "movie",
            name: top10Title,
            addonName: top10AddonName,
            metas: [],
            page: 1,
            hasMore: false,
            noDedup: true,
            block: (title, addonLabel) => (
              <Row
                title={title}
                titleExtra={<RowAddonTag label={addonLabel} />}
                min={mobilePreview ? 118 : harborRows ? HARBOR_CHART_MIN : 180}
                shape="rank"
                scrollKey="home:top10"
                onViewAll={
                  mobilePreview
                    ? () =>
                        openGrid({
                          title: top10ViewAllTitle,
                          fetcher: async () => [],
                          initial: top10,
                        })
                    : undefined
                }
              >
                {top10.map((m, i) =>
                  harborRows ? (
                    <HarborRankCard key={m.id} meta={m} place={i + 1} />
                  ) : (
                    <TopRankCard key={m.id} meta={m} rank={i + 1} />
                  ),
                )}
              </Row>
            ),
          },
    [
      settings.homeMode,
      top10,
      top10Title,
      top10AddonName,
      top10ViewAllTitle,
      mobilePreview,
      harborRows,
      openGrid,
    ],
  );
  const collectionsRow = useMemo<HomeRow | null>(
    () =>
      settings.homeMode === "classic" || !settings.tmdbKey
        ? null
        : {
            key: COLLECTIONS_ROW,
            type: "movie",
            name: "Collections",
            metas: [],
            page: 1,
            hasMore: false,
            noDedup: true,
            block: (title) => (
              <Profiled id="home.collections">
                <CollectionsRow title={title} />
              </Profiled>
            ),
          },
    [settings.homeMode, settings.tmdbKey],
  );
  const pinnedBlocks = useMemo(
    () => [streamingRow, top10Row, collectionsRow].filter((row) => row !== null),
    [streamingRow, top10Row, collectionsRow],
  );
  const placedOrder = settings.homeRows.order;
  const unmovedAbove = useMemo(
    () =>
      pinnedBlocks
        .map((row) => row.key)
        .filter((key) => !placedOrder.includes(key) && pinnedSpot(key, mobilePreview) === "above"),
    [pinnedBlocks, placedOrder, mobilePreview],
  );
  const allCustomizableRows = useMemo(
    () => [
      ...libraryGroupHomeRows(settings.libraryGroups, settings.libraryGroupSections).map((row) => ({
        key: row.key,
        type: "movie" as const,
        name: row.name,
        metas: [],
        page: 1,
        hasMore: false,
        libraryGroups: row.groups,
        noDedup: true,
      })),
      ...sourceRows,
      ...pinnedBlocks.filter((row) => placedOrder.includes(row.key)),
      ...shownFilterableRows,
    ],
    [
      sourceRows,
      pinnedBlocks,
      placedOrder,
      shownFilterableRows,
      settings.libraryGroups,
      settings.libraryGroupSections,
    ],
  );
  const visibleRows = useMemo(
    () => applyHomeRowCustomization(allCustomizableRows, homeRowsCustom, false),
    [allCustomizableRows, homeRowsCustom],
  );
  const editRows = useMemo(
    () => applyHomeRowCustomization(allCustomizableRows, homeRowsCustom, true),
    [allCustomizableRows, homeRowsCustom],
  );
  const orderKeys = useMemo(
    () => effectiveOrder(editRows, homeRowsCustom),
    [editRows, homeRowsCustom],
  );

  const mutateHomeRows = useCallback(
    (next: HomeRowCustomization) => update({ homeRows: next }),
    [update],
  );
  const {
    handleMove,
    handleToggleHidden,
    handleRename,
    handleToggleNumerals,
    handleToggleHero,
    handleAddListRow,
    handleTogglePlaySquare,
    handleToggleMoreInfo,
    handleToggleCwTop,
    handleToggleAddonNames,
    handleSaveCustomSources,
    handleDeleteCustomSource,
    handleEditFolderImages,
  } = useHomeRowEdits({
    leadRows: seasonalRows,
    rows: editRows,
    phone: mobilePreview,
    unmoved: unmovedAbove,
  });

  const cwHidden = homeRowsCustom.hidden.includes("cw");
  const cwTop = !!homeRowsCustom.cwTop;
  const noRows = [rows, traktRows, simklRows, animeRows, arabicRows, russianRows].every(
    (list) => list.length === 0,
  );
  const heroShown =
    settings.homeMode !== "classic" && !homeRowsCustom.hidden.includes("hero") && showHero;
  const nudgeOnHero = tmdbNudge && heroShown && !cwTop && !mobilePreview;
  const seasonalCorner = (position: string) =>
    seasonalInvitation &&
    seasonalInvitationPlacement === "small" && (
      <div
        data-hero-overlay-slot="seasonal"
        data-tv-hero-zone
        className={`pointer-events-none z-20 flex w-[min(360px,42%)] justify-end [&>*]:pointer-events-auto ${position}`}
      >
        {seasonalInvitation}
      </div>
    );

  useLayoutEffect(() => {
    if (cwHidden || nuvioProfileSwitching) return;
    cwCaptureCohort(cwItems);
  }, [cwItems, cwHidden, nuvioProfileSwitching]);

  useEffect(() => {
    if (cwHidden || nuvioProfileSwitching) return;
    if (cwItems.length > 0) cwMarkFirstVisible();
  }, [cwItems, cwHidden, nuvioProfileSwitching]);

  const cwVisibleRef = useRef<{ ids: string; progress: string; data: string } | null>(null);
  useEffect(() => {
    if (cwHidden || nuvioProfileSwitching) return;
    if (cwItems.length === 0) {
      if (cwVisibleRef.current?.ids) cwMutation("empty");
      cwVisibleRef.current = { ids: "", progress: "", data: "" };
      cwMarkEmptyState();
      return;
    }
    const visible = cwItems.slice(0, 12);
    const ids = visible.map((item) => item._id).join("|");
    const progress = visible
      .map(
        (item) =>
          `${item._id}:${item.state?.season ?? ""}:${item.state?.episode ?? ""}:${
            item.state?.video_id ?? ""
          }|${item.upNext ? 1 : 0}|${item.waitingForAir ? 1 : 0}`,
      )
      .join("~");
    const data = visible
      .map((item) => `${item._id}:${item.name}:${item.poster ?? ""}:${item.background ?? ""}`)
      .join("~");
    const previous = cwVisibleRef.current;
    cwVisibleRef.current = { ids, progress, data };
    if (!previous) return;
    if (previous.ids !== ids) {
      const before = new Set(previous.ids ? previous.ids.split("|") : []);
      const after = new Set(ids.split("|"));
      const added = [...after].some((id) => !before.has(id));
      const removed = [...before].some((id) => !after.has(id));
      cwMutation(added && removed ? "replace" : removed ? "removal" : added ? "insert" : "reorder");
    } else if (previous.progress !== progress) {
      cwMutation("progress");
    } else if (previous.data !== data) {
      cwMutation("enrichment");
    }
  }, [cwItems, cwHidden, nuvioProfileSwitching]);

  const cwBlock =
    cwHidden && !editMode ? null : (
      <div data-scroll-anchor="cw">
        {editMode && (
          <PinnedRowControls
            label={t("Continue Watching")}
            hidden={cwHidden}
            onToggleHidden={() => handleToggleHidden("cw")}
          />
        )}
        {!cwHidden && (
          <Profiled id="home.continue-watching">
            <CWSection
              signedIn={isNuvioProvider ? isNuvioProviderActive() && isNuvioSignedIn() : !!authKey}
              isNuvio={isNuvioProvider}
              items={cwItems}
              animeIdsVersion={animeIdsVersion}
              watchedSet={traktWatched}
              onDismiss={onDismissCw}
              onCopyCw={copyCurrentCw}
              onDismissAll={onDismissAllCw}
              loading={nuvioProfileSwitching}
            />
          </Profiled>
        )}
        {settings.homeNewEpisodes && !newEpisodesHidden && (
          <NewEpisodesSection
            episodes={newEpisodes}
            onDismissOne={dismissNewEpisode}
            onDismissAll={dismissAllNewEpisodes}
          />
        )}
      </div>
    );

  const showContinueWatchingFirst =
    !mobilePreview || cwTop || editMode || cwItems.length > 0 || newEpisodes.length > 0;
  const unmovedBlocks = useMemo(() => {
    const at = (spot: PinnedSpot) =>
      applyHomeRowCustomization(
        pinnedBlocks.filter(
          (row) => !placedOrder.includes(row.key) && pinnedSpot(row.key, mobilePreview) === spot,
        ),
        homeRowsCustom,
        editMode,
      );
    return { above: at("above"), below: at("below") };
  }, [pinnedBlocks, placedOrder, mobilePreview, homeRowsCustom, editMode]);

  const rowProps = {
    editMode,
    customization: homeRowsCustom,
    orderKeys,
    unmoved: unmovedAbove,
    onMove: handleMove,
    onToggleHidden: handleToggleHidden,
    onRename: handleRename,
    onToggleNumerals: handleToggleNumerals,
    onToggleHero: handleToggleHero,
    onLoadMore: loadMore,
    onDeleteCustomSource: handleDeleteCustomSource,
    onEditFolderImages: handleEditFolderImages,
    hideWatched: settings.hideWatchedInCatalogs,
    watchedSet: traktWatched,
    localWatched,
    stremioWatched: stremioWatchedIds,
    homeLanguages: settings.homeLanguages,
  };

  if (selfStarted !== null)
    recordRender("home.self-calculation-attempt", performance.now() - selfStarted);
  return (
    <main
      ref={scrollRef}
      data-home-page
      data-catalog-page={sceneHomeEnabled() || undefined}
      className="flex-1 overflow-y-auto overflow-x-hidden px-5 pt-24 pb-14 sm:px-8 lg:px-12 lg:pt-28"
    >
      <ScrollRootContext.Provider value={scrollRef}>
        <div
          {...contentDrag}
          className={`relative flex flex-col ${mobilePreview ? "gap-6" : "gap-12"}`}
        >
          {!editMode && <PosterScene />}
          {tmdbNudge && (
            <div
              className={
                nudgeOnHero ? "pointer-events-none absolute inset-x-0 top-0 z-30" : "relative z-30"
              }
            >
              <div className="pointer-events-auto">
                <TmdbNudge />
              </div>
              {nudgeOnHero && seasonalCorner("ms-auto me-5 mt-3")}
            </div>
          )}
          {editMode && (
            <HomeEditActions onLeave={() => setEditMode(false)}>
              <div className="pointer-events-auto max-w-full rounded-xl border border-edge-soft bg-canvas/95 px-3 py-2 shadow-[0_16px_40px_-12px_rgba(0,0,0,0.75)] backdrop-blur-md">
                <CustomizeBar
                  editMode={editMode}
                  customization={homeRowsCustom}
                  onToggleEdit={() => setEditMode((v) => !v)}
                  onReset={() => mutateHomeRows(resetHomeRows())}
                  onAddSource={() => setAddSourceModalOpen(true)}
                  availableListRows={availableListRows}
                  onAddListRow={handleAddListRow}
                  onTogglePlaySquare={handleTogglePlaySquare}
                  onToggleMoreInfo={handleToggleMoreInfo}
                  onToggleCwTop={handleToggleCwTop}
                  onToggleAddonNames={handleToggleAddonNames}
                />
              </div>
            </HomeEditActions>
          )}
          {cwTop && cwBlock}
          {heroShown && (
            <div
              data-scroll-anchor="hero"
              data-tv-hero-zone
              className={`relative ${heroFull && !mobilePreview ? `${cwTop ? "" : "-mt-24 lg:-mt-28"} -mb-12 harbor-hero-full` : ""}`}
            >
              {editMode && (
                <PinnedRowControls
                  label={t("Featured hero")}
                  hidden={false}
                  onToggleHidden={() => handleToggleHidden("hero")}
                />
              )}
              <Profiled id="home.hero">
                <HeroCarousel
                  slides={shownHeroSlides}
                  full={heroFull && !mobilePreview}
                  compact={mobilePreview}
                  fullQuality={settings.heroFullQuality}
                  playTrailers={settings.heroTrailers}
                  bottomAlign
                  playSquare={!!homeRowsCustom.playButtonSquare}
                  moreInfo={!!homeRowsCustom.secondaryMoreInfo}
                />
              </Profiled>
              {!mobilePreview && !editMode && (
                <div className="pointer-events-none absolute -bottom-3 end-5 z-20 flex justify-end [&>*]:pointer-events-auto">
                  <CustomizeBar
                    editMode={editMode}
                    customization={homeRowsCustom}
                    onToggleEdit={() => setEditMode((v) => !v)}
                    onReset={() => mutateHomeRows(resetHomeRows())}
                  />
                </div>
              )}
              {!mobilePreview && !nudgeOnHero && seasonalCorner("absolute end-5 top-5")}
            </div>
          )}
          {editMode && homeRowsCustom.hidden.includes("hero") && (
            <PinnedRowControls
              label={t("Featured hero")}
              hidden
              onToggleHidden={() => handleToggleHidden("hero")}
            />
          )}
          {!mobilePreview &&
            !editMode &&
            settings.homeMode !== "classic" &&
            homeRowsCustom.hidden.includes("hero") && (
              <div className="pointer-events-none absolute end-5 top-0 z-20 [&>*]:pointer-events-auto">
                <CustomizeBar
                  editMode={editMode}
                  customization={homeRowsCustom}
                  onToggleEdit={() => setEditMode((v) => !v)}
                  onReset={() => mutateHomeRows(resetHomeRows())}
                />
              </div>
            )}
          {(mobilePreview || seasonalInvitationPlacement === "below-hero" || !heroShown) &&
            seasonalInvitation}
          {noRows && asked === "failed" && (
            <NothingCame
              title={t("Couldn't load your catalogs")}
              onRetry={() => {
                setAsked("waiting");
                rebuildIfEmpty();
              }}
              pageListens
            />
          )}
          {!cwTop && showContinueWatchingFirst && cwBlock}
          <CustomizableRows rows={unmovedBlocks.above} {...rowProps} />
          {noRows && asked === "waiting" ? (
            Array.from({ length: 4 }).map((_, i) => (
              <RowSkeleton key={`skel-${i}`} tiled={isTvBuild() && usesBuiltInStyles(settings)} />
            ))
          ) : (
            <Profiled id="home.catalog-rows">
              <CustomizableRows rows={editMode ? editRows : visibleRows} {...rowProps} />
            </Profiled>
          )}
          {mobilePreview && (
            <>
              {!showContinueWatchingFirst && cwBlock}
              <CustomizableRows rows={unmovedBlocks.below} {...rowProps} />
              {!editMode && settings.homeMode !== "classic" && (
                <div className="self-start">
                  <CustomizeBar
                    editMode={editMode}
                    customization={homeRowsCustom}
                    onToggleEdit={() => setEditMode((v) => !v)}
                    onReset={() => mutateHomeRows(resetHomeRows())}
                  />
                </div>
              )}
            </>
          )}
        </div>
      </ScrollRootContext.Provider>
      <HomeActivity
        history={history}
        heroReady={heroReady}
        onReady={onReady}
        rebuildIfEmpty={rebuildIfEmpty}
        syncLibrary={syncLibrary}
      />
      {!(editMode && mobilePreview) && <BackToTop scrollRef={scrollRef} />}

      <AddSourceModal
        isOpen={isAddSourceModalOpen}
        onClose={() => setAddSourceModalOpen(false)}
        onSave={handleSaveCustomSources}
      />
    </main>
  );
});

function PinnedRowControls({
  label,
  hidden,
  onToggleHidden,
}: {
  label: string;
  hidden: boolean;
  onToggleHidden: () => void;
}) {
  return (
    <div className="mb-3 flex items-center justify-between gap-3 rounded-xl border border-edge-soft/60 bg-elevated/40 px-4 py-2">
      <span className="flex items-center gap-2 text-[13px] font-semibold text-ink">
        <span className="rounded-full bg-accent/15 px-2 py-0.5 text-[10px] uppercase tracking-[0.16em] text-accent">
          {t("Pinned")}
        </span>
        {label}
        {hidden && (
          <span className="text-[11.5px] font-normal text-ink-subtle">
            {t("· currently hidden")}
          </span>
        )}
      </span>
      <button
        type="button"
        onClick={onToggleHidden}
        className="h-8 rounded-md border border-edge-soft/60 bg-canvas/70 px-3 text-[12px] font-medium text-ink-muted transition-colors hover:bg-canvas hover:text-ink"
      >
        {hidden ? t("Show") : t("Hide")}
      </button>
    </div>
  );
}
