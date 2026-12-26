import { yieldToBrowser } from "@/lib/yield-to-browser";
import {
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { isTvBuild } from "@/lib/platform";
import { MOVIE_GENRES } from "@/lib/feed/tags";
import { metaLooksAnime } from "@/lib/anime-detect";
import type { Meta } from "@/lib/cinemeta";
import { useParental } from "@/lib/parental";
import { searchAll, searchAnime, searchCinemeta, type SearchResults } from "@/lib/search";
import {
  createAddonSearchCatalogReader,
  searchAddonCatalogs,
  searchAddonGroups,
  mergeMetas,
  type AddonQuery,
} from "@/lib/search-addons";
import { searchAddonIndex } from "@/lib/search-addon-index";
import { getSearchDisplayState } from "@/lib/search-display-state";
import { searchPaintQueue, settleSearchSource } from "@/lib/search-request-guard";
import { normalizeSearchQuery } from "@/lib/search-query";
import { orderedMetadataAddons } from "@/lib/metadata-addons";
import { addonKeyFromSource } from "@/lib/metadata-sources";
import {
  addonsBeforeTmdb,
  addonTopMatch,
  animeDuplicateFinder,
  animeTopMatch,
  exactTopMatch,
  prioritizedTopMatch,
  sameSearchTitle,
  titleKey,
  topMatchWithAnime,
} from "@/lib/search-top-match";
import { searchManga } from "@/lib/manga/api";
import type { MangaSummary } from "@/lib/manga/model";
import { searchSportsEvents, type SportsEventHit } from "@/lib/sports/search-events";
import { anilistCharacterSearch, type CharacterHit } from "@/lib/anilist/character";
import { subscribeInstalledAddons } from "@/lib/addon-store";
import { gatherCatalogAddons, type Addon } from "@/lib/addons";
import { useAuth } from "@/lib/auth";
import { useProfiles, type Profile } from "@/lib/profiles";
import { useSettings } from "@/lib/settings";
import { effectiveBinding, eventToBinding } from "@/lib/hotkeys";
import { useInstallFeatures, useInstallFeaturesReady } from "@/lib/features/install";
import { isMagnetInput, isDirectVideoUrl } from "@/lib/torrent/magnet";
import { useView, type Frame } from "@/lib/view";

import {
  ActionsCtx,
  DataCtx,
  OpenCtx,
  type SearchActions,
  type SearchData,
  type SearchState,
} from "./search-context-state";

type SearchValue = SearchState & SearchActions;

// The value a consumer reads decides what a keystroke costs it. Kept in one context, every
// character typed re-rendered all sixteen consumers, `Shell` among them, which draws every
// kept-alive layer — so typing in the search box re-rendered the whole app. Splitting the
// stable actions from the open flag from the query data lets the chrome subscribe to just the
// slice it reads: opening the box or typing now leaves `Shell` and the nav alone.
export type { SearchData } from "./search-context-state";
const RECENT_PREFIX = "harbor.search.recent.";
/** One list for all profiles, before each had its own. The first profile keeps it. */
const SHARED_RECENT_KEY = "harbor.search.recent";
const MAX_RECENT = 8;
const SOURCE_TIMEOUT_MS = 60_000;
const TMDB_CACHE_TTL_MS = 60_000;
const SECONDARY_CACHE_TTL_MS = 60_000;
const MAX_CACHE_ENTRIES = 16;

type SearchCache<T> = Map<string, { expiresAt: number; result: T }>;

function cachedSearch<T>(
  cache: SearchCache<T>,
  key: string,
  ttlMs: number,
  signal: AbortSignal,
  load: () => Promise<T>,
  failed?: (result: T) => boolean,
): Promise<T> {
  const now = Date.now();
  for (const [cacheKey, value] of cache) {
    if (value.expiresAt <= now) cache.delete(cacheKey);
  }
  const cached = cache.get(key);
  if (cached) return Promise.resolve(cached.result);
  return load().then((result) => {
    signal.throwIfAborted();
    if (failed?.(result)) return result;
    if (cache.size >= MAX_CACHE_ENTRIES) {
      const oldest = cache.keys().next().value;
      if (oldest) cache.delete(oldest);
    }
    cache.set(key, { expiresAt: Date.now() + ttlMs, result });
    return result;
  });
}

type TitledMeta = { name?: string; releaseInfo?: string };

function dedupeByTitle<T extends TitledMeta>(list: T[]): T[] {
  const seen = new Map<string, T[]>();
  const out: T[] = [];
  for (const m of list) {
    const key = titleKey(m.name ?? "");
    if (!key) {
      out.push(m);
      continue;
    }
    const bucket = seen.get(key);
    if (!bucket) {
      seen.set(key, [m]);
      out.push(m);
      continue;
    }
    const year = (m.releaseInfo ?? "").slice(0, 4);
    const clashes = bucket.some((prev) => {
      const prevYear = (prev.releaseInfo ?? "").slice(0, 4);
      return !year || !prevYear || year === prevYear;
    });
    if (clashes) continue;
    bucket.push(m);
    out.push(m);
  }
  return out;
}

// An addon slot holds its installed-order position for the whole query. Appending on
// settle the way the addonGroups accumulator does would reorder the list every time a
// slow addon answered, and Big Picture indexes its rail rows by array position.
//
// These metas are never stripped against the fused rows the way addonGroups is. An
// addon whose every hit was promoted into Movies or Series still has to be able to
// say so under its own name, and stripping it is what made a well-matching addon
// look like it had answered with nothing.
function upsertAddonQuery(list: AddonQuery[], q: AddonQuery): AddonQuery[] {
  const at = list.findIndex((x) => x.id === q.id);
  if (at < 0) return [...list, q];
  const next = list.slice();
  next[at] = q;
  return next;
}

function loadRecent(profile: Profile | null): string[] {
  if (!profile) return [];
  try {
    const own = RECENT_PREFIX + profile.id;
    const shared = profile.isPrimary ? localStorage.getItem(SHARED_RECENT_KEY) : null;
    if (shared) {
      if (!localStorage.getItem(own)) localStorage.setItem(own, shared);
      localStorage.removeItem(SHARED_RECENT_KEY);
    }
    const raw = localStorage.getItem(own);
    if (!raw) return [];
    const arr = JSON.parse(raw);
    if (!Array.isArray(arr)) return [];
    const all = arr.filter((x): x is string => typeof x === "string");
    const clean = all.filter((x) => !isMagnetInput(x) && !isDirectVideoUrl(x)).slice(0, MAX_RECENT);
    if (clean.length !== all.length) saveRecent(profile.id, clean);
    return clean;
  } catch {
    return [];
  }
}

function saveRecent(profileId: string | null, items: string[]): void {
  if (!profileId) return;
  try {
    localStorage.setItem(RECENT_PREFIX + profileId, JSON.stringify(items.slice(0, MAX_RECENT)));
  } catch {
    /* noop */
  }
}

export function SearchProvider({ children }: { children: ReactNode }) {
  const { settings } = useSettings();
  const installFeatures = useInstallFeatures();
  // Until the native answer is here the store reports every component as installed. An optional
  // source is not asked before that, so no query is sent for a component that was left out.
  const installFeaturesReady = useInstallFeaturesReady();
  const mangaAllowed = settings.mangaEnabled && installFeaturesReady && installFeatures.manga;
  const { authKey } = useAuth();
  const { activeId, activeProfile } = useProfiles();
  const { hiddenTabs } = useParental();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [requestedQuery, setRequestedQuery] = useState("");
  const [results, setResults] = useState<SearchResults | null>(null);
  const [addonQueries, setAddonQueries] = useState<AddonQuery[]>([]);
  const [status, setStatus] = useState<SearchState["status"]>("idle");
  const [aiHold, setAiHold] = useState(false);
  const [allProvidersFailed, setAllProvidersFailed] = useState(false);
  const [retryNonce, setRetryNonce] = useState(0);
  const [recent, setRecent] = useState<string[]>(() => loadRecent(activeProfile));
  const tmdbCacheRef = useRef<SearchCache<SearchResults | null>>(new Map());
  const animeCacheRef = useRef<SearchCache<Awaited<ReturnType<typeof searchAnime>>>>(new Map());
  const cinemetaCacheRef = useRef<SearchCache<Awaited<ReturnType<typeof searchCinemeta>>>>(
    new Map(),
  );
  const addonsRef = useRef<{ key: string | null; addons: Promise<Addon[]> } | null>(null);
  const ensureAddons = useCallback((): Promise<Addon[]> => {
    if (addonsRef.current?.key === authKey) return addonsRef.current.addons;
    const addons = gatherCatalogAddons(authKey).catch(() => [] as Addon[]);
    addonsRef.current = { key: authKey, addons };
    return addons;
  }, [authKey]);

  useEffect(
    () =>
      subscribeInstalledAddons(() => {
        addonsRef.current = null;
        setRetryNonce((value) => value + 1);
      }),
    [],
  );

  const searching = useRef(activeId);
  useEffect(() => {
    if (searching.current === activeId) return;
    searching.current = activeId;
    setQuery("");
    setRecent(loadRecent(activeProfile));
  }, [activeId, activeProfile]);

  const excludeGenres = useMemo(() => {
    const ids: number[] = [];
    if (hiddenTabs.anime) ids.push(MOVIE_GENRES.Animation);
    return ids;
  }, [hiddenTabs.anime]);

  useEffect(() => {
    setRequestedQuery(query);
    setAllProvidersFailed(false);
    const trimmed = query.trim();
    if (!trimmed) {
      setResults(null);
      setAddonQueries([]);
      setStatus("idle");
      return;
    }
    if (aiHold) {
      setResults(null);
      setAddonQueries([]);
      setStatus("idle");
      return;
    }
    setResults(null);
    setAddonQueries([]);
    setStatus("typing");
    const animeAllowed = !hiddenTabs.anime && !settings.hideContent.anime;
    const franchiseAllowed = animeAllowed || mangaAllowed;
    const controller = new AbortController();
    const { signal } = controller;
    // A remote key can arrive just after the desktop delay. Launching a
    // provider fan-out between keys leaves throttled HTML searches queued
    // for partial titles, even after their results have become obsolete.
    const tv = isTvBuild();
    let paints: ReturnType<typeof searchPaintQueue> | undefined;
    const delay = tv ? 420 : 180;
    const debounce = window.setTimeout(() => {
      if (signal.aborted) return;
      setStatus("loading");
      const guard = <T,>(p: Promise<T>, fallback: T): Promise<T> =>
        settleSearchSource(p, fallback, SOURCE_TIMEOUT_MS, signal);
      const normalizedQuery = normalizeSearchQuery(trimmed);
      const tmdbCacheKey = [
        settings.tmdbKey,
        settings.addonOnlyMetadata,
        settings.searchTmdbTopMatch,
        settings.tmdbLanguage,
        settings.translateTitles,
        excludeGenres.join(","),
        normalizedQuery,
      ].join("\0");
      const explicitSearchChain = settings.metadataSources?.search ?? [];
      const configuredAddonOrder = (
        explicitSearchChain.length ? explicitSearchChain : (settings.metadataSources?.title ?? [])
      )
        .map(addonKeyFromSource)
        .filter((key): key is string => !!key);
      const metadataOrder = configuredAddonOrder.length
        ? configuredAddonOrder
        : settings.metadataAddonOrder;
      // Preserve the default addon order for fallback selection. The explicit
      // TMDB Top Match toggle takes precedence when TMDB returns a result.
      const searchChain = explicitSearchChain.length
        ? explicitSearchChain
        : ["__default_search_addons__", "tmdb"];
      let searchAddons: Addon[] = [];
      let hasMetadataAddon: boolean | null = null;
      const addonsP = ensureAddons().then((addons) => {
        signal.throwIfAborted();
        const metadata = orderedMetadataAddons(addons, metadataOrder);
        hasMetadataAddon = metadata.length > 0;
        const keys = new Set(metadata.map((addon) => addon.transportUrl));
        searchAddons = [...metadata, ...addons.filter((addon) => !keys.has(addon.transportUrl))];
        return searchAddons;
      });
      const tmdbPromise =
        settings.addonOnlyMetadata && !settings.searchTmdbTopMatch
          ? Promise.resolve(null)
          : guard<SearchResults | null>(
              cachedSearch(
                tmdbCacheRef.current,
                tmdbCacheKey,
                TMDB_CACHE_TTL_MS,
                signal,
                () =>
                  searchAll(settings.tmdbKey, trimmed, {
                    excludeGenres,
                    topMatchOnly: settings.addonOnlyMetadata,
                    signal,
                  }),
                (result) => !result || !!result.tmdbFailed,
              ),
              null,
            );
      // Queue the yields, not the requests. Scheduling every timer at once
      // lets older Chromium start all providers before the next input task.
      let turn: Promise<void> | undefined;
      const secondary = <T,>(start: () => Promise<T>, fallback: T) => {
        if (!tv) return guard(start(), fallback);
        turn = turn
          ? turn.then(() => (signal.aborted ? undefined : yieldToBrowser()))
          : yieldToBrowser();
        return guard(
          turn.then(() => (signal.aborted ? fallback : start())),
          fallback,
        );
      };
      const animePromise =
        animeAllowed && !settings.addonOnlyMetadata
          ? secondary(
              () =>
                cachedSearch(
                  animeCacheRef.current,
                  normalizedQuery,
                  SECONDARY_CACHE_TTL_MS,
                  signal,
                  () => searchAnime(trimmed, undefined, signal),
                ),
              [],
            )
          : Promise.resolve([]);
      const mangaPromise: Promise<MangaSummary[]> = mangaAllowed
        ? secondary(() => searchManga(trimmed), [])
        : Promise.resolve([]);
      const sportsPromise: Promise<SportsEventHit[]> = secondary(
        () => searchSportsEvents(trimmed, signal),
        [],
      );
      const charactersPromise: Promise<CharacterHit[]> = franchiseAllowed
        ? secondary(() => anilistCharacterSearch(trimmed, signal), [])
        : Promise.resolve([]);
      const readAddonCatalog = createAddonSearchCatalogReader(signal);
      const addonPromise = guard(
        addonsP.then((a) => searchAddonCatalogs(a, trimmed, readAddonCatalog)),
        { movies: [], series: [] },
      );
      const tvSlots = tv ? new Map<string, AddonQuery>() : undefined;
      let slotsChanged = false;
      const addonStates = new Map<string, AddonQuery["state"]>();
      // Addons may answer long after the other providers are done, so this is judged again each time.
      let judgeFailure = () => {};
      const addonGroupsPromise = guard(
        addonsP.then((a) =>
          searchAddonGroups(
            a,
            trimmed,
            (g) => {
              if (signal.aborted) return;
              acc.groups = [...acc.groups.filter((x) => x.id !== g.id), g];
              publish();
            },
            // Deliberately no settle path. The empty-settle guard below exists because
            // the 8s outer guard resolves [] and would wipe visible groups; addon slots
            // arrive only through this stream, so there is nothing for it to wipe.
            //
            // Pending slots must be visible even when the fused results are
            // still empty. On webOS merge them into the next provider frame.
            (q) => {
              if (signal.aborted) return;
              addonStates.set(q.id, q.state);
              judgeFailure();
              const metas = settings.hideContent.anime
                ? q.metas.filter((m) => !metaLooksAnime(m))
                : q.metas;
              const slot = { ...q, metas };
              if (tvSlots && paints) {
                tvSlots.set(q.id, slot);
                slotsChanged = true;
                paints.schedule();
              } else setAddonQueries((prev) => upsertAddonQuery(prev, slot));
            },
            readAddonCatalog,
            signal,
          ),
        ),
        [],
      );
      const cinemetaPromise: ReturnType<typeof searchCinemeta> = settings.addonOnlyMetadata
        ? Promise.resolve({ movies: [], series: [] })
        : secondary(
            () =>
              cachedSearch(
                cinemetaCacheRef.current,
                normalizedQuery,
                SECONDARY_CACHE_TTL_MS,
                signal,
                () => searchCinemeta(trimmed, signal),
                (result) => !!result.failed,
              ),
            { movies: [], series: [], failed: true },
          );
      let tmdbResult: SearchResults | null = null;
      const acc = {
        anime: [] as Awaited<typeof animePromise>,
        manga: [] as MangaSummary[],
        sports: [] as SportsEventHit[],
        characters: [] as CharacterHit[],
        addon: { movies: [], series: [] } as Awaited<typeof addonPromise>,
        cine: { movies: [], series: [] } as Awaited<typeof cinemetaPromise>,
        groups: [] as Awaited<typeof addonGroupsPromise>,
      };
      let settled = false;
      let found = false;
      const filmsPending = new Set(["tmdb", "cinemeta"]);
      let animePending = true;
      let addonsPending = true;
      let animeFirst: SearchResults["topMatch"] = null;
      let firstPlace: SearchResults["topMatch"] = null;
      // A guest has nobody who ranks the titles.
      const nobodyRanks = () => !settings.tmdbKey && hasMetadataAddon === false;
      // An empty answer changes nothing on a TV, except who can have the first place now.
      const opensFirstPlace = () =>
        (acc.anime.length > 0 && !animeFirst) || (nobodyRanks() && !firstPlace);
      let published = false;
      let localHits: SearchResults["addons"] | undefined;
      let resultsChanged = false;
      if (tv) paints = searchPaintQueue(flushFrame);
      function flushFrame() {
        if (signal.aborted) return false;
        if (slotsChanged && tvSlots) {
          slotsChanged = false;
          setAddonQueries([...tvSlots.values()]);
        }
        // A pending or failed addon alone changes its own slot. Rebuilding
        // the merged catalog would invalidate every unchanged search row.
        if (!resultsChanged && (!settled || published)) return false;
        resultsChanged = false;
        return flushResults();
      }
      function publish() {
        if (signal.aborted) return;
        if (paints) {
          resultsChanged = true;
          paints.schedule();
        } else flushResults();
      }
      function flushResults() {
        if (signal.aborted) return false;
        const base: SearchResults = tmdbResult ?? {
          query: trimmed,
          topMatch: null,
          people: [],
          movies: [],
          series: [],
          liveTv: [],
          anime: [],
          manga: [],
          music: [],
          ebooks: [],
          sports: [],
          characters: [],
          addonGroups: [],
          addons: [],
          intent: null,
        };
        const listedAsAnime = animeDuplicateFinder(acc.anime, metaLooksAnime);
        const notAnimeDupe = (m: Meta) => !listedAsAnime(m);
        const dropAnime = <T extends { id: string }>(list: T[]): T[] =>
          settings.hideContent.anime ? list.filter((m) => !metaLooksAnime(m)) : list;
        const foundMovies = dedupeByTitle(
          mergeMetas(
            settings.addonOnlyMetadata
              ? mergeMetas(acc.addon.movies, base.movies)
              : mergeMetas(base.movies, acc.addon.movies),
            acc.cine.movies,
          ),
        );
        const foundSeries = dedupeByTitle(
          mergeMetas(
            settings.addonOnlyMetadata
              ? mergeMetas(acc.addon.series, base.series)
              : mergeMetas(base.series, acc.addon.series),
            acc.cine.series,
          ),
        );
        const mergedMovies = dropAnime(foundMovies.filter(notAnimeDupe));
        const mergedSeries = dropAnime(foundSeries.filter(notAnimeDupe));
        const shown = new Set<string>([...mergedMovies, ...mergedSeries].map((m) => m.id));
        const dedupedGroups = acc.groups
          .map((g) => ({ ...g, metas: dropAnime(g.metas.filter((m) => !shown.has(m.id))) }))
          .filter((g) => g.metas.length > 0);
        const topMatchCandidates = dropAnime([
          ...acc.addon.movies,
          ...acc.addon.series,
          ...acc.groups.flatMap((group) => group.metas),
        ]);
        const addonTop = addonTopMatch(searchAddons, topMatchCandidates, trimmed, metadataOrder);
        const defaultSearchChain = searchChain[0] === "__default_search_addons__";
        const tmdbAt = searchChain.indexOf("tmdb");
        const beforeTmdb = defaultSearchChain
          ? metadataOrder
          : searchChain
              .slice(0, Math.max(0, tmdbAt))
              .map(addonKeyFromSource)
              .filter((key): key is string => !!key);
        const earlyAddons = defaultSearchChain
          ? searchAddons
          : addonsBeforeTmdb(searchAddons, searchChain);
        const earlyAddonTop = defaultSearchChain
          ? addonTop
          : earlyAddons.length > 0
            ? addonTopMatch(earlyAddons, topMatchCandidates, trimmed, beforeTmdb)
            : null;
        const configuredTop = prioritizedTopMatch({
          chain: searchChain,
          tmdbTop: settings.searchTmdbTopMatch ? base.topMatch : null,
          addonTop,
          earlyAddonTop,
          tmdbEnabled: settings.searchTmdbTopMatch,
        });
        const films = [foundMovies, foundSeries].map((list) => list.map((m) => m.name));
        const animeTop = animeFirst ?? animeTopMatch(acc.anime, trimmed, films);
        let topMatch = topMatchWithAnime(
          configuredTop,
          animeTop,
          trimmed,
          [...base.movies, ...base.series, ...acc.cine.movies, ...acc.cine.series],
          metaLooksAnime,
        );
        if (animeTop && topMatch === animeTop) {
          // A film can still take the place from an anime that would lose it to one with the typed
          // name. Until the film lists are here the first place stays as it is, and an anime that
          // got it keeps it, so that it changes once at most.
          const certain =
            filmsPending.size === 0 ||
            animeTopMatch(acc.anime, trimmed, [[trimmed]])?.meta.id === animeTop.meta.id;
          // A title of exactly the typed name keeps it as well, so when the best hit changes after
          // one took the place from the anime, the anime does not come back.
          const free = certain && !sameSearchTitle(firstPlace?.meta.name, trimmed);
          if (free) animeFirst = animeTop;
          topMatch = free ? animeTop : firstPlace;
        }
        // The typed name itself decides for a guest, once it is known that no anime and no add-on will.
        if (!topMatch && nobodyRanks() && !animePending) {
          topMatch = exactTopMatch(dropAnime(acc.cine.movies), dropAnime(acc.cine.series), trimmed);
        }
        firstPlace = topMatch;
        const topMatchPending =
          !topMatch &&
          (filmsPending.size > 0 || animePending || (addonsPending && hasMetadataAddon !== false));
        const next: SearchResults = {
          ...base,
          topMatch:
            settings.hideContent.anime && topMatch && metaLooksAnime(topMatch.meta)
              ? null
              : topMatch,
          topMatchPending,
          movies: mergedMovies,
          series: mergedSeries,
          liveTv: [],
          anime: acc.anime,
          manga: acc.manga,
          music: [],
          ebooks: [],
          sports: acc.sports,
          characters: acc.characters,
          addonGroups: dedupedGroups,
          addons: (localHits ??= searchAddonIndex(trimmed)),
        };
        // The first result takes the loading rows off the screen, so while lookups are pending it
        // has to have something to show. A source that is not queried answers before all others.
        const { hasResults, tmdbUnavailable } = getSearchDisplayState(next, trimmed, "loading");
        found = hasResults;
        if (!settled && !hasResults && !tmdbUnavailable && !next.intent) return false;
        published = true;
        setResults(next);
        return true;
      }
      // Local matches can appear before the first network response. Empty
      // providers don't change the snapshot we send to the TV renderer.
      if (tv) publish();
      void tmdbPromise.then((r) => {
        tmdbResult = r;
        filmsPending.delete("tmdb");
        publish();
      });
      void animePromise.then((a) => {
        acc.anime = a;
        animePending = false;
        if (!tv || acc.anime.length || opensFirstPlace()) publish();
      });
      void mangaPromise.then((m) => {
        acc.manga = m;
        if (!tv || acc.manga.length) publish();
      });
      void sportsPromise.then((s) => {
        acc.sports = s;
        if (!tv || acc.sports.length) publish();
      });
      void charactersPromise.then((c) => {
        acc.characters = c
          .map((ch) => ({
            ...ch,
            anime: animeAllowed ? ch.anime : [],
            manga: mangaAllowed ? ch.manga : [],
          }))
          .filter((ch) => ch.anime.length + ch.manga.length > 0);
        if (!tv || acc.characters.length) publish();
      });
      void addonPromise.then((a) => {
        acc.addon = a;
        addonsPending = false;
        if (!tv || acc.addon.movies.length || acc.addon.series.length || opensFirstPlace())
          publish();
      });
      void cinemetaPromise.then((c) => {
        acc.cine = c;
        filmsPending.delete("cinemeta");
        if (!tv || acc.cine.movies.length || acc.cine.series.length || opensFirstPlace()) publish();
      });
      void addonGroupsPromise.then((g) => {
        // The guard resolves to [] on timeout. Streamed groups are already correct,
        // so an empty settle must never wipe what the user can already see.
        if (g.length === 0) return;
        acc.groups = g;
        publish();
      });
      void Promise.all([
        tmdbPromise,
        animePromise,
        mangaPromise,
        charactersPromise,
        addonPromise,
        cinemetaPromise,
        addonGroupsPromise,
      ])
        // Nothing waits for these three, except the word that there are no matches.
        .then(() => (found ? null : sportsPromise))
        .then(() => {
          if (signal.aborted) return;
          settled = true;
          if (paints) {
            paints.cancel();
            flushFrame();
          } else if (!published) flushResults();
          const triedTmdb =
            !!settings.tmdbKey && (!settings.addonOnlyMetadata || settings.searchTmdbTopMatch);
          const triedCinemeta = !settings.addonOnlyMetadata && trimmed.length >= 2;
          const tmdbAnswered = tmdbResult && !tmdbResult.tmdbFailed && !tmdbResult.tmdbUnavailable;
          judgeFailure = () => {
            const states = [...addonStates.values()];
            setAllProvidersFailed(
              !!(triedTmdb || triedCinemeta || states.length) &&
                !(triedTmdb && tmdbAnswered) &&
                !(triedCinemeta && !acc.cine.failed) &&
                states.every((state) => state === "failed"),
            );
          };
          judgeFailure();
          setStatus("done");
        });
    }, delay);

    return () => {
      window.clearTimeout(debounce);
      paints?.cancel();
      controller.abort();
    };
  }, [
    query,
    aiHold,
    retryNonce,
    settings.tmdbKey,
    settings.addonOnlyMetadata,
    settings.searchTmdbTopMatch,
    settings.metadataAddonOrder,
    settings.metadataSources,
    settings.tmdbLanguage,
    settings.translateTitles,
    excludeGenres,
    hiddenTabs.anime,
    settings.hideContent.anime,
    settings.hideContent.adult,
    mangaAllowed,
    authKey,
  ]);

  const overlayKey = effectiveBinding("globalSearchOverlay", settings.hotkeys ?? {});
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (overlayKey && eventToBinding(e) === overlayKey) {
        e.preventDefault();
        setOpen((o) => !o);
        return;
      }
      // Once it is on screen the overlay closes itself, one step at a time.
      if (e.key === "Escape" && open && !document.querySelector("[data-search-overlay]")) {
        e.preventDefault();
        setOpen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, overlayKey]);

  const clear = useCallback(() => {
    setQuery("");
    setResults(null);
    setAddonQueries([]);
    setStatus("idle");
  }, []);

  // Re-runs the whole query. There is no per-addon re-entry point into
  // searchAddonGroups, and an addon row that says "Didn't answer" with nothing
  // to press is a dead band on a D-pad. TMDB comes back off its cache, so what
  // this actually costs is one more addon fan-out.
  const retry = useCallback(() => setRetryNonce((n) => n + 1), []);

  const recordRecent = useCallback(
    (q: string) => {
      const trimmed = q.trim();
      if (!trimmed) return;
      if (isMagnetInput(trimmed) || isDirectVideoUrl(trimmed)) return;
      setRecent((prev) => {
        const next = [
          trimmed,
          ...prev.filter((p) => p.toLowerCase() !== trimmed.toLowerCase()),
        ].slice(0, MAX_RECENT);
        saveRecent(activeId, next);
        return next;
      });
    },
    [activeId],
  );

  const removeRecent = useCallback(
    (q: string) => {
      setRecent((prev) => {
        const next = prev.filter((p) => p !== q);
        saveRecent(activeId, next);
        return next;
      });
    },
    [activeId],
  );

  const clearRecent = useCallback(() => {
    setRecent([]);
    saveRecent(activeId, []);
  }, [activeId]);

  const { navDepth, rootFrame } = useView();
  const restoreDepth = useRef<number | null>(null);
  const restoreRoot = useRef<Frame | null>(null);
  const armed = useRef(false);

  const closeForNavigation = useCallback(() => {
    restoreDepth.current = navDepth;
    restoreRoot.current = rootFrame;
    armed.current = false;
    setOpen(false);
  }, [navDepth, rootFrame]);

  useEffect(() => {
    const mark = restoreDepth.current;
    if (mark == null) return;
    if (navDepth > mark) {
      armed.current = true;
      return;
    }
    if (armed.current && navDepth <= mark) {
      restoreDepth.current = null;
      armed.current = false;
      if (rootFrame === restoreRoot.current) setOpen(true);
      restoreRoot.current = null;
    }
  }, [navDepth, rootFrame]);

  useEffect(() => {
    if (!open) return;
    restoreDepth.current = null;
    restoreRoot.current = null;
    armed.current = false;
  }, [open]);

  const actions = useMemo<SearchActions>(
    () => ({
      setOpen,
      setQuery,
      clear,
      closeForNavigation,
      recordRecent,
      removeRecent,
      clearRecent,
      setAiHold,
      retry,
    }),
    [setQuery, clear, closeForNavigation, recordRecent, removeRecent, clearRecent, retry],
  );

  const data = useMemo<SearchData>(
    // A new keystroke renders before the request effect resets the previous
    // response. Never expose a completed old search under the new query:
    // it drops the results surface and commits the wrong empty state.
    () =>
      query === requestedQuery
        ? { query, results, addonQueries, status, recent, allProvidersFailed }
        : {
            query,
            results: null,
            allProvidersFailed: false,
            addonQueries: [],
            status: query.trim() && !aiHold ? "typing" : "idle",
            recent,
          },
    [query, requestedQuery, aiHold, results, addonQueries, status, recent, allProvidersFailed],
  );

  return (
    <ActionsCtx.Provider value={actions}>
      <OpenCtx.Provider value={open}>
        <DataCtx.Provider value={data}>{children}</DataCtx.Provider>
      </OpenCtx.Provider>
    </ActionsCtx.Provider>
  );
}

/** Everything at once, for consumers that read across the slices (the overlay, results rows). */
export function useSearch(): SearchValue {
  const data = useContext(DataCtx);
  const actions = useContext(ActionsCtx);
  const open = useContext(OpenCtx);
  if (!data || !actions || open === null) throw new Error("useSearch outside SearchProvider");
  return { open, ...data, ...actions };
}

/** Just whether the box is open. Changes only on open/close, never on a keystroke. */
export function useSearchOpen(): boolean {
  const open = useContext(OpenCtx);
  if (open === null) throw new Error("useSearchOpen outside SearchProvider");
  return open;
}

/** The query and its results. Re-renders on every keystroke and every source that answers. */
export function useSearchData(): SearchData {
  const data = useContext(DataCtx);
  if (!data) throw new Error("useSearchData outside SearchProvider");
  return data;
}

/** The stable callbacks. Use this for chrome that only needs to open the box. */
export function useSearchActions(): SearchActions {
  const actions = useContext(ActionsCtx);
  if (!actions) throw new Error("useSearchActions outside SearchProvider");
  return actions;
}
