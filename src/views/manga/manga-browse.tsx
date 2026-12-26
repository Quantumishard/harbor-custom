import { ArrowDownToLine, BookCheck, ChevronDown, Clock3, Loader2, Sparkles } from "lucide-react";
import { chosen } from "@/lib/chosen";
import { Search } from "@/components/icons/search-icon";
import { isTvBuild } from "@/lib/platform";
import { VirtualGrid } from "@/components/virtual-grid";
import {
  memo,
  type RefObject,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useT } from "@/lib/i18n";
import { Row } from "@/components/row";
import {
  MANGA_PAGE,
  popularManga,
  popularMangaStream,
  searchMangaStream,
  type MangaSummary,
} from "@/lib/manga/api";
import { useMangaFavorites } from "@/lib/manga-favorites";
import { mangaSearchScore, rankMangaSearch } from "@/lib/manga/search-relevance";
import { useSessionState } from "@/lib/session-state";
import { useSettings } from "@/lib/settings";
import { usesBuiltInStyles } from "@/lib/theme";
import { subscribeMangaLibraryChanged } from "@/lib/manga/library-events";
import {
  activeMangaSource,
  activeMangaSourceId,
  listMangaSources,
  subscribeMangaSources,
} from "@/lib/manga/sources";
import type { SuwayomiSource } from "@/lib/manga/sources/suwayomi/provider";
import {
  bySuwayomiSourceOrder,
  loadSuwayomiSourceOrder,
  saveSuwayomiSourceOrder,
  subscribeSuwayomiSourceOrder,
} from "@/lib/manga/sources/suwayomi/source-order";
import {
  FAVORITES,
  ManageServersButton,
  SourceDropdown,
  TagDropdown,
} from "./manga-browse/filters";
import { BrowseEmpty, BrowseError, SkeletonGrid } from "./manga-browse/states";
import { AllExtensionsView, sourceDisplayName } from "./manga-browse/all-extensions";
import { ArrangeExtensions } from "./manga-browse/arrange-extensions";
import { searchExtensions } from "./manga-browse/extensions-search";
import { LanguageDropdown } from "./manga-browse/language-dropdown";
import {
  cachedSuwayomiSources,
  langFilterMatches,
  loadMangaLangFilter,
  subscribeMangaLangFilter,
} from "./manga-browse/langs";
import { MangaCard as MangaCardView } from "./manga-browse/manga-card";
import { useOpenTitle } from "./use-open-title";
import { PrivateReadingToggle } from "./private-reading-toggle";
import { useMangaDownloadsCount } from "@/lib/manga-downloads";

const MangaCard = memo(MangaCardView);

type Status = "loading" | "ready" | "error";
type SortMode = "latest" | "new" | "chapters";
type StatusFilter = "all" | "completed" | "ongoing";

const GRID = "repeat(auto-fill, minmax(150px, 1fr))";
const mangaKey = (manga: MangaSummary) => manga.id;
const mangaCover = (manga: MangaSummary) => manga.cover;
// A portrait cover, the title's two reserved lines and their gap.
const mangaRowHeight = (width: number) => width * 1.5 + 36 + 10;
type SearchResultGroup = { sourceId: string; name: string; items: MangaSummary[] };

