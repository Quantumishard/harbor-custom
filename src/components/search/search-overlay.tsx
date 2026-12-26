import { searchLocale } from "@/lib/search-locale";
import {
  ArrowLeft,
  Ellipsis,
  X,
  Loader2,
  CornerDownLeft,
  CalendarRange,
  Tag,
  Globe,
  Languages,
} from "lucide-react";
import { Search } from "@/components/icons/search-icon";
import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { isTauri } from "@tauri-apps/api/core";
import { createPortal } from "react-dom";
import { TvModalClose } from "@/components/tv-modal-close";
import { tvFocus } from "@/lib/keyboard-navigation";
import { useT } from "@/lib/i18n";
import type { Meta } from "@/lib/cinemeta";
import type { SearchIntent } from "@/lib/search";
import { useSearch } from "@/lib/search-context";
import { matchPersonForQuery } from "@/lib/search-top-match";
import { useView } from "@/lib/view";
import { MOVIE_GENRES, TV_GENRES } from "@/lib/feed/tags";
import { warmAnimeResolution } from "@/lib/anime-detect";
import { AnimeRow } from "./anime-row";
import { MangaRow } from "./manga-row";
import { MusicRow } from "./music-row";
import { EBookRow } from "./ebook-row";
import { SportsRow } from "./sports-row";
import { CharacterGroup } from "./character-group";
import { EmptyState } from "./empty-state";
import { LiveTvRow } from "./live-tv-row";
import { TopMatch, TopMatchPlaceholder } from "./top-match";
import { CollectionHitsRow } from "./collection-pane";
import { ExplorePane, type ExploreFrame } from "./explore-pane";
import { PersonTopMatch } from "./person-top-match";
import { PeopleRow } from "./people-row";
import { collectionForTitle, useCollectionHits } from "./use-collection-hits";
import { useHeldResults } from "./use-held-results";
import { RestoringResults } from "./result-list";
import { MetaList } from "./meta-list";
import { SearchFilterBar, type SearchFilter, type SearchFilterKey } from "./search-filter-bar";
import { requestMusicSearch } from "@/lib/music/navigation";
import { AddonHits } from "./addon-hits";
import { AddonResults } from "./addon-results";
import { MagnetCard } from "./magnet-card";
import { UrlCard } from "./url-card";
import { AiSearchSection } from "./ai-search-section";
import { AiModeButton } from "./ai-mode-button";
import { providerTabFor } from "@/lib/ai-models";
import { getSearchDisplayState } from "@/lib/search-display-state";
import { AiExampleHint, SEARCH_EXAMPLES } from "@/components/ai-example-hint";
import { useFrozenBackdrop } from "@/lib/scene/scene-page";
import { useSettings } from "@/lib/settings";
import { isMobilePhoneLayout } from "@/lib/platform";
import { pushBackHandler } from "@/lib/back-intercept";
import { topBackLayer } from "@/lib/back-layer";
import { useExitPresence } from "@/lib/use-exit-presence";
import { useWindowFullscreen } from "@/lib/use-window-fullscreen";
import { isMagnetInput, isDirectVideoUrl } from "@/lib/torrent/magnet";
import { useProfiles } from "@/lib/profiles";
import { useInstallFeatures, useInstallFeaturesReady } from "@/lib/features/install";
import { steamStoreQuery } from "@/lib/games/steam-store-search";
const GuideModal = lazy(() => import("./guide-modal").then((m) => ({ default: m.GuideModal })));
const SteamStoreSearch = lazy(() =>
  import("./steam-store-search").then((module) => ({ default: module.SteamStoreSearch })),
);