export function MangaBrowse({
  scrollRef,
  active,
  onOpen,
  onManageSources,
  onOpenDownloads,
  onBrowseExtension,
  onOpenLibrary,
}: {
  scrollRef: RefObject<HTMLElement | null>;
  active: boolean;
  onOpen: (mangaId: string) => void;
  onManageSources: () => void;
  onOpenDownloads: () => void;
  onBrowseExtension: (source: SuwayomiSource) => void;
  onOpenLibrary?: () => void;
}) {
  const t = useT();
  const downloadsCount = useMangaDownloadsCount();
  const { settings } = useSettings();
  const [query, setQuery] = useSessionState<string>("manga.query", "");
  const [tagId, setTagId] = useSessionState<string>("manga.tag", "");
  const [sortMode, setSortMode] = useSessionState<SortMode>("manga.sort", "latest");
  const [statusFilter, setStatusFilter] = useSessionState<StatusFilter>("manga.status", "all");
  const { items: favItems } = useMangaFavorites();
  const { open: openTitle, missing } = useOpenTitle();
  const [items, setItems] = useState<MangaSummary[]>([]);
  const [searchGroups, setSearchGroups] = useState<SearchResultGroup[]>([]);
  const [status, setStatus] = useState<Status>("loading");
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(true);
  const [reloadTick, setReloadTick] = useState(0);
  const [orderedIds, setOrderedIds] = useState<string[]>(() =>
    loadSuwayomiSourceOrder(activeMangaSource()?.baseUrl ?? ""),
  );
  const [reorderSources, setReorderSources] = useState<SuwayomiSource[]>([]);
  const [orderRevision, setOrderRevision] = useState(0);

  const offsetRef = useRef(0);
  const seenRef = useRef(new Set<string>());
  const reqRef = useRef(0);
  const initialPending = useRef(false);
  const morePending = useRef(false);
  const searchAbort = useRef<AbortController | null>(null);
  const queryRef = useRef("");
  const tagRef = useRef("");
  queryRef.current = query;
  tagRef.current = tagId;

  const fetchPage = useCallback((offset: number) => {
    const q = queryRef.current.trim();
    const tag = tagRef.current || undefined;
    return q || tagRef.current
      ? searchMangaStream(q, offset, tag, () => {}, searchAbort.current?.signal)
      : popularManga(offset, tag);
  }, []);

  const fetchPageStream = useCallback(
    (offset: number, onChunk: (items: MangaSummary[]) => void, signal?: AbortSignal) => {
      const q = queryRef.current.trim();
      const tag = tagRef.current || undefined;
      return q || tagRef.current
        ? searchMangaStream(q, offset, tag, onChunk, signal)
        : popularMangaStream(offset, tag, onChunk);
    },
    [],
  );

  const reload = useCallback(() => setReloadTick((n) => n + 1), []);

  useEffect(
    () =>
      subscribeMangaLibraryChanged(() => {
        if (/(?:^|::)category:\d+$/.test(tagRef.current)) reload();
      }),
    [reload],
  );

  const sourceRef = useRef(activeMangaSourceId());
  const activeSource = activeMangaSource();
  const allExtensionsMode = tagId === "" && !query.trim() && activeSource?.kind === "suwayomi";
  const extensionsSearchMode = !!query.trim() && tagId === "" && activeSource?.kind === "suwayomi";

  useEffect(
    () =>
      subscribeMangaLangFilter(() => {
        if (activeMangaSource()?.kind !== "suwayomi" && activeMangaSourceId() !== "all") return;
        reload();
      }),
    [reload],
  );

  useEffect(
    () =>
      subscribeMangaSources(() => {
        const id = activeMangaSourceId();
        setOrderedIds(loadSuwayomiSourceOrder(activeMangaSource()?.baseUrl ?? ""));
        if (id === sourceRef.current) return;
        sourceRef.current = id;
        setTagId("");
        reload();
      }),
    [reload],
  );

  // The arrange modal lives here (parent), so re-read the per-server order here when
  // the active server changes. The parent remounts AllExtensionsView via `key`, but
  // this component state persists, so we resync the order on server switch.
  useEffect(
    () =>
      subscribeSuwayomiSourceOrder(() => {
        setOrderedIds(loadSuwayomiSourceOrder(activeMangaSource()?.baseUrl ?? ""));
        setOrderRevision((revision) => revision + 1);
      }),
    [],
  );

  useEffect(() => {
    const id = ++reqRef.current;
    searchAbort.current?.abort();
    searchAbort.current = null;
    initialPending.current = false;
    morePending.current = false;
    setLoadingMore(false);
    setSearchGroups([]);
    if (tagId === FAVORITES) {
      setItems([]);
      offsetRef.current = 0;
      setHasMore(false);
      setStatus("ready");
      return;
    }
    if (allExtensionsMode) {
      setItems([]);
      offsetRef.current = 0;
      setHasMore(false);
      setStatus("ready");
      return;
    }
    if (extensionsSearchMode) {
      setStatus("loading");
      setItems([]);
      setSearchGroups([]);
      offsetRef.current = 0;
      seenRef.current = new Set();
      setHasMore(false);
      const timer = window.setTimeout(() => {
        const config = { baseUrl: activeMangaSource()?.baseUrl ?? "" };
        void cachedSuwayomiSources(config)
          .then((all) => {
            if (id !== reqRef.current) return { okSources: 0, failedSources: 0 };
            const filtered = all
              .filter((source) =>
                langFilterMatches(loadMangaLangFilter(config.baseUrl), source.lang),
              )
              .sort(
                bySuwayomiSourceOrder(
                  loadSuwayomiSourceOrder(config.baseUrl),
                  (source) => source.id,
                  sourceDisplayName,
                ),
              );
            return searchExtensions(
              config,
              filtered,
              query.trim(),
              () => id !== reqRef.current,
              (source, chunk) => {
                if (id !== reqRef.current || chunk.length === 0) return;
                setStatus("ready");
                const fresh = chunk.filter((manga) => !seenRef.current.has(manga.id));
                fresh.forEach((manga) => seenRef.current.add(manga.id));
                if (!fresh.length) return;
                setItems((previous) => [...previous, ...fresh]);
                setSearchGroups((previous) => {
                  const index = previous.findIndex((group) => group.sourceId === source.id);
                  if (index === -1) {
                    return [
                      ...previous,
                      {
                        sourceId: source.id,
                        name: sourceDisplayName(source),
                        items: fresh,
                      },
                    ];
                  }
                  const next = [...previous];
                  next[index] = {
                    ...next[index],
                    items: [...next[index].items, ...fresh],
                  };
                  return next;
                });
              },
            );
          })
          .then(({ okSources }) => {
            if (id !== reqRef.current) return;
            setStatus(okSources > 0 ? "ready" : "error");
          })
          .catch(() => {
            if (id === reqRef.current) setStatus("error");
          });
      }, 350);
      return () => {
        window.clearTimeout(timer);
        if (reqRef.current === id) reqRef.current++;
      };
    }
    setStatus("loading");
    setItems([]);
    offsetRef.current = 0;
    seenRef.current = new Set();
    setHasMore(false);
    initialPending.current = true;
    const controller = new AbortController();
    searchAbort.current = controller;
    const timer = window.setTimeout(
      () => {
        let any = false;
        fetchPageStream(
          0,
          (chunk) => {
            if (id !== reqRef.current || chunk.length === 0) return;
            any = true;
            setStatus("ready");
            const fresh = chunk.filter((m) => !seenRef.current.has(m.id));
            fresh.forEach((m) => seenRef.current.add(m.id));
            if (fresh.length) setItems((prev) => [...prev, ...fresh]);
          },
          controller.signal,
        )
          .then((all) => {
            if (id !== reqRef.current) return;
            initialPending.current = false;
            offsetRef.current = MANGA_PAGE;
            setHasMore(all.length > 0);
            setStatus("ready");
          })
          .catch(() => {
            if (id !== reqRef.current) return;
            initialPending.current = false;
            if (any) return;
            setItems([]);
            setHasMore(false);
            setStatus("error");
          });
      },
      query.trim() ? 350 : 0,
    );
    return () => {
      controller.abort();
      window.clearTimeout(timer);
      if (reqRef.current === id) reqRef.current++;
    };
  }, [query, tagId, reloadTick, fetchPageStream, allExtensionsMode, extensionsSearchMode]);

  useEffect(() => {
    if (
      !active ||
      queryRef.current.trim() ||
      loadingMore ||
      initialPending.current ||
      status !== "ready" ||
      !hasMore ||
      items.length === 0
    )
      return;
    const id = reqRef.current;
    const next = offsetRef.current;
    const timer = window.setTimeout(() => {
      if (id === reqRef.current && !morePending.current) void fetchPage(next).catch(() => {});
    }, 600);
    return () => window.clearTimeout(timer);
  }, [active, status, hasMore, items.length, loadingMore, fetchPage]);

  const displayItems = useMemo<(MangaSummary & { sourceId?: string })[]>(() => {
    let list: (MangaSummary & { sourceId?: string })[];
    if (tagId === FAVORITES) {
      const qf = query.trim().toLowerCase();
      const favs = [...favItems.values()]
        .sort((a, b) => b.addedAt - a.addedAt)
        .map((e) => ({
          id: e.id,
          title: e.title,
          altTitle: e.altTitle,
          cover: e.cover,
          sourceId: e.sourceId,
        }));
      list = qf
        ? rankMangaSearch(
            favs.filter((m) => mangaSearchScore(m, qf) > 0),
            qf,
          )
        : favs;
    } else if (query.trim() && activeMangaSourceId() === "all") {
      // Stream results immediately, then put each arriving provider's results
      // in its configured slot; relevance only sorts inside a source.
      const sources = listMangaSources();
      const ranks = new Map(sources.map((source, index) => [source.id, index]));
      const extensionRanks = new Map(
        sources
          .filter((s) => s.kind === "suwayomi")
          .map(
            (s) =>
              [
                s.id,
                new Map(loadSuwayomiSourceOrder(s.baseUrl).map((id, index) => [id, index])),
              ] as const,
          ),
      );
      const rank = (id: string) => ranks.get(id) ?? Number.MAX_SAFE_INTEGER;
      const relevance = new Map(items.map((m) => [m.id, mangaSearchScore(m, query)]));
      list = [...items].sort((a, b) => {
        const [aSource, aId = ""] = a.id.split("::", 2);
        const [bSource, bId = ""] = b.id.split("::", 2);
        const diff = rank(aSource) - rank(bSource);
        if (diff !== 0 || aSource !== bSource) return diff;
        const ext = extensionRanks.get(aSource);
        if (ext) {
          const aExt = aId.split("~", 1)[0],
            bExt = bId.split("~", 1)[0];
          const diff =
            (ext.get(aExt) ?? Number.MAX_SAFE_INTEGER) - (ext.get(bExt) ?? Number.MAX_SAFE_INTEGER);
          if (diff || aExt !== bExt) return diff || aExt.localeCompare(bExt);
        }
        return (relevance.get(b.id) ?? 0) - (relevance.get(a.id) ?? 0);
      });
    } else if (query.trim()) {
      list = rankMangaSearch(items, query);
    } else {
      const favs: MangaSummary[] = [];
      const rest: MangaSummary[] = [];
      for (const manga of items) (favItems.has(manga.id) ? favs : rest).push(manga);
      list = favs.length ? [...favs, ...rest] : items;
    }

    if (statusFilter !== "all") {
      list = list.filter((manga) => mangaStatus(manga.status) === statusFilter);
    }
    if (sortMode === "new") {
      return [...list].sort((a, b) => (b.year ?? 0) - (a.year ?? 0));
    }
    if (sortMode === "chapters") {
      return [...list].sort((a, b) => chapterNumber(b.lastChapter) - chapterNumber(a.lastChapter));
    }
    return list;
  }, [items, favItems, tagId, query, sortMode, statusFilter, orderRevision, reloadTick]);

  // Search results follow the arranged extension order, with sources that have
  // no custom position falling in alphabetically after the ordered ones.
  const sortedSearchGroups = useMemo(
    () =>
      [...searchGroups].sort(
        bySuwayomiSourceOrder(
          orderedIds,
          (g) => g.sourceId,
          (g) => g.name,
        ),
      ),
    [searchGroups, orderedIds],
  );

  const loadMore = useCallback(() => {
    if (
      initialPending.current ||
      morePending.current ||
      loadingMore ||
      status !== "ready" ||
      !hasMore
    )
      return;
    const id = reqRef.current;
    morePending.current = true;
    setLoadingMore(true);
    fetchPage(offsetRef.current)
      .then((list) => {
        if (id !== reqRef.current) return;
        const fresh = list.filter((m) => !seenRef.current.has(m.id));
        fresh.forEach((m) => seenRef.current.add(m.id));
        if (fresh.length) setItems((prev) => [...prev, ...fresh]);
        offsetRef.current += MANGA_PAGE;
        morePending.current = false;
        setHasMore(fresh.length > 0);
        setLoadingMore(false);
      })
      .catch(() => {
        if (id !== reqRef.current) return;
        morePending.current = false;
        setHasMore(false);
        setLoadingMore(false);
      });
  }, [loadingMore, status, hasMore, fetchPage]);

  const sentinelRef = useRef<HTMLDivElement>(null);
  const loadMoreRef = useRef(loadMore);
  loadMoreRef.current = loadMore;
  // Recreate the observer only when the sentinel appears. Recreating it on every
  // loadingMore/items change makes it fire again while the sentinel is still in
  // view, which walks the whole source catalog without a scroll.
  const showSentinel =
    !initialPending.current && hasMore && status === "ready" && displayItems.length > 0;
  useEffect(() => {
    if (!showSentinel || !active) return;
    const el = sentinelRef.current;
    if (!el) return;
    const obs = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) loadMoreRef.current();
      },
      // An intermediate overflow clip defeats a viewport root's lookahead.
      {
        root: isTvBuild() ? scrollRef.current : null,
        // A page can end partway through a row. Start the next batch
        // while there is still time to mount and decode its first covers.
        rootMargin: isTvBuild() ? "0px 0px 2400px" : "800px 0px",
      },
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, [showSentinel, active, scrollRef]);

  const resolveFavorite = useCallback(
    (entry: MangaSummary & { sourceId?: string }) =>
      void openTitle(entry.id, entry.title, entry.altTitle, entry.sourceId),
    [openTitle],
  );
  const uniform =
    isTvBuild() &&
    tagId !== FAVORITES &&
    usesBuiltInStyles(settings) &&
    displayItems.every((item) => item.year == null);
  const resolveOpen = tagId === FAVORITES ? resolveFavorite : undefined;
  const renderCard = useCallback(
    (m: (typeof displayItems)[number], _index: number, width?: number) => (
      <MangaCard
        key={uniform ? undefined : m.id}
        cardWidth={width}
        manga={m}
        onOpen={onOpen}
        resolveOpen={resolveOpen}
        missing={tagId === FAVORITES && missing.has(m.id)}
      />
    ),
    [uniform, onOpen, tagId, resolveOpen, missing],
  );

  const emptyKind = tagId === FAVORITES ? "favorites" : query.trim() || tagId ? "search" : "source";

  return (
    <div className="flex flex-col gap-7">
      <div data-manga-browse-controls className="flex flex-wrap items-center gap-3 mb-1">
        <div className="relative max-w-sm flex-1">
          <Search
            size={16}
            className="pointer-events-none absolute start-4 top-1/2 -translate-y-1/2 text-ink-subtle"
          />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t("Search manga...")}
            className="w-full rounded-full bg-elevated/40 py-2.5 ps-10 pe-4 text-[13.5px] text-ink placeholder:text-ink-subtle ring-1 ring-edge-soft/60 outline-none focus:ring-edge"
          />
        </div>
        <SourceDropdown />
        <TagDropdown tagId={tagId} onSelect={setTagId} onOpenLibrary={onOpenLibrary} />
        {activeSource?.kind === "suwayomi" && <LanguageDropdown />}
        <div className="ms-auto flex flex-wrap items-center gap-2">
          <PrivateReadingToggle />
          <button
            type="button"
            aria-label={t("Downloads")}
            onClick={onOpenDownloads}
            className="inline-flex h-10 shrink-0 items-center gap-2 rounded-lg border border-edge-soft bg-elevated/40 px-3 text-[13px] text-ink transition-colors hover:bg-elevated/70"
          >
            <ArrowDownToLine size={16} strokeWidth={2} />
            {t("Downloads")}
            {downloadsCount > 0 && (
              <span className="rounded-full bg-elevated px-2 py-0.5 text-[11.5px] font-semibold tabular-nums text-ink ring-1 ring-edge-soft">
                {downloadsCount}
              </span>
            )}
          </button>
          <ManageServersButton onClick={onManageSources} className="shrink-0" />
        </div>
      </div>
      <div className="-mt-3 flex flex-wrap items-center gap-2 border-b border-edge-soft/60 pb-4">
        {!allExtensionsMode ? (
          <>
            <FilterButton
              active={sortMode === "latest"}
              onClick={() => setSortMode("latest")}
              icon={<Clock3 size={14} />}
              label={t("Latest")}
            />
            <FilterButton
              active={sortMode === "new"}
              onClick={() => setSortMode("new")}
              icon={<Sparkles size={14} />}
              label={t("New releases")}
            />
            <FilterButton
              active={sortMode === "chapters"}
              onClick={() => setSortMode("chapters")}
              icon={<BookCheck size={14} />}
              label={t("Latest chapters")}
            />
            <span className="mx-1 h-5 w-px bg-edge-soft" />
            <FilterButton
              active={statusFilter === "completed"}
              onClick={() => setStatusFilter(statusFilter === "completed" ? "all" : "completed")}
              label={t("Completed")}
            />
            <FilterButton
              active={statusFilter === "ongoing"}
              onClick={() => setStatusFilter(statusFilter === "ongoing" ? "all" : "ongoing")}
              label={t("Ongoing")}
            />
          </>
        ) : (
          <div className="ms-auto">
            <ArrangeExtensions
              sources={reorderSources}
              order={orderedIds}
              onOrder={(ids) => {
                setOrderedIds(ids);
                saveSuwayomiSourceOrder(activeMangaSource()?.baseUrl ?? "", ids);
              }}
              onReset={() => {
                setOrderedIds([]);
                saveSuwayomiSourceOrder(activeMangaSource()?.baseUrl ?? "", []);
              }}
            />
          </div>
        )}
      </div>

      {allExtensionsMode ? (
        <AllExtensionsView
          key={activeSource?.id ?? ""}
          onOpen={onOpen}
          onBrowseExtension={onBrowseExtension}
          orderedIds={orderedIds}
          onSources={setReorderSources}
        />
      ) : extensionsSearchMode && sortedSearchGroups.length > 0 ? (
        <div className="flex flex-col gap-9">
          {sortedSearchGroups.map((group) => (
            <SearchGroupSection
              key={group.sourceId}
              name={group.name}
              items={rankMangaSearch(group.items, query)}
              onOpen={onOpen}
            />
          ))}
        </div>
      ) : status === "loading" ? (
        <SkeletonGrid />
      ) : status === "error" ? (
        <BrowseError onRetry={reload} onManageSources={onManageSources} />
      ) : displayItems.length === 0 ? (
        <BrowseEmpty kind={emptyKind} onRetry={reload} />
      ) : (
        <>
          {isTvBuild() ? (
            <div data-manga-browse-grid>
              <VirtualGrid
                items={displayItems}
                scrollRef={scrollRef}
                paused={!active}
                estimateRowHeight={288}
                gapY={28}
                overscan={2}
                getArtwork={mangaCover}
                uniformHeight={uniform ? mangaRowHeight : undefined}
                getKey={mangaKey}
                renderItem={renderCard}
              />
            </div>
          ) : (
            <div
              data-manga-browse-grid
              className="grid gap-x-4 gap-y-7"
              style={{ gridTemplateColumns: GRID }}
            >
              {displayItems.map((item, i) => renderCard(item, i))}
            </div>
          )}
          <div ref={sentinelRef} className="h-4" />
          {loadingMore && (
            <div className="flex justify-center py-6">
              <Loader2 className="h-6 w-6 animate-spin text-ink-subtle motion-reduce:animate-none" />
            </div>
          )}
          {!hasMore && (
            <p className="py-6 text-center text-[12.5px] text-ink-subtle">
              {t("That is everything from this source.")}
            </p>
          )}
        </>
      )}
    </div>
  );
}