export function SearchOverlay() {
  const {
    open,
    setOpen,
    query,
    setQuery,
    results: found,
    status,
    clear,
    closeForNavigation,
    recordRecent,
    setAiHold,
  } = useSearch();
  const results = useHeldResults(
    found,
    !!found && !!matchPersonForQuery(found.people, found.query, found.topMatch),
  );
  const inputRef = useRef<HTMLInputElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const resultsBodyRef = useRef<HTMLDivElement>(null);
  const backdropRef = useRef<HTMLButtonElement>(null);
  const scrollMemory = useRef({ key: "", top: 0 });
  const backdropGesture = useRef<(() => void) | null>(null);
  const { openFilter, openMeta, openPerson, setView, topPath } = useView();
  const navigationOrigin = useRef<string | null>(null);
  const [explore, setExplore] = useState<ExploreFrame[]>([]);
  const t = useT();
  const [guideOpen, setGuideOpen] = useState(false);
  const [aiActive, setAiActive] = useState(false);
  const [aiMode, setAiMode] = useState(false);
  const [aiRunSignal, setAiRunSignal] = useState(0);
  const mobile = isMobilePhoneLayout();
  const [mediaFilter, setMediaFilter] = useState<SearchFilter>("all");
  const [filtersOpen, setFiltersOpen] = useState(false);
  const filtersButton = useRef<HTMLButtonElement>(null);
  const { activeProfile } = useProfiles();
  const { settings, update } = useSettings();
  const installFeatures = useInstallFeatures();
  const installFeaturesReady = useInstallFeaturesReady();
  const gamesEnabled = !mobile && installFeaturesReady && installFeatures.games;
  const musicEnabled = installFeaturesReady && installFeatures.music;
  const storeQuery =
    activeProfile?.kid || !gamesEnabled
      ? null
      : steamStoreQuery(query, settings.steamSearchShortcut);
  useEffect(() => {
    setMediaFilter("all");
    setFiltersOpen(false);
  }, [query]);
  useEffect(() => {
    if (open) return;
    setFiltersOpen(false);
    setGuideOpen(false);
  }, [open]);
  const { mounted, closing } = useExitPresence(open, 150);
  // The destination has its own entrance. Take the result tree out of the
  // same frames once navigation commits, while ordinary dismissal still fades.
  const present =
    (mounted || (mobile && open)) &&
    (open || navigationOrigin.current == null || navigationOrigin.current === topPath);
  useFrozenBackdrop(backdropRef, settings, present);
  const fullscreen = useWindowFullscreen();
  // The exit animation unmounts the panel; retain its position outside that DOM.
  const scrollKey = JSON.stringify([activeProfile?.id, query, mediaFilter, aiMode, explore]);
  useLayoutEffect(() => {
    const previousTop = scrollMemory.current.top;
    if (scrollMemory.current.key !== scrollKey) {
      scrollMemory.current = { key: scrollKey, top: 0 };
    }
    // Even writing zero forces Blink to lay out the freshly replaced tree.
    // The scroll listener already tracks whether a reset is needed.
    if (present && resultsBodyRef.current && (previousTop || scrollMemory.current.top)) {
      resultsBodyRef.current.scrollTop = scrollMemory.current.top;
    }
  }, [present, scrollKey]);

  useEffect(
    () => () => backdropGesture.current?.(),
    [open, closing, settings.dragAnywhere, fullscreen],
  );

  // Warm the anime identity resolution for the top match only — one resolution
  // per search, for the result the user is most likely to open.
  const topMatchId = results?.topMatch?.meta.id ?? "";
  useEffect(() => {
    const top = results?.topMatch?.meta;
    if (top) warmAnimeResolution(top);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [topMatchId]);

  const dismissFilters = () => {
    setFiltersOpen(false);
    filtersButton.current?.focus({ preventScroll: true });
  };

  const close = () => {
    backdropGesture.current?.();
    if (query.trim() && (results || status === "loading" || storeQuery !== null))
      recordRecent(query);
    setOpen(false);
  };

  const handleModalClose = () => {
    if (filtersOpen) {
      dismissFilters();
      return;
    }
    if (explore.length > 0) {
      setExplore((s) => s.slice(0, -1));
      return;
    }
    close();
  };

  const finishNavigation = useCallback(() => {
    navigationOrigin.current = topPath;
    closeForNavigation();
  }, [topPath, closeForNavigation]);
  const received = !!results;
  const commit = useCallback(() => {
    backdropGesture.current?.();
    if (query.trim() && received) recordRecent(query);
    finishNavigation();
  }, [query, received, recordRecent, finishNavigation]);

  useLayoutEffect(() => {
    if (!open) return;
    navigationOrigin.current = null;
    const prevFocused =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    if (mobile) inputRef.current?.focus({ preventScroll: true });
    const id = mobile
      ? undefined
      : window.setTimeout(() => {
          inputRef.current?.focus({ preventScroll: true });
          // The last search is still there; typing replaces it.
          inputRef.current?.select();
        }, 30);
    document.body.style.overflow = "hidden";
    return () => {
      if (id !== undefined) window.clearTimeout(id);
      document.body.style.overflow = "";
      if (prevFocused && document.body.contains(prevFocused)) {
        tvFocus(prevFocused);
      }
    };
  }, [mobile, open]);

  useLayoutEffect(() => {
    if (!mobile || !present) return;
    const viewport = window.visualViewport;
    const panel = panelRef.current;
    if (!viewport || !panel) return;
    const sync = () => {
      panel.style.setProperty("--search-visible-height", `${viewport.height}px`);
      panel.style.setProperty("--search-visible-top", `${viewport.offsetTop}px`);
    };
    sync();
    viewport.addEventListener("resize", sync);
    viewport.addEventListener("scroll", sync);
    return () => {
      viewport.removeEventListener("resize", sync);
      viewport.removeEventListener("scroll", sync);
    };
  }, [mobile, present]);

  useEffect(() => {
    if (!mobile || !open) return;
    return pushBackHandler(() => {
      handleModalClose();
      return true;
    });
  }, [mobile, open, filtersOpen, explore.length, query, results, status]);

  useEffect(() => {
    setExplore((s) => (s.length === 0 ? s : []));
  }, [query]);

  useEffect(() => {
    setAiHold(aiMode || storeQuery !== null);
  }, [aiMode, storeQuery !== null, setAiHold]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (document.activeElement?.closest("[data-harbor-context-layer]")) return;
      if (e.key !== "Escape") return;
      // A guide or picker opened from Search closes first and leaves Search open.
      if (topBackLayer()?.matches("[data-search-overlay]") === false) return;
      e.preventDefault();
      e.stopPropagation();
      handleModalClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, explore.length, filtersOpen]);

  // Modal Tab trap: cycle input -> actions -> results in DOM order. Native Tab
  // can skip result stops and drop focus onto the page behind the scrim, after
  // which arrows drive TV nav on the home page instead of the overlay.
  useEffect(() => {
    if (!open || closing || !mounted) return;
    const root = panelRef.current;
    if (!root) return;
    const tabbables = () =>
      Array.from(
        root.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ),
      ).filter((el) => el.tabIndex >= 0 && el.getClientRects().length > 0);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Tab" || e.defaultPrevented) return;
      if (!(e.target instanceof Node) || !root.contains(e.target)) return;
      const els = tabbables();
      if (els.length === 0) return;
      e.preventDefault();
      const idx = els.indexOf(document.activeElement as HTMLElement);
      const next = e.shiftKey
        ? idx <= 0
          ? els[els.length - 1]
          : els[idx - 1]
        : idx === -1 || idx === els.length - 1
          ? els[0]
          : els[idx + 1];
      next.focus();
    };
    root.addEventListener("keydown", onKeyDown);
    return () => root.removeEventListener("keydown", onKeyDown);
  }, [open, closing, mounted]);

  const trimmedQ = query.trim();
  const collectionsQuery =
    !trimmedQ || storeQuery !== null || isMagnetInput(trimmedQ) || isDirectVideoUrl(trimmedQ)
      ? ""
      : trimmedQ;
  const collectionHits = useCollectionHits(collectionsQuery);

  if (!present) return null;

  const beginDragOrClose = (e: React.MouseEvent) => {
    if (e.target !== e.currentTarget || e.button !== 0 || !open || closing) return;
    e.preventDefault();
    backdropGesture.current?.();
    const startX = e.clientX;
    const startY = e.clientY;
    const canDrag = isTauri() && settings.dragAnywhere && !fullscreen;
    let active = true;
    let moved = false;
    let dragStarted = false;
    const cleanup = () => {
      active = false;
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
      window.removeEventListener("blur", cleanup);
      if (backdropGesture.current === cleanup) backdropGesture.current = null;
    };
    const onMove = (ev: MouseEvent) => {
      if (!(ev.buttons & 1)) {
        cleanup();
        return;
      }
      if (dragStarted) return;
      const dx = Math.abs(ev.clientX - startX);
      const dy = Math.abs(ev.clientY - startY);
      if (dx <= 6 && dy <= 6) return;
      moved = true;
      if (!canDrag) return;
      dragStarted = true;
      import("@tauri-apps/api/window")
        .then(async ({ getCurrentWindow }) => {
          if (!active) return;
          const win = getCurrentWindow();
          if (await win.isFullscreen().catch(() => true)) return;
          // Releasing, closing or leaving the window cancels a pending native request.
          if (!active) return;
          cleanup();
          await win.startDragging();
        })
        .catch(() => {});
    };
    const onUp = (ev: MouseEvent) => {
      if (ev.button !== 0) return;
      cleanup();
      if (!moved) close();
    };
    backdropGesture.current = cleanup;
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
    window.addEventListener("blur", cleanup);
  };

  const pushExplore = (frame: ExploreFrame) => {
    if (query.trim()) recordRecent(query);
    setExplore((s) => [...s, frame]);
  };

  const exploreOpenDetail = (m: Meta) => {
    commit();
    openMeta(m);
  };

  const { currentResults, hasResults, noResults, tmdbUnavailable } = getSearchDisplayState(
    results,
    query,
    status,
  );

  const intentLabel = (intent: NonNullable<SearchIntent>) => {
    if (intent.kind === "year") return t("Movies from {year}", { year: intent.year });
    const genre = t(intent.genre);
    return intent.mediaType === "movie"
      ? t("{genre} movies", { genre })
      : t("{genre} shows", { genre });
  };

  const onIntent = () => {
    if (!intent) return;
    if (intent.kind === "genre") {
      const id = (intent.mediaType === "movie" ? MOVIE_GENRES : TV_GENRES)[intent.genre];
      if (typeof id === "number") {
        recordRecent(query);
        finishNavigation();
        openFilter({ kind: "genre", mediaType: intent.mediaType, name: intent.genre, id });
      }
      return;
    }
    if (intent.kind === "year") {
      recordRecent(query);
      finishNavigation();
      openFilter({ kind: "year", mediaType: "movie", value: intent.year });
      return;
    }
    recordRecent(query);
    finishNavigation();
    openFilter({
      kind: intent.kind,
      mediaType: intent.mediaType,
      name: intent.name,
      iso: intent.iso,
    });
  };

  const trimmed = query.trim();
  const filterCounts: Partial<Record<SearchFilterKey, number>> = currentResults
    ? {
        movies: currentResults.movies.length,
        shows: currentResults.series.length,
        people: currentResults.people.length,
        live: currentResults.liveTv.length,
        anime: currentResults.anime.length,
        manga: currentResults.manga.length,
        music: currentResults.music.length,
        ebooks: currentResults.ebooks.length,
        sports: currentResults.sports.length,
      }
    : {};
  const addonFilter = mediaFilter.startsWith("addon:") ? mediaFilter.slice(6) : null;
  const showKind = (key: SearchFilterKey) =>
    !addonFilter && (mediaFilter === "all" || mediaFilter === key);
  const addonPills = (currentResults?.addonGroups ?? []).map((group) => ({
    id: group.id,
    name: group.name,
    logo: group.logo,
    count: group.metas.length,
  }));
  const shownAddonGroups = (currentResults?.addonGroups ?? []).filter(
    (group) => !addonFilter || group.id === addonFilter,
  );
  const personMatch = matchPersonForQuery(
    currentResults?.people,
    trimmed,
    currentResults?.topMatch,
  );
  const magnetInput = !!trimmed && isMagnetInput(trimmed);
  const urlInput = !!trimmed && !magnetInput && isDirectVideoUrl(trimmed);
  const directInput = magnetInput || urlInput;
  const intent =
    trimmed && !directInput && !aiMode && storeQuery === null
      ? (currentResults?.intent ?? searchLocale(trimmed))
      : null;
  const mobileFiltersAvailable =
    mobile &&
    !!trimmed &&
    !directInput &&
    !aiMode &&
    !aiActive &&
    explore.length === 0 &&
    Object.values(filterCounts).filter((count) => count > 0).length +
      addonPills.filter((addon) => addon.count > 0).length >=
      2;
  const visibleTopMatch = mediaFilter === "all" && !personMatch ? currentResults?.topMatch : null;
  const includeOtherResults = mediaFilter === "all";

  return createPortal(
    <div
      ref={panelRef}
      className={`fixed inset-0 z-[200] flex flex-col overflow-clip ${closing ? "pointer-events-none" : ""}`}
      role="dialog"
      aria-modal="true"
      aria-label={t("Search")}
      data-search-overlay="true"
      data-mobile-search={mobile ? "" : undefined}
      data-tv-focus-scope={closing ? undefined : "true"}
    >
      {!mobile && <TvModalClose onClose={handleModalClose} label={t("Close search")} />}
      <button
        tabIndex={-1}
        aria-label={t("Close search")}
        onMouseDown={beginDragOrClose}
        ref={backdropRef}
        className={`harbor-search-backdrop no-press absolute -inset-6 cursor-default ${
          closing ? "harbor-search-scrim-out" : "harbor-search-scrim-in"
        }`}
      />

      <div
        onMouseDown={beginDragOrClose}
        data-search-frame
        className="relative mx-auto flex h-full w-full max-w-[1200px] flex-col px-6 py-6 sm:px-10 sm:py-10"
      >
        <div
          className={`modal-panel relative flex max-h-full min-h-0 flex-col overflow-hidden rounded-2xl border border-transparent bg-elevated/70 shadow-[0_24px_80px_-30px_rgba(0,0,0,0.7)] ${
            closing ? "harbor-search-panel-out" : "harbor-search-panel-in"
          }`}
        >
          <div
            data-tv-focus-container
            data-search-toolbar
            className="flex shrink-0 items-center gap-3 border-b border-edge-soft/60 px-6"
          >
            {mobile ? (
              <button
                type="button"
                aria-label={t("Back")}
                onClick={handleModalClose}
                className="mobile-search-control"
              >
                <ArrowLeft size={20} className="dir-icon" />
              </button>
            ) : (
              <Search
                size={22}
                className={`shrink-0 transition-colors ${aiMode ? "text-accent" : "text-ink-muted"}`}
                strokeWidth={1.9}
              />
            )}
            <div className="relative min-w-0 flex-1">
              <input
                ref={inputRef}
                type="text"
                aria-label={mobile ? t("Search Harbor") : undefined}
                enterKeyHint={mobile ? "search" : undefined}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Escape") {
                    e.preventDefault();
                    e.stopPropagation();
                    handleModalClose();
                    return;
                  }
                  if (e.key === "Enter" && storeQuery !== null) {
                    e.preventDefault();
                    panelRef.current
                      ?.querySelector<HTMLAnchorElement>(".steam-store-result-title")
                      ?.focus();
                    return;
                  }
                  if (e.key === "Enter" && e.shiftKey) {
                    if (!query.trim()) return;
                    e.preventDefault();
                    if (!aiMode) setAiMode(true);
                    setAiRunSignal((n) => n + 1);
                    return;
                  }
                  if (e.key !== "Enter") return;
                  if (mobile) {
                    e.preventDefault();
                    e.currentTarget.blur();
                    if (!aiMode) return;
                  }
                  if (aiMode) {
                    if (query.trim()) {
                      e.preventDefault();
                      setAiRunSignal((n) => n + 1);
                    }
                    return;
                  }
                  if (intent?.kind === "country" || intent?.kind === "language") {
                    e.preventDefault();
                    onIntent();
                    return;
                  }
                  if (personMatch && includeOtherResults) {
                    e.preventDefault();
                    pushExplore({ kind: "person", id: personMatch.id, name: personMatch.name });
                    return;
                  }
                  if (visibleTopMatch) {
                    e.preventDefault();
                    const meta = visibleTopMatch.meta;
                    commit();
                    openMeta(meta);
                  }
                }}
                placeholder={
                  storeQuery !== null
                    ? t("games.storeSearch.empty")
                    : aiMode
                      ? ""
                      : t(
                          mobile
                            ? "Search Harbor"
                            : "Search movies, shows, people, genres, years...",
                        )
                }
                className="h-16 w-full bg-transparent text-[20px] text-ink placeholder:text-ink-subtle focus:outline-none sm:text-[22px]"
                spellCheck={false}
                autoComplete="off"
                data-tv-text-auto="true"
              />
              {aiMode && storeQuery === null && (
                <AiExampleHint
                  hidden={query.trim().length > 0}
                  examples={SEARCH_EXAMPLES}
                  prefix=""
                  sizeClass={mobile ? "ps-3 text-[14px]" : "text-[20px] sm:text-[22px]"}
                />
              )}
            </div>
            {status === "loading" && storeQuery === null && (
              <Loader2 size={18} className="shrink-0 animate-spin text-ink-subtle" />
            )}
            {!mobile && <Hint />}
            {storeQuery === null && (settings.aiSearchKey.trim() || settings.aiGroqKey.trim()) && (
              <AiModeButton
                active={aiMode}
                currentModel={settings.aiSearchModel}
                onToggle={() => setAiMode((v) => !v)}
                onSelectModel={(id) => {
                  update({ aiSearchModel: id, aiSearchProvider: providerTabFor(id) });
                  setAiMode(true);
                }}
              />
            )}
            {query && (
              <button
                type="button"
                aria-label={t("Clear")}
                onClick={() => {
                  clear();
                  if (mobile) inputRef.current?.focus();
                }}
                className="flex h-10 w-10 items-center justify-center rounded-full text-ink-subtle transition-[color,background-color,transform] duration-150 hover:bg-canvas/60 hover:text-ink active:scale-90"
              >
                <X size={18} strokeWidth={2.2} />
              </button>
            )}
            {mobileFiltersAvailable && (
              <button
                ref={filtersButton}
                type="button"
                className="mobile-search-control"
                aria-label={t("Filters")}
                aria-expanded={filtersOpen}
                aria-controls="mobile-search-filters"
                data-filter-active={mediaFilter !== "all" || undefined}
                onClick={() => {
                  inputRef.current?.blur();
                  setFiltersOpen((value) => !value);
                }}
              >
                <Ellipsis size={22} />
              </button>
            )}
          </div>

          {mobileFiltersAvailable && filtersOpen && (
            <div id="mobile-search-filters" className="mobile-search-filter-panel">
              <div className="mb-2 flex items-center justify-between font-semibold">
                {t("Filters")}
                <button
                  type="button"
                  className="mobile-search-control"
                  aria-label={t("Close filters")}
                  onClick={dismissFilters}
                >
                  <X size={18} />
                </button>
              </div>
              <SearchFilterBar
                counts={filterCounts}
                addons={addonPills}
                value={mediaFilter}
                onChange={(value) => {
                  setMediaFilter(value);
                  dismissFilters();
                }}
              />
            </div>
          )}
          <div
            ref={resultsBodyRef}
            onScroll={(event) => {
              if (open && !closing && scrollMemory.current.key === scrollKey) {
                scrollMemory.current.top = event.currentTarget.scrollTop;
              }
            }}
            className="harbor-search-body relative isolate min-h-0 overflow-x-hidden overflow-y-auto px-7 py-6 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
          >
            {storeQuery !== null ? (
              <Suspense fallback={<p role="status">{t("common.loading")}</p>}>
                <SteamStoreSearch
                  key={activeProfile?.id ?? "default"}
                  profile={activeProfile?.id ?? "default"}
                  query={storeQuery}
                  active={open && !closing}
                  onAction={() => recordRecent(query)}
                />
              </Suspense>
            ) : explore.length > 0 ? (
              <ExplorePane
                key={explore.length}
                frame={explore[explore.length - 1]}
                depth={explore.length}
                tmdbKey={settings.tmdbKey}
                onBack={() => setExplore((s) => s.slice(0, -1))}
                onOpenPerson={(id, name) => pushExplore({ kind: "person", id, name })}
                onOpenTitle={(m) => pushExplore({ kind: "title", meta: m })}
                onOpenDetail={exploreOpenDetail}
                onOpenPersonDetail={(id) => {
                  commit();
                  openPerson(id);
                }}
                onOpenMusic={
                  musicEnabled
                    ? (q) => {
                        commit();
                        requestMusicSearch(q);
                        setView("music");
                      }
                    : undefined
                }
              />
            ) : (
              <>
                {!trimmed && <EmptyState onClose={close} onOpenGuide={() => setGuideOpen(true)} />}

                {magnetInput && (
                  <div className="harbor-search-section mb-5">
                    <MagnetCard raw={trimmed} onClose={commit} />
                  </div>
                )}

                {urlInput && (
                  <div className="harbor-search-section mb-5">
                    <UrlCard raw={trimmed} onClose={commit} />
                  </div>
                )}

                {intent && (
                  <button
                    onClick={onIntent}
                    className="harbor-search-section mb-5 flex h-14 w-full items-center gap-3 rounded-2xl border border-accent/40 bg-accent/10 px-5 text-start transition-colors hover:bg-accent/15"
                  >
                    <span className="flex h-9 w-9 items-center justify-center rounded-full bg-accent/20 text-accent">
                      {intent.kind === "country" ? (
                        <Globe size={16} />
                      ) : intent.kind === "language" ? (
                        <Languages size={16} />
                      ) : intent.kind === "year" ? (
                        <CalendarRange size={16} strokeWidth={2.1} />
                      ) : (
                        <Tag size={16} strokeWidth={2.1} />
                      )}
                    </span>
                    <span className="flex flex-col">
                      <span className="text-[11px] font-semibold uppercase tracking-[0.18em] text-accent">
                        {t("Browse")}
                      </span>
                      <span className="text-[15px] font-semibold text-ink">
                        {intent.kind === "year" || intent.kind === "genre"
                          ? intentLabel(intent)
                          : intent.label}
                      </span>
                    </span>
                    <CornerDownLeft size={15} className="ms-auto text-ink-subtle" />
                  </button>
                )}

                {tmdbUnavailable && !directInput && !aiActive && !aiMode && (
                  <div className="harbor-search-section mb-5 rounded-2xl border border-edge-soft bg-elevated/60 px-5 py-4 text-[13px] text-ink-muted">
                    {hasResults
                      ? t("TMDB is temporarily unavailable, so these results may be incomplete.")
                      : t("TMDB is temporarily unavailable. Try your search again shortly.")}
                  </div>
                )}

                {trimmed && !directInput && (
                  <AiSearchSection
                    query={trimmed}
                    aiMode={aiMode}
                    onClose={commit}
                    onActive={setAiActive}
                    runSignal={aiRunSignal}
                  />
                )}

                {trimmed &&
                  !directInput &&
                  hasResults &&
                  !aiActive &&
                  !aiMode &&
                  currentResults && (
                    <RestoringResults
                      value={scrollMemory.current.key === scrollKey && scrollMemory.current.top > 0}
                    >
                      <div className="harbor-search-section flex flex-col gap-6 pb-2">
                        {!mobile && (
                          <SearchFilterBar
                            counts={filterCounts}
                            addons={addonPills}
                            value={mediaFilter}
                            onChange={setMediaFilter}
                          />
                        )}
                        {mediaFilter === "all" &&
                          !personMatch &&
                          currentResults.topMatchPending && <TopMatchRoom />}
                        {mediaFilter === "all" && personMatch ? (
                          <PersonTopMatch
                            person={personMatch}
                            onClose={commit}
                            onOpenPerson={(p) =>
                              pushExplore({ kind: "person", id: p.id, name: p.name })
                            }
                          />
                        ) : mediaFilter !== "all" ? null : !currentResults.topMatch ? (
                          status === "loading" &&
                          currentResults.movies.length + currentResults.series.length > 0 && (
                            <TopMatchPlaceholder />
                          )
                        ) : (
                          currentResults.topMatch && (
                            <TopMatch
                              match={currentResults.topMatch}
                              onClose={commit}
                              collection={(() => {
                                const hit = collectionForTitle(
                                  currentResults.topMatch.meta.name,
                                  collectionHits,
                                );
                                return hit
                                  ? {
                                      name: hit.name,
                                      onOpen: () =>
                                        pushExplore({
                                          kind: "collection",
                                          id: hit.id,
                                          name: hit.name,
                                          image: hit.image,
                                        }),
                                    }
                                  : undefined;
                              })()}
                            />
                          )
                        )}
                        <LiveTvRow
                          items={showKind("live") ? currentResults.liveTv : []}
                          onClose={commit}
                        />
                        {includeOtherResults && (
                          <AddonHits hits={currentResults.addons} onClose={commit} />
                        )}
                        <PeopleRow
                          people={
                            !showKind("people")
                              ? []
                              : personMatch
                                ? currentResults.people.filter((p) => p.id !== personMatch.id)
                                : currentResults.people
                          }
                          onClose={commit}
                          onOpenPerson={(p) =>
                            pushExplore({ kind: "person", id: p.id, name: p.name })
                          }
                        />
                        <div
                          className={`grid gap-8 ${
                            showKind("movies") && showKind("shows") ? "lg:grid-cols-2" : ""
                          }`}
                        >
                          <MetaList
                            title={t("Movies")}
                            items={
                              showKind("movies")
                                ? mobile
                                  ? currentResults.movies.filter(
                                      (meta) => meta.id !== visibleTopMatch?.meta.id,
                                    )
                                  : currentResults.movies
                                : []
                            }
                            onClose={commit}
                            stagger={!mobile}
                          />
                          <MetaList
                            title={t("Series")}
                            items={
                              showKind("shows")
                                ? mobile
                                  ? currentResults.series.filter(
                                      (meta) => meta.id !== visibleTopMatch?.meta.id,
                                    )
                                  : currentResults.series
                                : []
                            }
                            onClose={commit}
                            stagger={!mobile}
                          />
                        </div>
                        {includeOtherResults && collectionHits.length > 0 && (
                          <CollectionHitsRow
                            hits={collectionHits}
                            onOpen={(h) =>
                              pushExplore({
                                kind: "collection",
                                id: h.id,
                                name: h.name,
                                image: h.image,
                              })
                            }
                          />
                        )}
                        <AnimeRow
                          items={showKind("anime") ? currentResults.anime : []}
                          onClose={commit}
                        />
                        <MangaRow
                          items={showKind("manga") ? currentResults.manga : []}
                          onClose={commit}
                        />
                        <MusicRow
                          items={showKind("music") ? currentResults.music : []}
                          onClose={commit}
                        />
                        <EBookRow
                          items={showKind("ebooks") ? currentResults.ebooks : []}
                          onClose={commit}
                        />
                        <SportsRow
                          items={showKind("sports") ? currentResults.sports : []}
                          onClose={commit}
                        />
                        {includeOtherResults && (
                          <CharacterGroup items={currentResults.characters} onClose={commit} />
                        )}
                        <AddonResults groups={shownAddonGroups} onClose={commit} />
                      </div>
                    </RestoringResults>
                  )}

                {noResults && !intent && !directInput && !aiActive && !aiMode && (
                  <div className="harbor-search-section flex flex-col items-center gap-3 py-12 text-center">
                    <span className="text-[17px] font-semibold text-ink">
                      {t('No matches for "{query}"', { query: trimmed })}
                    </span>
                    <span className="max-w-[44ch] text-[14px] text-ink-muted">
                      {t(
                        'Try a different spelling, a person\'s name, a year like "1972", or a genre like "Horror".',
                      )}
                    </span>
                  </div>
                )}

                {trimmed && !directInput && !aiMode && !results && status !== "done" && (
                  <LoadingRows />
                )}
              </>
            )}
          </div>
        </div>
      </div>
      {guideOpen && (
        <Suspense fallback={<p role="status">{t("common.loading")}</p>}>
          <GuideModal onClose={() => setGuideOpen(false)} />
        </Suspense>
      )}
    </div>,
    document.body,
  );
}

/** As high as the large first place, so that the lists do not move when somebody gets it. */
function TopMatchRoom() {
  return (
    <div
      aria-hidden
      data-search-top-match-room
      className="h-[190px] shrink-0 animate-pulse rounded-2xl bg-raised/50 ring-1 ring-edge-soft/40"
    />
  );
}

function LoadingRows() {
  return (
    <div className="harbor-search-section flex flex-col gap-3">
      <TopMatchRoom />
      {[0, 1, 2, 3].map((i) => (
        <div
          key={i}
          className="h-[60px] animate-pulse rounded-xl bg-raised/35 ring-1 ring-edge-soft/30"
          style={{ animationDelay: `${i * 90}ms` }}
        />
      ))}
    </div>
  );
}

function Hint() {
  const t = useT();
  return (
    <span className="hidden shrink-0 items-center gap-1 text-[11px] font-medium uppercase tracking-[0.16em] text-ink-subtle sm:flex">
      <kbd className="rounded-md border border-edge-soft bg-canvas/60 px-1.5 py-0.5 font-mono text-[10px] text-ink-muted">
        {t("Esc")}
      </kbd>
    </span>
  );
}