function chapterNumber(value?: string): number {
  return Number(value?.match(/\d+(?:\.\d+)?/)?.[0]) || 0;
}

function mangaStatus(value?: string): StatusFilter {
  const status = value?.toLowerCase() ?? "";
  if (/complete|finished|ended/.test(status)) return "completed";
  if (/ongoing|publishing|releasing|serialization/.test(status)) return "ongoing";
  return "all";
}

function FilterButton({
  active,
  onClick,
  icon,
  label,
}: {
  active: boolean;
  onClick: () => void;
  icon?: ReactNode;
  label: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`inline-flex h-9 items-center gap-1.5 rounded-full px-3.5 text-[12.5px] font-semibold transition-colors ${
        active
          ? "bg-ink text-canvas"
          : "bg-elevated/40 text-ink-muted ring-1 ring-edge-soft/60 hover:bg-elevated hover:text-ink"
      }`}
      {...chosen(active)}
    >
      {icon}
      {label}
    </button>
  );
}

function SearchGroupSection({
  name,
  items,
  onOpen,
}: {
  name: string;
  items: MangaSummary[];
  onOpen: (id: string) => void;
}) {
  const [open, setOpen] = useState(true);
  return (
    <section className="flex flex-col gap-4">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        className="group flex w-fit items-center gap-1.5"
      >
        <ChevronDown
          size={14}
          strokeWidth={2.2}
          className={`shrink-0 text-ink-subtle transition-transform duration-200 ${open ? "" : "-rotate-90"}`}
        />
        <h3 className="font-medium tracking-tight text-ink transition-colors group-hover:text-ink-muted">
          {name}
        </h3>
      </button>
      <div className={open ? "" : "hidden"}>
        {/* Another search shows other titles, and its row begins at the left end. */}
        <Row min={140} scrollKey={`manga:search:${name}`} scrollAnchorKey={items[0]?.id ?? ""}>
          {items.map((manga) => (
            <MangaCard key={manga.id} manga={manga} onOpen={onOpen} />
          ))}
        </Row>
      </div>
    </section>
  );
}
