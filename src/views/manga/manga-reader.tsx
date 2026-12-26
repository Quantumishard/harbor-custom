import { useCallback, useEffect, useMemo, useRef, useState, useLayoutEffect } from "react";
import { createPortal } from "react-dom";
import { BookOpen, Bookmark, Download, EyeOff, LoaderCircle } from "lucide-react";
import type { MangaChapter } from "@/lib/manga/api";
import {
  loadReaderChapterUrls,
  preloadReaderChapter,
  takePreparedReaderChapter,
  warmReaderPages,
} from "./manga-reader/chapter-preload";
import {
  centeredScrollOffset,
  resolveReaderResume,
  viewportReadingPosition,
  type ReadingPosition,
} from "@/lib/manga/reading-position";
import { adaptivePreloadPlan, ReadingPace, stripPreloadCount } from "@/lib/manga/adaptive-preload";
import { chapterImageStatistics, chapterImageBlob } from "./manga-reader/chapter-image-cache";
import { pageHeadersFor } from "@/lib/manga/plugins/adapter";
import { isRtl, t, useT, useUiLanguage } from "@/lib/i18n";
import { downloadMangaPage } from "@/lib/manga-downloads";
import { invoke } from "@tauri-apps/api/core";
import { enhancePageForExport } from "@/lib/manga/upscale/export-page";
import {
  listMangaProgress,
  recordMangaChapterRead,
  recordMangaProgress,
  resumePageForChapter,
} from "@/lib/manga-progress";
import { clearMangaReading } from "@/lib/manga-reading-state";
import { setPrivateReaderPresence } from "@/lib/discord/presence";
import {
  getPrivateReading,
  setPrivateReading,
  usePrivateReading,
} from "@/lib/manga/private-reading";
import {
  subscribeMangaMatchRequest,
  normalizeTitle as normalizeMatchTitle,
  getMangaMatchEntry,
  type MangaMatchRequest,
} from "@/lib/manga-match";
import { anilistMangaAuthed } from "@/lib/manga/tracking-anilist";
import { malMangaAuthed } from "@/lib/manga/tracking-mal";
import type { MangaTracker } from "@/lib/manga/sync";
import { activeMangaSourceId, listMangaSources } from "@/lib/manga/sources";
import { useProfiles } from "@/lib/profiles";
import {
  effectiveBinding,
  findHotkeyMatch,
  formatBindingForDisplay,
  isBindingSet,
} from "@/lib/hotkeys";
import { useSettings } from "@/lib/settings";
import { useNightReading } from "@/lib/manga/use-night-reading";
import {
  toggleWindowFullscreen,
  enterWindowFullscreen,
  exitWindowFullscreen,
} from "@/lib/fullscreen-state";
import { useWindowFullscreen } from "@/lib/use-window-fullscreen";
import { ReaderBar } from "./manga-reader/reader-bar";
import { AutoScrollControl } from "./manga-reader/auto-scroll-control";
import {
  useAutoScrollState,
  useAutoScrollMotion,
  useAutoPageTurn,
} from "@/lib/manga/use-auto-scroll";
import { ReaderFooter } from "./manga-reader/reader-footer";
import { ReaderProgressMeter } from "./manga-reader/reader-progress-meter";
import { ReaderPageJump } from "./manga-reader/reader-page-jump";
import { ReaderSettings } from "./manga-reader/reader-settings";
import { useDisplayHdr } from "./manga-reader/use-display-hdr";
import { PageImage } from "./manga-reader/page-image";
import { useMangaReaderBackground } from "./manga-reader/reader-background";
import { readerBackgroundStyle } from "@/components/reader-background/use-reader-background";
import { prefetchBestMangaPage, prefetchMangaPage, readBlob } from "./manga-reader/manga-upscale";
import { useRemoteMangaUpscale } from "./manga-reader/use-remote-manga-upscale";
import { useBookUpscale } from "./manga-reader/use-book-upscale";
import {
  activateBestChapter,
  keepBestUpscalerLoaded,
  scheduleBestUpscalerUnload,
} from "@/lib/manga/upscale/best";
import { observeUpscalePressure, gpuJobs } from "@/lib/manga/upscale/gpu-scheduler";
import {
  keepMangaUpscalerLoaded,
  scheduleMangaUpscalerUnload,
  mangaUpscaleStatus,
} from "@/lib/manga/upscale";
import { bestModelStatus } from "@/lib/manga/upscale/best";
import { SmartBookFlip } from "./manga-reader/smart-book-flip";
import { BookFlip, type BookApi } from "./manga-reader/book-view";
import { ReaderNav } from "./manga-reader/reader-nav";
import { BookmarksPanel, BookmarkPagePicker } from "./manga-reader/reader-bookmarks";
import { ReaderMatchPicker } from "./manga-reader/reader-match-picker";
import { useReaderProgress } from "./manga-reader/hooks/use-reader-progress";
import { useReaderChrome } from "./manga-reader/hooks/use-reader-chrome";
import { useReaderPaging } from "./manga-reader/hooks/use-reader-paging";
import { readerKeyAction, readerScrollTarget } from "./manga-reader/reader-keyboard";
import { detectWebtoon, knownPageAspect } from "./manga-reader/reader-utils";
import { buildSpreads, spreadAt, visibleSpreadNumbers } from "@/lib/manga/spread-layout";
import { useSpreadAspects } from "./manga-reader/hooks/use-spread-aspects";
import { addMangaBookmark, type MangaBookmark } from "@/lib/manga-bookmarks";
import { chapterSourceOf } from "./manga-reader/reader-source-menu";
import { chapterGroupKey, resolveReaderChapters } from "@/lib/manga/chapter-identity";
import { meaningfulChapterTitle } from "@/lib/manga/chapter-name";
import { finishedTitleStatus, type MangaCompletionContext } from "@/lib/manga/title-completion";
import { useMangaRemoteBinding } from "@/lib/remote/use-manga-remote-binding";
import { useBookTurnQueue } from "./manga-reader/hooks/use-book-turn-queue";
import {
  BG,
  BG_HEX,
  doublePageStyle,
  loadPrefs,
  pageStyle,
  PREFS_KEY,
} from "./manga-reader/reader-prefs";
import {
  EndOfChapterHint,
  ReaderComplete,
  ReaderFailed,
  ReaderLoading,
} from "./manga-reader/reader-states";
import type { ReaderPrefs, MangaPage } from "./manga-reader/reader-types";
import { useMangaChapterContext } from "@/lib/use-manga-chapter-context";

export function MangaReader({
  chapters,
  index,
  manga,
  startPage,
  startScroll,
  startFraction,
  pagesOverride,
  prefsKey = PREFS_KEY,
  disableMangaPersistence = false,
  onPageChange,
  onExit,
  onChangeIndex,
}: {
  chapters: MangaChapter[];
  index: number;
  manga: { id: string; title: string; cover?: string; completionContext?: MangaCompletionContext };
  startPage?: number;
  startScroll?: number;
  startFraction?: number;
  pagesOverride?: MangaPage[];
  prefsKey?: string;
  disableMangaPersistence?: boolean;
  onPageChange?: (page: number) => void;
  onExit: () => void;
  onChangeIndex: (i: number, startPage?: number) => void;
}) {
  const chapter = chapters[index];
  const readerBackground = useMangaReaderBackground();
  const chapterContext = useMangaChapterContext<HTMLDivElement>(
    manga,
    chapter,
    undefined,
    readerBackground.actions,
  );
  const t = useT();
  const [loadedPages, setPages] = useState<MangaPage[]>([]);
  const [loadedChapterKey, setLoadedChapterKey] = useState<string | null>(null);
  const [preparedAspects, setPreparedAspects] = useState<number[] | undefined>(undefined);
  const chapterKey = `${manga.id}:${chapter.id}`;
  // Never expose the outgoing chapter's URLs with the incoming cache identity.
  const pages = useMemo(
    () => (loadedChapterKey === chapterKey ? loadedPages : []),
    [loadedChapterKey, chapterKey, loadedPages],
  );
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [reloadTick, setReloadTick] = useState(0);
  const [prefs, setPrefs] = useState<ReaderPrefs>(() => loadPrefs(prefsKey));
  const hdr = useDisplayHdr();
  const night = useNightReading(prefsKey + ".nightReading", hdr);
  const privateReading = usePrivateReading(prefsKey);
  const persistenceDisabled = disableMangaPersistence || privateReading;
  const privateRef = useRef(privateReading);
  privateRef.current = privateReading;
  const [currentPage, setCurrentPage] = useState(0);
  const [readingPosition, setReadingPosition] = useState<ReadingPosition | undefined>(undefined);
  const [pagesHidden, setPagesHidden] = useState(false);
  const autoScroll = useAutoScrollState(prefsKey + ".autoScroll");
  const [autoScrollExpanded, setAutoScrollExpanded] = useState(false);
  const [exitLocalSeq, setExitLocalSeq] = useState(0);
  const [bookSpread, setBookSpread] = useState("");
  const [chapterMenuOpen, setChapterMenuOpen] = useState(false);
  const { chromeOpen, showChrome } = useReaderChrome(chapterMenuOpen);
  const [manualHide, setManualHide] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [bookmarksOpen, setBookmarksOpen] = useState(false);
  const [matchQueue, setMatchQueue] = useState<MangaMatchRequest[]>([]);
  const [hintDismissed, setHintDismissed] = useState(false);
  useEffect(() => setHintDismissed(false), [index]);
  const [pickBookmark, setPickBookmark] = useState(false);
  const [autoLong, setAutoLong] = useState(false);
  const fullscreen = useWindowFullscreen();
  const [edge, setEdge] = useState({ top: false, bottom: false });
  const scrollRef = useRef<HTMLDivElement>(null);
  const pageEls = useRef<Array<HTMLDivElement | null>>([]);
  const settled = useRef(false);
  const [resumeReady, setResumeReady] = useState(false);
  const [bookStart, setBookStart] = useState(startPage ?? 0);
  const bookApi = useRef<BookApi | null>(null);
  const pendingBookPage = useRef<number | null>(null);
  const { activeId } = useProfiles();
  // The chapter stays where it is when somebody else is chosen, so `pid` does not load it again.
  const pid = activeId ?? "default";
  const { settings, update } = useSettings();
  const matchBinding = effectiveBinding("mangaMatch", settings.hotkeys);

  const titleKey = manga.title ? normalizeMatchTitle(manga.title) : "";
  const hasStoredDecision = useCallback(
    (tracker: MangaTracker) => {
      return getMangaMatchEntry(pid, tracker, titleKey) != null;
    },
    [pid, titleKey],
  );
  const enqueueMatchWith = useCallback(
    (trackers: MangaTracker[]) => {
      setMatchQueue((q) => {
        const next = [...q];
        for (const tracker of trackers) {
          if (!next.some((r) => r.tracker === tracker)) {
            next.push({ tracker, title: manga.title, chapter: 0 });
          }
        }
        return next;
      });
    },
    [manga.title],
  );
  const enqueueMatch = useCallback(
    (trackers: MangaTracker[]) => {
      enqueueMatchWith(trackers.filter((tr) => !hasStoredDecision(tr)));
    },
    [enqueueMatchWith, hasStoredDecision],
  );

  const total = pages.length;
  const pageUrls = useMemo(() => pages.map((p) => p.url), [pages]);
  const pageHeaders = useMemo(() => {
    const map: Record<string, Record<string, string>> = {};
    for (const p of pages) {
      if (p.headers && Object.keys(p.headers).length > 0) map[p.url] = p.headers;
    }
    return map;
  }, [pages]);
  // The reader collapses provider copies itself: callers pass the raw
  // interleaved list, and navigation walks one representative per chapter
  // group - the group's newest winner. When the caller opened a specific
  // scanlator copy, its group is kept for the whole read session so
  // consecutive chapters stay on the same provider.
  const pickedGroup = useMemo(
    () =>
      index >= 0 && index < chapters.length ? (chapters[index]?.group ?? undefined) : undefined,
    // Captured on mount only - the index changes as the user navigates, but
    // the intended provider is the one that was picked when the reader opened.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );
  const collapsed = useMemo(
    () => resolveReaderChapters(chapters, { group: pickedGroup }),
    [chapters, pickedGroup],
  );
  const readingOrder = useMemo(() => {
    const idToIdx = new Map(chapters.map((c, i) => [c.id, i]));
    return collapsed.map((c) => idToIdx.get(c.id)).filter((i): i is number => i != null);
  }, [chapters, collapsed]);
  const orderPos = useMemo(() => {
    const current = chapters[index];
    if (!current) return -1;
    const key = chapterGroupKey(current);
    const pos = collapsed.findIndex((c) => chapterGroupKey(c) === key);
    return pos >= 0 ? pos : readingOrder.indexOf(index);
  }, [chapters, index, collapsed, readingOrder]);
  const prevIndex = orderPos > 0 ? readingOrder[orderPos - 1] : null;
  const nextIndex =
    orderPos >= 0 && orderPos < readingOrder.length - 1
      ? readingOrder[orderPos + 1]
      : orderPos === -1 && readingOrder.length > 0
        ? readingOrder[0]
        : null;
  const atFirstChapter = orderPos <= 0;
  const atLastChapter = orderPos === -1 || orderPos === readingOrder.length - 1;
  const effMode = autoLong ? "long" : prefs.mode;
  const effModeRef = useRef(effMode);
  effModeRef.current = effMode;
  const double = effMode === "double";
  const book = effMode === "book";
  const horizontal = effMode === "long-h";
  const paged = effMode === "paged" || double || book;
  const rtl = prefs.rtl;
  // The long strip has no next page to the side, so its buttons follow the app's language.
  const appRtl = isRtl(useUiLanguage());
  const nextLeft = effMode === "long" ? appRtl : rtl;
  const autoNext = prefs.autoNextChapter;
  const {
    aspects,
    ready: spreadLayoutReady,
    reportAspect,
  } = useSpreadAspects(
    pageUrls,
    (double || book) && prefs.smartSpreads,
    loadedChapterKey === chapterKey ? preparedAspects : undefined,
  );
  const spreads = useMemo(
    () => buildSpreads(total, aspects, prefs.smartSpreads, prefs.singleCover),
    [total, aspects, prefs.smartSpreads, prefs.singleCover],
  );
  const smartBook = book && (prefs.smartSpreads || prefs.singleCover || prefs.cropBorders);
  const bookLayoutReady = !prefs.smartSpreads || spreadLayoutReady;
  const widePages = useMemo(
    () => (prefs.smartSpreads ? aspects.flatMap((a, i) => (a > 0 && a <= 0.95 ? [i] : [])) : []),
    [aspects, prefs.smartSpreads],
  );
  const BookComponent = smartBook ? SmartBookFlip : BookFlip;
  const lastStart = double ? (spreads.at(-1)?.[0] ?? 0) : total - 1;
  // Keep the source-page anchor when late dimensions refine a spread.
  const complete = paged && currentPage >= total && total > 0;
  const bookSpreadLast =
    book && bookSpread
      ? Math.max(
          0,
          ...bookSpread
            .split("-")
            .map(Number)
            .filter((n) => Number.isFinite(n)),
        )
      : 0;
  const bookAtEnd = book && total > 0 && bookSpreadLast >= total;

  const patchPrefs = (patch: Partial<ReaderPrefs>) => {
    if (patch.privateReading !== undefined) setPrivateReading(patch.privateReading, prefsKey);
    if (patch.privateReading === true) {
      privateRef.current = true;
      clearMangaReading();
      setMatchQueue([]);
      setBookmarksOpen(false);
      setPickBookmark(false);
    }
    setPrefs((p) => {
      const next = { ...p, ...patch, privateReading: getPrivateReading(prefsKey) };
      try {
        localStorage.setItem(prefsKey, JSON.stringify(next));
      } catch {
        /* noop */
      }
      return next;
    });
  };

  const zoomBy = (delta: number) =>
    setPrefs((p) => {
      const lo = effModeRef.current === "book" ? 1 : 0.5;
      const z = Math.max(lo, Math.min(3, Math.round((p.zoom + delta) * 100) / 100));
      const next = { ...p, zoom: z, privateReading: getPrivateReading(prefsKey) };
      try {
        localStorage.setItem(prefsKey, JSON.stringify(next));
      } catch {
        /* noop */
      }
      return next;
    });

  useLayoutEffect(() => {
    let cancelled = false;
    let seekTimer: number | undefined;
    setResumeReady(false);
    pendingBookPage.current = null;
    setLoading(true);
    setFailed(false);
    setLoadedChapterKey(chapterKey);
    setPreparedAspects(undefined);
    bookApi.current = null;
    setPages([]);
    setCurrentPage(0);
    setReadingPosition(undefined);
    setBookSpread("");
    setAutoLong(false);
    settled.current = false;
    pageEls.current = [];
    scrollRef.current?.scrollTo({ top: 0, left: 0 });
    if (pagesOverride) {
      setPages(pagesOverride);
      setFailed(!pagesOverride.length);
      setLoading(false);
      setCurrentPage(Math.max(0, Math.min(pagesOverride.length - 1, startPage ?? 0)));
      setBookStart(Math.max(0, Math.min(pagesOverride.length - 1, startPage ?? 0)));
      settled.current = true;
      setResumeReady(true);
      return;
    }
    const applyChapter = (
      urls: string[],
      prepared?: ReturnType<typeof takePreparedReaderChapter>,
    ) => {
      if (cancelled) return;
      if (!urls.length) {
        setFailed(true);
        setLoading(false);
        return;
      }
      setPages(
        prepared?.pages ??
          urls.map((u) => {
            const h = pageHeadersFor(u);
            return h ? { url: u, headers: h } : { url: u };
          }),
      );
      setLoading(false);
      if (prepared) setPreparedAspects(prepared.aspects);
      if (prepared?.autoLong !== undefined) setAutoLong(prepared.autoLong);
      else
        void detectWebtoon(urls).then((w) => {
          if (!cancelled) setAutoLong(w);
        });
      const localEntry = disableMangaPersistence
        ? undefined
        : listMangaProgress(pid).find((e) => e.id === manga.id && e.chapterId === chapter.id);
      const localResume = localEntry ? Math.max(0, localEntry.page - 1) : undefined;
      const serverResume =
        typeof chapter.serverPage === "number" && chapter.serverPage > 0 && !chapter.serverRead
          ? chapter.serverPage
          : null;
      const {
        page: sp,
        fraction,
        scroll: legacyScroll,
      } = resolveReaderResume(
        urls.length,
        startPage !== undefined
          ? { page: startPage, fraction: startFraction, scroll: startScroll }
          : undefined,
        localResume !== undefined
          ? { page: localResume, fraction: localEntry?.fraction, scroll: localEntry?.scroll }
          : undefined,
        disableMangaPersistence ? undefined : (serverResume ?? undefined),
      );
      setBookStart(sp);
      setCurrentPage(sp);
      if (effModeRef.current !== "book" && (sp > 0 || fraction !== undefined || legacyScroll)) {
        seekTimer = window.setTimeout(() => {
          if (cancelled) return;
          const m = effModeRef.current;
          if (m === "long" || m === "long-h") {
            if (fraction !== undefined && Number.isFinite(fraction)) {
              const root = scrollRef.current;
              const el = pageEls.current[sp];
              if (root && el) {
                const a = root.getBoundingClientRect(),
                  b = el.getBoundingClientRect();
                const h = m === "long-h";
                const extent = Math.max(
                  0,
                  h ? root.scrollWidth - root.clientWidth : root.scrollHeight - root.clientHeight,
                );
                const atStart = sp === 0 && fraction === (h && rtl ? 1 : 0);
                const atEnd = sp === urls.length - 1 && fraction === (h && rtl ? 0 : 1);
                const offset = atStart
                  ? 0
                  : atEnd
                    ? h && rtl
                      ? -extent
                      : extent
                    : centeredScrollOffset(
                        h ? root.scrollLeft : root.scrollTop,
                        h ? a.left : a.top,
                        h ? a.width : a.height,
                        h ? b.left : b.top,
                        h ? b.width : b.height,
                        fraction,
                        h && rtl ? -extent : 0,
                        h && rtl ? 0 : extent,
                      );
                root.scrollTo(h ? { left: offset } : { top: offset });
                followAnchor.current = { page: sp, fraction, expires: performance.now() + 8000 };
              }
            } else if (legacyScroll !== undefined && m === "long" && scrollRef.current) {
              const root = scrollRef.current;
              root.scrollTo({ top: legacyScroll * root.scrollHeight });
            } else {
              pageEls.current[sp]?.scrollIntoView(
                m === "long-h" ? { inline: "center", block: "nearest" } : { block: "start" },
              );
            }
          }
          setCurrentPage(sp);
          settled.current = true;
          setResumeReady(true);
        }, 280);
      } else {
        settled.current = true;
        setResumeReady(true);
      }
    };
    const prepared = takePreparedReaderChapter(pid, manga.id, chapter.id);
    if (prepared) {
      // Synchronous state update in the layout effect avoids painting the
      // chapter-loading screen when metadata and original pixels are ready.
      applyChapter(
        prepared.pages.map((page) => page.url),
        prepared,
      );
    } else {
      void loadReaderChapterUrls(chapter.id)
        .then((urls) => applyChapter(urls))
        .catch(() => {
          if (!cancelled) {
            setFailed(true);
            setLoading(false);
          }
        });
    }
    return () => {
      cancelled = true;
      if (seekTimer !== undefined) window.clearTimeout(seekTimer);
    };
  }, [
    chapterKey,
    pagesOverride,
    reloadTick,
    startPage,
    startScroll,
    startFraction,
    disableMangaPersistence,
  ]);

  useEffect(() => {
    if (!prefs.focusMode) {
      setEdge({ top: false, bottom: false });
      return;
    }
    const onMove = (e: MouseEvent) => {
      const h = window.innerHeight;
      setEdge({ top: e.clientY <= 56, bottom: e.clientY >= h - 64 });
    };
    window.addEventListener("mousemove", onMove);
    return () => window.removeEventListener("mousemove", onMove);
  }, [prefs.focusMode]);

  const toggleFullscreen = () => {
    void toggleWindowFullscreen();
  };

  useEffect(() => {
    if (paged || loading || failed) return;
    const root = scrollRef.current;
    if (!root) return;
    const vertical = !horizontal;
    const atStart = () => Math.abs(vertical ? root.scrollTop : root.scrollLeft) <= 2;
    const atEnd = () =>
      vertical
        ? root.scrollTop + root.clientHeight >= root.scrollHeight - 2
        : Math.abs(root.scrollLeft) + root.clientWidth >= root.scrollWidth - 2;
    // The middle-band observer below can never register an edge page (its box
    // never enters the band), so short first/last pages are pinned explicitly.
    const syncEdge = () => {
      if (atStart()) setCurrentPage(0);
      else if (atEnd()) setCurrentPage(Math.max(0, total - 1));
    };
    const obs = new IntersectionObserver(
      (entries) => {
        if (atStart() || atEnd()) {
          syncEdge();
          return;
        }
        for (const e of entries) {
          if (e.isIntersecting) {
            const i = Number((e.target as HTMLElement).dataset.page);
            if (Number.isFinite(i)) setCurrentPage(i);
          }
        }
      },
      { root, rootMargin: horizontal ? "0px -45% 0px -45%" : "-45% 0px -45% 0px" },
    );
    root.addEventListener("scroll", syncEdge, { passive: true });
    pageEls.current.forEach((el) => el && obs.observe(el));
    syncEdge();
    return () => {
      root.removeEventListener("scroll", syncEdge);
      obs.disconnect();
    };
  }, [paged, horizontal, loading, failed, pages, total]);

  useEffect(
    () => (disableMangaPersistence ? undefined : clearMangaReading),
    [disableMangaPersistence],
  );

  const label = chapterLabel(chapter);
  const chapterName = chapter.chapter
    ? meaningfulChapterTitle(chapter.title, manga.title)
    : undefined;
  useLayoutEffect(() => {
    if (!privateReading) return;
    setPrivateReaderPresence(true);
    return () => setPrivateReaderPresence(false);
  }, [privateReading]);

  useLayoutEffect(() => {
    if (privateReading) {
      clearMangaReading();
      setMatchQueue([]);
      setBookmarksOpen(false);
      setPickBookmark(false);
    }
  }, [privateReading]);

  const markChapterComplete = () => {
    if (disableMangaPersistence || privateRef.current) return;
    recordMangaProgress(pid, {
      id: manga.id,
      title: manga.title,
      cover: manga.cover,
      sourceId: activeMangaSourceId(),
      chapterId: chapter.id,
      chapterNumber: chapter.chapter,
      chapterLabel: label,
      page: total,
      totalPages: total,
      completed: true,
      titleStatus:
        nextIndex == null ? finishedTitleStatus(chapter, manga.completionContext) : undefined,
      updatedAt: Date.now(),
    });
    recordMangaChapterRead(pid, manga.id, chapter.id);
    if (nextIndex == null) return;
    const n = chapters[nextIndex];
    if (!n) return;
    const existing = listMangaProgress(pid).find((e) => e.id === manga.id);
    if (existing?.upNext && existing.chapterId === n.id) return;
    recordMangaProgress(pid, {
      id: manga.id,
      title: manga.title,
      cover: manga.cover,
      sourceId: activeMangaSourceId(),
      chapterId: n.id,
      chapterNumber: n.chapter,
      chapterLabel: chapterLabel(n),
      page: 0,
      totalPages: 0,
      upNext: true,
      updatedAt: Date.now(),
    });
  };
  const rawPage = Math.min(currentPage, Math.max(0, total - 1));
  const displayPage = double ? spreadAt(spreads, rawPage)[0] : rawPage;
  const spreadPages = book
    ? (() => {
        const nums = bookSpread
          .split("-")
          .map(Number)
          .filter((n) => Number.isFinite(n) && n > 0);
        const indices = nums.length
          ? nums.map((n) => n - 1)
          : smartBook && bookLayoutReady
            ? spreadAt(spreads, displayPage)
            : [displayPage];
        return visibleSpreadNumbers(indices, rtl, total);
      })()
    : double && !complete && total > 0
      ? visibleSpreadNumbers(spreadAt(spreads, displayPage), rtl, total)
      : double
        ? []
        : [displayPage + 1];
  // The UI hides spreadPages on the completion screen; RPC still reports the
  // spread that was last visible.
  const rpcSpreadPages = book
    ? spreadPages
    : double && total > 0
      ? visibleSpreadNumbers(spreadAt(spreads, displayPage), rtl, total)
      : [displayPage + 1];
  const visiblePageStart = rpcSpreadPages.length ? Math.min(...rpcSpreadPages) : displayPage + 1;
  const visiblePageEnd = rpcSpreadPages.length > 1 ? Math.max(...rpcSpreadPages) : undefined;

  const recordBookPage = useReaderProgress({
    pid,
    manga,
    chapter,
    label,
    chapterName,
    visiblePageStart,
    visiblePageEnd,
    total,
    currentPage,
    index,
    loading,
    failed,
    paged,
    book,
    horizontal,
    readingPosition,
    resumeReady,
    settled,
    scrollRef,
    disabled: persistenceDisabled,
    isDisabled: () => disableMangaPersistence || privateRef.current || getPrivateReading(prefsKey),
    onCompleted: markChapterComplete,
  });

  useEffect(() => {
    if (settled.current && total > 0) onPageChange?.(currentPage);
  }, [currentPage, onPageChange, total]);

  const { goToPage, nextPage, prevPage } = useReaderPaging({
    paged,
    double,
    horizontal,
    rtl: prefs.rtl,
    total,
    currentPage,
    spreads,
    lastStart,
    nextIndex,
    prevIndex,
    autoNext,
    setCurrentPage,
    onChangeIndex,
    onEndReached: markChapterComplete,
    pageEls,
    scrollRef,
  });

  const bookTurn = useBookTurnQueue(bookApi, JSON.stringify([chapterKey, book, rtl]));
  const keyScroll = useRef<{ axis: "x" | "y"; target: number; until: number } | null>(null);
  useEffect(() => {
    keyScroll.current = null;
    const reset = () => {
      keyScroll.current = null;
    };
    window.addEventListener("wheel", reset, true);
    window.addEventListener("pointerdown", reset, true);
    return () => {
      window.removeEventListener("wheel", reset, true);
      window.removeEventListener("pointerdown", reset, true);
    };
  }, [chapterKey, effMode, rtl]);
  const canAutoScroll =
    !loading && !failed && !complete && !pagesHidden && !settingsOpen && total > 0;
  const stopAutoScroll = () => autoScroll.update({ running: false });
  useEffect(() => {
    if (!canAutoScroll) stopAutoScroll();
  }, [canAutoScroll]);
  useEffect(() => {
    stopAutoScroll();
  }, [chapter.id, effMode]);
  useAutoScrollMotion({
    running: autoScroll.state.running && canAutoScroll && !paged,
    speed: autoScroll.state.speed,
    horizontal,
    rtl,
    root: scrollRef,
    onStop: stopAutoScroll,
  });
  useAutoPageTurn(
    autoScroll.state.running && canAutoScroll && paged,
    autoScroll.state.interval,
    chapter.id + effMode,
    () => {
      if (book ? bookAtEnd : currentPage >= lastStart) {
        stopAutoScroll();
        return;
      }
      if (book) bookApi.current?.next();
      else nextPage();
    },
    stopAutoScroll,
  );
  const atChapterEnd = !loading && !failed && !complete && bookAtEnd;
  const advanceFromBookEnd = () => {
    markChapterComplete();
    if (nextIndex == null) return;
    if (autoNext) onChangeIndex(nextIndex);
    else setCurrentPage(total);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (
        e.defaultPrevented ||
        e.isComposing ||
        e.altKey ||
        e.ctrlKey ||
        e.metaKey ||
        document.querySelector(
          "[data-harbor-context-layer],[data-harbor-image-viewer],dialog[open],[aria-modal='true'],[data-dropdown-menu]",
        )
      )
        return;
      if (
        e.target instanceof Element &&
        e.target.closest(
          "input,textarea,select,[contenteditable]:not([contenteditable='false']),[role='menu'],[role='listbox'],[role='slider']",
        )
      )
        return;
      if (e.key === "Escape") {
        if (
          matchQueue.length === 0 &&
          !settingsOpen &&
          !bookmarksOpen &&
          !pickBookmark &&
          !e.repeat
        )
          onExit();
        return;
      }
      const root = scrollRef.current;
      const nav =
        !e.shiftKey &&
        readerKeyAction(
          e.key,
          effMode,
          nextLeft,
          !!root && root.scrollHeight - root.clientHeight > 2,
        );
      if (nav) {
        if (
          settingsOpen ||
          bookmarksOpen ||
          pickBookmark ||
          matchQueue.length ||
          document.querySelector("[data-reader-panel],[data-reader-keyboard-overlay]")
        )
          return;
        e.preventDefault();
        if (loading || failed || pagesHidden || total === 0) return;
        if (
          document.activeElement instanceof HTMLElement &&
          document.activeElement.tagName === "BUTTON"
        )
          document.activeElement.blur();
        stopAutoScroll();
        if (nav.kind === "scroll" && root) {
          const x = nav.axis === "x",
            now = performance.now(),
            pending = keyScroll.current;
          const target = readerScrollTarget(
            x ? root.scrollLeft : root.scrollTop,
            pending?.axis === nav.axis && pending.until > now ? pending.target : undefined,
            x ? root.clientWidth : root.clientHeight,
            x ? root.scrollWidth : root.scrollHeight,
            nav.axis,
            rtl,
            nav.direction,
          );
          keyScroll.current = { axis: nav.axis, target, until: now + 350 };
          root.scrollTo(
            x ? { left: target, behavior: "smooth" } : { top: target, behavior: "smooth" },
          );
        } else if (nav.kind === "turn") {
          keyScroll.current = null;
          if (book) {
            if (complete) {
              if (nav.dir === "next") {
                if (nextIndex != null) onChangeIndex(nextIndex);
              } else setCurrentPage(lastStart);
            } else if (bookAtEnd && nav.dir === "next") {
              if (!e.repeat) advanceFromBookEnd();
            } else if (!e.repeat) bookTurn(nav.dir);
          } else if (nav.dir === "next") nextPage();
          else prevPage();
        }
        return;
      } else {
        const action = findHotkeyMatch(e, settings.hotkeys, "Manga");
        if (action === "mangaFullscreen") {
          toggleFullscreen();
        } else if (action === "mangaNightReading") {
          if (!e.repeat && !settingsOpen && !bookmarksOpen && !pickBookmark && !matchQueue.length) {
            e.preventDefault();
            night.toggle();
          }
        } else if (action === "mangaMatch") {
          e.preventDefault();
          if (manga.title && !privateRef.current) enqueueMatchWith(connectedTrackers());
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  useEffect(() => {
    return subscribeMangaMatchRequest((req) => {
      if (
        privateRef.current ||
        !manga.title ||
        normalizeMatchTitle(req.title) !== normalizeMatchTitle(manga.title)
      )
        return;
      enqueueMatchWith([req.tracker]);
    });
  }, [manga.title]);

  useEffect(() => {
    if (!privateReading) enqueueMatch(connectedTrackers());
  }, [manga.id, enqueueMatch, privateReading]);

  const pStyle = pageStyle(prefs.fit, prefs.zoom);
  const longStyle = { width: "100%", maxWidth: `${Math.round(880 * prefs.zoom)}px` };
  const hStyle = {
    height: `${Math.round(100 * prefs.zoom)}%`,
    width: "auto",
    maxWidth: "none",
  } as const;
  const dStyle = doublePageStyle(prefs.fit, prefs.zoom, prefs.doubleGap);
  const pageCacheKey = (index: number) => `${manga.id}:${chapter.id}:${index}`;
  const upcomingChapter = nextIndex == null ? undefined : chapters[nextIndex]?.id;
  // Start near the end of a chapter, not during startup. One background image
  // request at a time, after a quiet interval, with foreground work prioritized.
  const lastVisiblePage = double
    ? Math.max(...spreadAt(spreads, rawPage))
    : book
      ? Math.max(rawPage, bookSpreadLast - 1)
      : displayPage;
  const pace = useRef(new ReadingPace());
  const [secondsPerPage, setSecondsPerPage] = useState<number | null>(null);
  const [visibleDocument, setVisibleDocument] = useState(() => !document.hidden);
  useEffect(() => {
    const change = () => {
      pace.current.resetPosition();
      setVisibleDocument(!document.hidden);
    };
    document.addEventListener("visibilitychange", change);
    return () => document.removeEventListener("visibilitychange", change);
  }, []);
  useLayoutEffect(() => {
    pace.current.resetPosition();
  }, [chapterKey]);
  useEffect(() => {
    if (loading || failed || total === 0) return;
    setSecondsPerPage(pace.current.sample(displayPage, performance.now(), visibleDocument));
  }, [displayPage, chapterKey, loading, failed, total, visibleDocument]);
  const network = navigator as Navigator & {
    deviceMemory?: number;
    connection?: { saveData?: boolean; effectiveType?: string };
  };
  const plan = adaptivePreloadPlan({
    secondsPerPage,
    ...chapterImageStatistics(),
    deviceMemoryGiB: network.deviceMemory,
    saveData: network.connection?.saveData,
    effectiveType: network.connection?.effectiveType,
  });
  const planRef = useRef(plan);
  planRef.current = plan;
  const nearChapterEnd =
    total > 0 &&
    lastVisiblePage >= Math.max(0, total - Math.max(5, plan.leadPages), Math.floor(total * 0.45)) &&
    (effMode !== "long" ||
      knownPageAspect(pages[lastVisiblePage]?.url ?? "") < 6 ||
      lastVisiblePage >= total - 2);
  useEffect(() => {
    if (loading || failed || !visibleDocument || !pages.length || pagesOverride) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      const budget = planRef.current;
      const upcoming = pages.slice(lastVisiblePage + 1, lastVisiblePage + 1 + budget.pages);
      const root = scrollRef.current;
      const count =
        effMode === "long" && root
          ? stripPreloadCount(
              upcoming.map((p) => knownPageAspect(p.url)),
              budget.pages,
              root.clientHeight / Math.max(1, Math.min(root.clientWidth, 880 * prefs.zoom)),
            )
          : budget.pages;
      const next = upcoming.slice(0, count);
      void warmReaderPages(next, budget.maxBytes / 2, () => !cancelled);
    }, 150);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [
    lastVisiblePage,
    pages,
    chapterKey,
    loading,
    failed,
    visibleDocument,
    pagesOverride,
    effMode,
    prefs.zoom,
  ]);
  useEffect(() => {
    if (
      !nearChapterEnd ||
      loading ||
      failed ||
      !visibleDocument ||
      !upcomingChapter ||
      pagesOverride
    )
      return;
    let cancelled = false;
    const valid = () => !cancelled;
    const timer = window.setTimeout(() => {
      void preloadReaderChapter({
        profileId: pid,
        mangaId: manga.id,
        chapterId: upcomingChapter,
        pageBudget: planRef.current.pages,
        maxBytes: planRef.current.maxBytes,
        prepareSpreads: (double || book) && prefs.smartSpreads,
        upscale: settings.mangaUpscaleEnabled && !settings.mangaAdaptiveEnhancement,
        quality: settings.mangaUpscaleQuality,

        autoDownload: settings.mangaUpscaleAutoDownload,
        renderedWidth:
          ((scrollRef.current?.clientWidth ?? window.innerWidth) * prefs.zoom) / (double ? 2 : 1),
        dpr: window.devicePixelRatio || 1,
        valid,
      }).catch(() => {});
    }, 350);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [
    chapter.id,
    manga.id,
    pid,
    upcomingChapter,
    nearChapterEnd,
    loading,
    failed,
    visibleDocument,
    pagesOverride,
    prefs.zoom,
    double,
    book,
    prefs.smartSpreads,
    settings.mangaUpscaleEnabled,
    settings.mangaUpscaleQuality,

    settings.mangaAdaptiveEnhancement,
    settings.mangaUpscaleAutoDownload,
  ]);

  useLayoutEffect(() => {
    activateBestChapter(`${manga.id}:${chapter.id}`);
  }, [manga.id, chapter.id]);

  useEffect(() => {
    keepMangaUpscalerLoaded();
    keepBestUpscalerLoaded();

    return () => {
      scheduleMangaUpscalerUnload();
      scheduleBestUpscalerUnload();
    };
  }, []);

  useEffect(() => {
    if (!settings.mangaUpscaleEnabled) return;
    return observeUpscalePressure();
  }, [settings.mangaUpscaleEnabled]);

  // Warm the next page or two once the current page has had time to finish.
  // The delay resets on every page change, so fast scrolling does not queue work.
  useEffect(() => {
    if (book || !settings.mangaUpscaleEnabled || settings.mangaAdaptiveEnhancement) return;
    const next = pages.slice(displayPage + 1, displayPage + 3);
    if (next.length === 0) return;
    const bestMode = settings.mangaUpscaleQuality === "best";
    const keyFor = (index: number) => `${manga.id}:${chapter.id}:${index}`;
    let cancelled = false;
    const valid = () => !cancelled;
    const id = window.setTimeout(() => {
      void (async () => {
        if (bestMode) {
          for (let offset = 1; offset <= 2; offset++) {
            const page = pages[displayPage + offset];
            if (page?.url)
              await prefetchBestMangaPage(
                page.url,
                page.headers,
                keyFor(displayPage + offset),
                settings.mangaUpscaleAutoDownload,
                false,
                true,
                valid,
              );
          }
          return;
        }
        for (let offset = 0; offset < next.length; offset++) {
          const page = next[offset];
          if (page?.url)
            await prefetchMangaPage(
              page.url,
              page.headers,
              keyFor(displayPage + 1 + offset),
              true,
              valid,
            );
        }
      })();
    }, 800);
    return () => {
      cancelled = true;
      window.clearTimeout(id);
      gpuJobs.wake();
    };
  }, [
    displayPage,
    book,
    pages,
    manga.id,
    chapter.id,
    settings.mangaUpscaleEnabled,
    settings.mangaUpscaleQuality,

    settings.mangaAdaptiveEnhancement,
    settings.mangaUpscaleAutoDownload,
  ]);

  const focus = prefs.focusMode;
  const autoShown = !manualHide && chromeOpen;
  const barVisible = focus ? (edge.top || chapterMenuOpen) && !manualHide : autoShown;
  const footerVisible = focus ? edge.bottom && !manualHide : autoShown;
  const controlsVisible = focus ? (edge.top || edge.bottom) && !manualHide : autoShown;
  const chromeVisible = (focus ? edge.top || edge.bottom : chromeOpen) && !manualHide;
  const toggleChrome = () => {
    if (chromeVisible) {
      setManualHide(true);
    } else {
      setManualHide(false);
      showChrome();
    }
  };
  const bookResume = useMemo(
    () =>
      startPage ??
      (disableMangaPersistence
        ? 0
        : (resumePageForChapter(pid, manga.id, manga.title, chapter.id, chapter.chapter) ??
          (chapter.serverRead ? 0 : (chapter.serverPage ?? 0)))),
    [chapter.id, startPage, pid, manga.id, manga.title, disableMangaPersistence],
  );
  // Start the page the reader opens on before its image is ready, so the model
  // load and first inference overlap the reader's own startup instead of
  // following them.
  const warmedChapter = useRef<string | null>(null);
  useEffect(() => {
    if (!settings.mangaUpscaleEnabled || settings.mangaAdaptiveEnhancement || pages.length === 0)
      return;
    const chapterKey = `${manga.id}:${chapter.id}:${bookResume}:${settings.mangaUpscaleQuality}`;
    if (warmedChapter.current === chapterKey) return;
    const index = Math.min(displayPage, pages.length - 1);
    const page = pages[index];
    if (!page?.url) return;
    warmedChapter.current = chapterKey;
    const key = pageCacheKey(index);
    let cancelled = false;
    if (settings.mangaUpscaleQuality === "best") {
      void prefetchBestMangaPage(
        page.url,
        page.headers,
        key,
        settings.mangaUpscaleAutoDownload,
        false,
        () => pageRef.current !== index,
        () => !cancelled && pageRef.current === index,
      );
    } else {
      void prefetchMangaPage(
        page.url,
        page.headers,
        key,
        () => pageRef.current !== index,
        () => !cancelled && pageRef.current === index,
      );
    }
    return () => {
      cancelled = true;
      gpuJobs.wake();
    };
  }, [
    pages,
    bookResume,
    manga.id,
    chapter.id,
    settings.mangaUpscaleEnabled,
    settings.mangaUpscaleQuality,

    settings.mangaAdaptiveEnhancement,
    settings.mangaUpscaleAutoDownload,
  ]);
  const pageRef = useRef(currentPage);
  pageRef.current = currentPage;
  const wasBookRef = useRef(book);
  useEffect(() => {
    if (book && !wasBookRef.current) {
      setBookSpread("");
      setBookStart((prev) => (prev === pageRef.current ? prev : pageRef.current));
    }
    wasBookRef.current = book;
  }, [book]);
  useEffect(() => {
    if ((effMode !== "long" && effMode !== "long-h") || loading || failed || !settled.current)
      return;
    const target = pageRef.current;
    if (target <= 0) return;
    const t = window.setTimeout(() => {
      pageEls.current[target]?.scrollIntoView(
        effMode === "long-h" ? { inline: "center", block: "nearest" } : { block: "start" },
      );
      setCurrentPage(target);
    }, 120);
    return () => window.clearTimeout(t);
  }, [effMode, loading, failed]);

  const rtlRef = useRef(rtl);
  useEffect(() => {
    const flipped = rtlRef.current !== rtl;
    rtlRef.current = rtl;
    if (!flipped || !horizontal || loading || failed) return;
    const target = pageRef.current;
    const t = window.setTimeout(() => {
      pageEls.current[target]?.scrollIntoView({ inline: "center", block: "nearest" });
    }, 60);
    return () => window.clearTimeout(t);
  }, [rtl, horizontal, loading, failed]);

  useEffect(() => {
    if (!horizontal || loading || failed) return;
    const root = scrollRef.current;
    if (!root) return;
    const onWheel = (e: WheelEvent) => {
      if (Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return;
      e.preventDefault();
      root.scrollBy({ left: (prefs.rtl ? -1 : 1) * e.deltaY });
    };
    root.addEventListener("wheel", onWheel, { passive: false });
    return () => root.removeEventListener("wheel", onWheel);
  }, [horizontal, loading, failed, prefs.rtl]);
  const spread = double && !complete && total > 0 ? spreadAt(spreads, displayPage) : [];
  const orderedSpread = rtl ? spread.slice().reverse() : spread;

  const bookmarkCurrent = {
    mangaId: manga.id,
    title: manga.title,
    cover: manga.cover,
    sourceId: activeMangaSourceId(),
    chapterId: chapter.id,
    chapterNumber: chapter.chapter,
    chapterLabel: chapterLabel(chapter),
    page: Math.min(displayPage + 1, Math.max(1, total)),
    totalPages: total,
  };

  const jumpBookmark = (bm: MangaBookmark) => {
    setBookmarksOpen(false);
    const targetIdx = chapters.findIndex((c) => c.id === bm.chapterId);
    if (targetIdx < 0) return;
    const targetPage = Math.max(0, bm.page - 1);
    if (targetIdx === index) {
      if (book) {
        bookApi.current?.goToPage(bm.page);
        setCurrentPage(targetPage);
      } else {
        goToPage(targetPage);
      }
      return;
    }
    if (!disableMangaPersistence && !privateRef.current)
      recordMangaProgress(pid, {
        id: manga.id,
        title: manga.title,
        cover: manga.cover,
        sourceId: activeMangaSourceId(),
        chapterId: bm.chapterId,
        chapterNumber: bm.chapterNumber,
        chapterLabel: bm.chapterLabel,
        page: bm.page,
        totalPages: bm.totalPages,
        updatedAt: Date.now(),
      });
    onChangeIndex(targetIdx, targetPage);
  };

  const bookUpscaledPages = useBookUpscale({
    enabled: book && !complete && settings.mangaUpscaleEnabled,
    quality: settings.mangaUpscaleQuality,

    mangaId: manga.id,
    chapterId: chapter.id,
    pages,
    visiblePages: (spreadPages.length ? spreadPages : [displayPage + 1]).map((n) => n - 1),
    autoDownload: settings.mangaUpscaleAutoDownload,
  });

  const bookmarkAtPage = (page: number) => {
    if (privateRef.current) return;
    addMangaBookmark(pid, { ...bookmarkCurrent, page });
    setPickBookmark(false);
    setBookmarksOpen(true);
  };

  const startPickBookmark = () => {
    setBookmarksOpen(false);
    if (spreadPages.length <= 1) bookmarkAtPage(spreadPages[0] ?? displayPage + 1);
    else setPickBookmark(true);
  };

  const remoteChapters = useMemo(() => {
    const known = listMangaSources();
    const nameOf = (id: string) => {
      const src = known.find((s) => s.provider === id || s.id === id);
      return src?.name ?? id;
    };
    return collapsed.map((c, i) => {
      const sourceId = chapterSourceOf(c) || undefined;
      return {
        id: c.id,
        index: readingOrder[i] ?? 0,
        label: chapterLabel(c),
        chapter: c.chapter,
        title: c.title,
        group: c.group,
        sourceId,
        sourceName: sourceId ? nameOf(sourceId) : undefined,
        downloaded: c.downloaded,
      };
    });
  }, [collapsed, readingOrder]);

  const followAnchor = useRef<{ page: number; fraction: number; expires: number } | null>(null);
  const followRaf = useRef(0);
  const remoteSeekRaf = useRef(0);
  const pendingRemoteSeek = useRef<{ page: number; scroll?: number; vel?: number } | null>(null);
  const followTarget = useRef<{ top: number; left: number } | null>(null);
  const followVel = useRef({ x: 0, y: 0, page: -1, t: 0 });
  useEffect(
    () => () => {
      if (followRaf.current) cancelAnimationFrame(followRaf.current);
      if (remoteSeekRaf.current) cancelAnimationFrame(remoteSeekRaf.current);
      remoteSeekRaf.current = 0;
      pendingRemoteSeek.current = null;
      followRaf.current = 0;
      followTarget.current = null;
    },
    [],
  );

  useEffect(() => {
    if (!book || complete) bookApi.current = null;
  }, [book, complete]);

  useLayoutEffect(() => {
    if (followRaf.current) cancelAnimationFrame(followRaf.current);
    followRaf.current = 0;
    followTarget.current = null;
    followVel.current = { x: 0, y: 0, page: -1, t: 0 };
    followAnchor.current = null;
    if (remoteSeekRaf.current) cancelAnimationFrame(remoteSeekRaf.current);
    remoteSeekRaf.current = 0;
    pendingRemoteSeek.current = null;
  }, [chapterKey, effMode, rtl]);

  useEffect(() => {
    if (paged || loading || failed) {
      setReadingPosition(undefined);
      return;
    }
    const root = scrollRef.current;
    if (!root) return;
    let timer: number | undefined;
    let localAnchor: {
      page: number;
      fraction: number;
      centerOffset: number;
      atStart: boolean;
    } | null = null;
    let contentExtent = horizontal ? root.scrollWidth : root.scrollHeight;
    let resizeWriting = false;
    const remember = () => {
      const pos = viewportReadingPosition(root, pageEls.current, horizontal, rtl);
      const el = pos && pageEls.current[pos.page];
      if (!pos || !el) {
        localAnchor = null;
        return;
      }
      const a = root.getBoundingClientRect(),
        b = el.getBoundingClientRect();
      const center = horizontal ? a.left + root.clientWidth / 2 : a.top + root.clientHeight / 2;
      const start = horizontal ? b.left : b.top;
      const size = horizontal ? b.width : b.height;
      const fraction = Math.max(0, Math.min(1, (center - start) / Math.max(1, size)));
      localAnchor = {
        page: pos.page,
        fraction,
        centerOffset: start + size * fraction - center,
        atStart: Math.abs(horizontal ? root.scrollLeft : root.scrollTop) <= 2,
      };
    };
    const measure = () => {
      timer = undefined;
      const pos = viewportReadingPosition(root, pageEls.current, horizontal, rtl);
      setReadingPosition((old) =>
        old?.page === pos?.page && old?.fraction === pos?.fraction ? old : pos,
      );
    };
    const schedule = () => {
      if (timer === undefined) timer = window.setTimeout(measure, 100);
    };
    const onScroll = () => {
      const extent = horizontal ? root.scrollWidth : root.scrollHeight;
      if (!resizeWriting && extent === contentExtent) remember();
      schedule();
    };
    const clearFollow = () => {
      followAnchor.current = null;
      if (remoteSeekRaf.current) cancelAnimationFrame(remoteSeekRaf.current);
      if (followRaf.current) cancelAnimationFrame(followRaf.current);
      remoteSeekRaf.current = 0;
      pendingRemoteSeek.current = null;
      followRaf.current = 0;
      followTarget.current = null;
      remember();
    };
    const observer = new ResizeObserver(() => {
      const extentNow = horizontal ? root.scrollWidth : root.scrollHeight;
      const layoutChanged = extentNow !== contentExtent;
      contentExtent = extentNow;
      const anchor = followAnchor.current;
      const el = anchor && pageEls.current[anchor.page];
      if (anchor && el && performance.now() <= anchor.expires) {
        const a = root.getBoundingClientRect(),
          b = el.getBoundingClientRect();
        const extent = Math.max(
          0,
          horizontal ? root.scrollWidth - root.clientWidth : root.scrollHeight - root.clientHeight,
        );
        const start = anchor.page === 0 && anchor.fraction === (horizontal && rtl ? 1 : 0);
        const end = anchor.page === total - 1 && anchor.fraction === (horizontal && rtl ? 0 : 1);
        const offset = start
          ? 0
          : end
            ? horizontal && rtl
              ? -extent
              : extent
            : centeredScrollOffset(
                horizontal ? root.scrollLeft : root.scrollTop,
                horizontal ? a.left : a.top,
                horizontal ? root.clientWidth : root.clientHeight,
                horizontal ? b.left : b.top,
                horizontal ? b.width : b.height,
                anchor.fraction,
                horizontal && rtl ? -extent : 0,
                horizontal && rtl ? 0 : extent,
              );
        // A resize while the phone is actively scrolling should update the
        // target, not snap the viewport and cancel the current animation.
        if (followRaf.current && followTarget.current) {
          if (horizontal) followTarget.current.left = offset;
          else followTarget.current.top = offset;
          schedule();
          return;
        }
        root.scrollTo(
          horizontal ? { left: offset, behavior: "auto" } : { top: offset, behavior: "auto" },
        );
      } else if (layoutChanged && localAnchor && settled.current) {
        if (localAnchor.atStart) {
          root.scrollTo(horizontal ? { left: 0, behavior: "auto" } : { top: 0, behavior: "auto" });
          remember();
          schedule();
          return;
        }
        const el = pageEls.current[localAnchor.page];
        if (el) {
          const a = root.getBoundingClientRect(),
            b = el.getBoundingClientRect();
          const size = horizontal ? b.width : b.height;
          const start = horizontal ? b.left : b.top;
          const center = horizontal ? a.left + root.clientWidth / 2 : a.top + root.clientHeight / 2;
          const delta = start + size * localAnchor.fraction - center - localAnchor.centerOffset;
          if (Math.abs(delta) > 1) {
            resizeWriting = true;
            if (horizontal) root.scrollLeft += delta;
            else root.scrollTop += delta;
            resizeWriting = false;
          }
        }
      }
      remember();
      schedule();
    });
    observer.observe(root);
    const content = root.firstElementChild;
    if (content) observer.observe(content);
    root.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("pointerdown", clearFollow, true);
    window.addEventListener("wheel", clearFollow, true);
    window.addEventListener("keydown", clearFollow, true);
    remember();
    measure();
    return () => {
      if (timer !== undefined) window.clearTimeout(timer);
      root.removeEventListener("scroll", onScroll);
      window.removeEventListener("pointerdown", clearFollow, true);
      window.removeEventListener("wheel", clearFollow, true);
      window.removeEventListener("keydown", clearFollow, true);
      observer.disconnect();
    };
  }, [chapterKey, paged, horizontal, rtl, total, loading, failed, pages]);

  const remoteSetPage = (page: number, scroll?: number, vel?: number) => {
    const clamped = Math.max(0, Math.min(Math.max(0, total - 1), page));
    if (book) {
      const api = bookApi.current;
      if (!api) {
        pendingBookPage.current = clamped;
        setCurrentPage(clamped);
        return;
      }
      if (smartBook) {
        const target = spreadAt(spreads, clamped)[0];
        if (target !== spreadAt(spreads, currentPage)[0]) api.goToPage(target + 1);
        setCurrentPage(target);
        return;
      }
      if (api && api.view() !== 1) {
        // Wide desktop shows two-page spreads while single-page callers
        // advance one page per turn: step across spread boundaries with the
        // same queued turns the on-screen buttons use, instead of absolute
        // targets the flipbook silently normalizes into no-ops.
        const spreadOf = (p: number) => Math.floor(p / 2);
        const d = spreadOf(clamped) - spreadOf(currentPage);
        if (d !== 0) {
          if (Math.abs(d) === 1) bookTurn(d > 0 ? "next" : "prev");
          else api.goToPage(clamped + 2 - (clamped % 2));
        }
      } else {
        bookApi.current?.goToPage(clamped + 1);
      }
      setCurrentPage(clamped);
      return;
    }
    if (paged) {
      goToPage(clamped);
      return;
    }
    const el = pageEls.current[clamped];
    const root = scrollRef.current;
    if (!el || !root) {
      goToPage(clamped);
      return;
    }
    const s = scroll != null && Number.isFinite(scroll) ? Math.max(0, Math.min(1, scroll)) : 0;
    const now = performance.now();
    followAnchor.current = { page: clamped, fraction: s, expires: now + 8000 };
    const rRoot = root.getBoundingClientRect();
    const rEl = el.getBoundingClientRect();
    const geom = {
      top: root.scrollTop + (rEl.top - rRoot.top),
      left: root.scrollLeft + (rEl.left - rRoot.left),
      h: Math.max(1, rEl.height),
      w: Math.max(1, rEl.width),
    };
    let top = horizontal
      ? root.scrollTop
      : centeredScrollOffset(
          root.scrollTop,
          rRoot.top,
          root.clientHeight,
          rEl.top,
          geom.h,
          s,
          0,
          Math.max(0, root.scrollHeight - root.clientHeight),
        );
    // Geom is already in scroll space in both models, so only the clamp
    // differs: Chromium RTL scrolls negative, LTR never goes below zero.
    const maxLeft = Math.max(0, root.scrollWidth - root.clientWidth);
    let left = !horizontal
      ? root.scrollLeft
      : centeredScrollOffset(
          root.scrollLeft,
          rRoot.left,
          root.clientWidth,
          rEl.left,
          geom.w,
          s,
          rtl ? -maxLeft : 0,
          rtl ? 0 : maxLeft,
        );
    // Boundary anchors represent the actual scroll extent, not a point
    // centered inside the first/last image (which excludes the footer).
    const atStart = clamped === 0 && s === (horizontal && rtl ? 1 : 0);
    const atEnd = clamped === total - 1 && s === (horizontal && rtl ? 0 : 1);
    if (atStart || atEnd) {
      if (horizontal) left = atStart ? 0 : rtl ? -maxLeft : maxLeft;
      else top = atStart ? 0 : Math.max(0, root.scrollHeight - root.clientHeight);
      if (followRaf.current) cancelAnimationFrame(followRaf.current);
      followRaf.current = 0;
      followTarget.current = null;
      root.scrollTo({ top, left, behavior: "auto" });
      setCurrentPage(clamped);
      return;
    }
    const prev = followVel.current;
    if (prev.page === clamped && now > prev.t && vel != null && Number.isFinite(vel)) {
      const cap = 0.05;
      const vfrac = Math.max(-cap, Math.min(cap, vel));
      const vpx = (horizontal ? geom.w : geom.h) * vfrac;
      const blend = 0.5;
      const sx = prev.x + (vpx - prev.x) * blend;
      followVel.current = horizontal
        ? { x: sx, y: 0, page: clamped, t: now }
        : { x: 0, y: sx, page: clamped, t: now };
    } else if (prev.page === clamped && now > prev.t) {
      const dt = now - prev.t;
      const vx = (left - (followTarget.current?.left ?? left)) / dt;
      const vy = (top - (followTarget.current?.top ?? top)) / dt;
      const cap = 10;
      followVel.current = {
        x: Math.max(-cap, Math.min(cap, vx)),
        y: Math.max(-cap, Math.min(cap, vy)),
        page: clamped,
        t: now,
      };
    } else {
      followVel.current = { x: 0, y: 0, page: clamped, t: now };
    }
    followTarget.current = { top, left };
    setCurrentPage(clamped);
    if (followRaf.current) return;
    const step = () => {
      followRaf.current = 0;
      const target = followTarget.current;
      const node = scrollRef.current;
      if (!target || !node) {
        followTarget.current = null;
        return;
      }
      const dy = target.top - node.scrollTop;
      const dx = target.left - node.scrollLeft;
      if (Math.abs(dy) < 1 && Math.abs(dx) < 1) {
        node.scrollTo({ top: target.top, left: target.left, behavior: "auto" });
        followTarget.current = null;
        return;
      }
      node.scrollTo({
        top: node.scrollTop + dy * 0.5,
        left: node.scrollLeft + dx * 0.5,
        behavior: "auto",
      });
      followRaf.current = requestAnimationFrame(step);
    };
    followRaf.current = requestAnimationFrame(step);
  };

  const remoteUpscale = useRemoteMangaUpscale({
    mangaId: manga.id,
    chapterId: chapter.id,
    pages,
    page: displayPage,
    enabled: settings.mangaUpscaleEnabled,
    quality: settings.mangaUpscaleQuality,

    autoDownload: settings.mangaUpscaleAutoDownload,
  });

  const [exportingPage, setExportingPage] = useState<number | null>(null);
  const [exportNotice, setExportNotice] = useState<string | null>(null);
  const exportLock = useRef(false);
  useEffect(() => {
    if (!exportNotice) return;
    const timer = window.setTimeout(() => setExportNotice(null), 3000);
    return () => window.clearTimeout(timer);
  }, [exportNotice]);
  const exportPage = async (
    pageIndex: number,
    destination: "pc" | "phone" = "pc",
    quality: "off" | "fast" | "best" = settings.mangaUpscaleEnabled
      ? settings.mangaUpscaleQuality
      : "off",
  ): Promise<boolean | { url: string; quality: "fast" | "best"; originalUrl?: string }> => {
    const page = pages[pageIndex];
    if (!page?.url || exportLock.current) return false;
    exportLock.current = true;
    setExportingPage(pageIndex);
    try {
      const enhanced =
        quality === "off"
          ? undefined
          : await enhancePageForExport({
              key: pageCacheKey(pageIndex),
              url: page.url,
              headers: page.headers,
              quality,
              autoDownload: settings.mangaUpscaleAutoDownload,
            });
      if (destination === "phone") {
        if (!enhanced) return false;
        const original = settings.mangaKeepUpscaledOnly
          ? undefined
          : ((await readBlob(page.url, page.headers)) ??
            (await chapterImageBlob(page.url, page.headers, { priority: "visible" })));
        const urls: string[] = [];
        const publish = async (blob: Blob) => {
          const url = await invoke<string>("remote_manga_publish_page", await blob.arrayBuffer());
          urls.push(url);
          return url;
        };
        try {
          const url = await publish(enhanced.blob);
          const originalUrl = original ? await publish(original) : undefined;
          return { url, quality: enhanced.quality, originalUrl };
        } finally {
          if (urls.length)
            window.setTimeout(
              () => void invoke("remote_manga_release_pages", { urls }).catch(() => {}),
              120000,
            );
        }
      }
      const saved = await downloadMangaPage(
        manga.id,
        manga.title,
        chapter.chapter,
        page.url,
        pageIndex,
        page.headers,
        chapter.id,
        enhanced,
        settings.mangaKeepUpscaledOnly,
      );
      setExportNotice(t(saved ? "Page downloaded" : "Could not download page"));
      return !!saved;
    } catch (error) {
      console.warn("[manga-download] export failed", error);
      setExportNotice(t("Could not download page"));
      return false;
    } finally {
      exportLock.current = false;
      setExportingPage(null);
    }
  };

  const [upscaleModels, setUpscaleModels] = useState({
    fast: false,
    best: false,
  });
  useEffect(() => {
    let alive = true;
    const refresh = async () => {
      const [fast, best] = await Promise.all([mangaUpscaleStatus(), bestModelStatus()]);
      if (alive)
        setUpscaleModels((old) => {
          const next = {
            fast: fast.installed,
            best: best.heights.length > 0,
          };
          return Object.keys(next).every(
            (k) => old[k as keyof typeof old] === next[k as keyof typeof next],
          )
            ? old
            : next;
        });
    };
    void refresh();
    const timer = window.setInterval(() => void refresh(), 5000);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, []);
  useMangaRemoteBinding({
    mangaId: manga.id,
    title: manga.title,
    cover: manga.cover ?? null,
    pid,
    chapterId: chapter.id,
    chapterIndex: index,
    chapterLabel: label,
    chapters: remoteChapters,
    pageIndex: displayPage,
    readingPosition: !paged && !loading ? readingPosition : undefined,
    display: {
      fullscreen,
      focusMode: prefs.focusMode,
      smartSpreads: prefs.smartSpreads,
      singleCover: prefs.singleCover,
      doubleGap: prefs.doubleGap,
      cropBorders: prefs.cropBorders,
      privateReading,
    },
    setDisplay: ({ fullscreen: requested, ...patch }) => {
      if (requested !== undefined && requested !== fullscreen) {
        void (requested ? enterWindowFullscreen() : exitWindowFullscreen());
      }
      if (Object.keys(patch).length) patchPrefs(patch);
    },
    pageCount: total,
    spread: spreadPages,
    doubleSpreads: double || (smartBook && bookLayoutReady) ? spreads : undefined,
    bookWidePages: smartBook && bookLayoutReady ? widePages : undefined,
    pageUrls,
    upscaledPageUrls: remoteUpscale.urls,
    upscaledStripSegments: remoteUpscale.segments,
    upscaleMode: settings.mangaUpscaleEnabled ? settings.mangaUpscaleQuality : "off",

    upscaleModels,
    autoScroll: { ...autoScroll.state, available: canAutoScroll },
    setAutoScroll: (patch) =>
      autoScroll.update({ ...patch, running: canAutoScroll ? patch.running : false }),
    setUpscaleMode: (mode) =>
      (mode === "off" || upscaleModels[mode]) &&
      update(
        mode === "off"
          ? { mangaUpscaleEnabled: false }
          : { mangaUpscaleEnabled: true, mangaUpscaleQuality: mode },
      ),
    zoom: prefs.zoom,
    canZoom: true,
    rtl,
    fit: prefs.fit,
    bg: prefs.bg,
    mode: effMode,
    hasPrev: !atFirstChapter,
    hasNext: !atLastChapter,
    nextChapterIndex: nextIndex ?? undefined,
    prevChapterIndex: prevIndex ?? undefined,
    turnPage: (dir) => {
      stopAutoScroll();
      followAnchor.current = null;
      if (book) bookTurn(dir);
      else if (dir === "next") nextPage();
      else prevPage();
    },
    setPage: (p, scroll, vel) => {
      stopAutoScroll();
      if (paged || book || scroll == null) {
        if (remoteSeekRaf.current) cancelAnimationFrame(remoteSeekRaf.current);
        remoteSeekRaf.current = 0;
        pendingRemoteSeek.current = null;
        remoteSetPage(p, scroll, vel);
        return;
      }
      // Absolute phone scroll samples supersede one another. Coalesce bursts
      // before touching layout, but never delay discrete page turns.
      pendingRemoteSeek.current = { page: p, scroll, vel };
      if (remoteSeekRaf.current) return;
      remoteSeekRaf.current = requestAnimationFrame(() => {
        remoteSeekRaf.current = 0;
        const target = pendingRemoteSeek.current;
        pendingRemoteSeek.current = null;
        if (target) remoteSetPage(target.page, target.scroll, target.vel);
      });
    },
    jumpChapter: onChangeIndex,
    zoomBy,
    setZoom: (z) => patchPrefs({ zoom: book ? Math.max(1, z) : z }),
    pan: (dx, dy) => {
      stopAutoScroll();
      followAnchor.current = null;
      if (book) bookApi.current?.pan?.(dx, dy);
      else scrollRef.current?.scrollBy({ left: dx, top: dy });
    },
    flipProgress: (p) => {
      if (book) bookApi.current?.drag?.(p);
    },
    flipEnd: (commit, dir) => {
      stopAutoScroll();
      if (book) bookApi.current?.dragEnd?.(commit, dir);
    },
    setRtl: (r) => patchPrefs({ rtl: r }),
    setPagesHidden: (h) => {
      if (h) stopAutoScroll();
      setPagesHidden(h);
    },
    setMode: (m) => {
      setAutoLong(false);
      patchPrefs({ mode: m });
    },
    setFit: (f) => patchPrefs({ fit: f }),
    setBg: (b) => patchPrefs({ bg: b }),
    isPrivate: () => disableMangaPersistence || privateRef.current || getPrivateReading(prefsKey),
    downloadPage: exportPage,
    bookmarkCurrent: () => bookmarkCurrent,
    jumpBookmark,
    close: onExit,
    exitLocalReader: exitLocalSeq,
  });

  const titleCompleted =
    atLastChapter && finishedTitleStatus(chapter, manga.completionContext) === "completed";
  const completeCard = (
    <ReaderComplete
      atLastChapter={atLastChapter}
      titleCompleted={titleCompleted}
      label={chapterLabel(chapter)}
      nextLeft={nextLeft}
      onNext={() => nextIndex != null && onChangeIndex(nextIndex)}
      onExit={onExit}
    />
  );

  return createPortal(
    <div
      data-harbor-manga-reader
      style={night.style}
      data-reader-keyboard-active={
        !settingsOpen && !bookmarksOpen && !pickBookmark && matchQueue.length === 0
          ? "true"
          : undefined
      }
      data-private-reading={privateReading ? "true" : undefined}
      ref={persistenceDisabled ? undefined : chapterContext}
      onPointerDownCapture={(e) => {
        if (
          autoScroll.state.running &&
          !(e.target as Element).closest("[data-auto-scroll-control]")
        )
          stopAutoScroll();
      }}
      className={`fixed inset-0 z-[80] ${BG[prefs.bg]} text-ink`}
    >
      {readerBackground.image && (
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 -z-10"
          style={readerBackgroundStyle(readerBackground.image, readerBackground.transform)}
        />
      )}
      {readerBackground.input}
      {readerBackground.error && (
        <div className="absolute left-1/2 top-20 z-[95] max-w-md -translate-x-1/2 rounded-xl bg-elevated p-4">
          {readerBackground.error}
        </div>
      )}
      <div
        ref={scrollRef}
        data-reader-scroll
        style={!paged ? { overflowAnchor: "none" } : undefined}
        dir={horizontal ? (rtl ? "rtl" : "ltr") : undefined}
        className={`absolute inset-0 overscroll-contain ${
          book ? "overflow-hidden" : horizontal ? "overflow-auto" : "overflow-y-auto"
        }`}
        onClick={(e) => {
          if (paged) return;
          const t = e.target as HTMLElement;
          if (t.closest("button, a, [role='button']")) return;
          toggleChrome();
        }}
      >
        {loading ? (
          <ReaderLoading />
        ) : failed ? (
          <ReaderFailed onRetry={() => setReloadTick((t) => t + 1)} onExit={onExit} />
        ) : book && !complete ? (
          <div className="absolute inset-x-0 bottom-0 top-14">
            {smartBook && !bookLayoutReady ? (
              <ReaderLoading />
            ) : (
              <BookComponent
                key={chapter.id}
                paperPhysics
                cropBorders={prefs.cropBorders}
                groups={spreads}
                widePages={widePages}
                pages={pageUrls}
                pageOverrides={bookUpscaledPages}
                rtl={rtl}
                bg={readerBackground.image ? "transparent" : BG_HEX[prefs.bg]}
                contextActions={readerBackground.actions}
                resumePage={bookStart}
                soundEnabled={prefs.flipSound}
                zoom={prefs.zoom}
                pageHeaders={pageHeaders}
                onProgress={(p, sp) => {
                  setCurrentPage(p);
                  setBookSpread(sp);
                  recordBookPage(p, Math.max(...sp.split("-").map(Number).filter(Number.isFinite)));
                }}
                onReady={(api) => {
                  bookApi.current = api;
                  const pending = pendingBookPage.current;
                  if (pending != null) {
                    pendingBookPage.current = null;
                    remoteSetPage(pending);
                  }
                }}
              />
            )}
          </div>
        ) : paged ? (
          <div
            className={`${double && !complete && orderedSpread.length === 2 ? "grid grid-cols-2" : "flex justify-center"} min-h-full items-center px-4 py-3`}
            style={double ? { gap: `${prefs.doubleGap}px` } : undefined}
            onClick={(e) => {
              const t = e.target as HTMLElement;
              if (t.closest("button, a, [role='button']")) return;
              const x =
                (e.clientX - e.currentTarget.getBoundingClientRect().left) /
                e.currentTarget.clientWidth;
              if (x < 0.35) (rtl ? nextPage : prevPage)();
              else if (x > 0.65) (rtl ? prevPage : nextPage)();
              else toggleChrome();
            }}
          >
            {complete ? (
              <div className="flex min-h-[80vh] items-center justify-center">{completeCard}</div>
            ) : double ? (
              orderedSpread.map((i, slot) => (
                <PageImage
                  hdrDisplay={hdr !== null}
                  key={pageCacheKey(i)}
                  cropBorders={prefs.cropBorders}
                  onAspect={(value) => reportAspect(i, value)}
                  inline
                  spreadSide={
                    orderedSpread.length === 2 ? (slot === 0 ? "left" : "right") : undefined
                  }
                  url={pages[i]?.url ?? ""}
                  headers={pages[i]?.headers}
                  cacheKey={pageCacheKey(i)}
                  className="block"
                  style={spread.length === 1 ? pStyle : dStyle}
                />
              ))
            ) : (
              <PageImage
                hdrDisplay={hdr !== null}
                key={pageCacheKey(displayPage)}
                cropBorders={prefs.cropBorders}
                url={pages[displayPage]?.url ?? ""}
                headers={pages[displayPage]?.headers}
                cacheKey={pageCacheKey(displayPage)}
                className="m-auto block"
                style={pStyle}
              />
            )}
          </div>
        ) : horizontal ? (
          <div className="flex h-full w-max min-w-full items-center">
            {pages.map((page, i) => (
              <div
                key={i}
                data-page={i}
                ref={(el) => {
                  pageEls.current[i] = el;
                }}
                className="h-full shrink-0"
              >
                <PageImage
                  hdrDisplay={hdr !== null}
                  url={page.url}
                  headers={page.headers}
                  cacheKey={pageCacheKey(i)}
                  cropBorders={prefs.cropBorders}
                  deferNativeFetch
                  fillHeight
                  className="block"
                  style={hStyle}
                />
              </div>
            ))}
            <div className="flex h-full w-[50vw] shrink-0 items-center justify-center px-16">
              {completeCard}
            </div>
          </div>
        ) : (
          <div className="flex flex-col items-center gap-0 pb-28">
            {pages.map((page, i) => (
              <div
                key={i}
                data-page={i}
                ref={(el) => {
                  pageEls.current[i] = el;
                }}
                className="flex w-full justify-center"
              >
                <div className="relative inline-block">
                  <PageImage
                    hdrDisplay={hdr !== null}
                    url={page.url}
                    headers={page.headers}
                    cacheKey={pageCacheKey(i)}
                    cropBorders={prefs.cropBorders}
                    preserveVerticalGaps
                    deferNativeFetch
                    className="block"
                    style={longStyle}
                  />
                  {i === displayPage && prefs.enablePageDownload && page.url && (
                    <button
                      type="button"
                      onClick={() => void exportPage(i)}
                      disabled={exportingPage !== null}
                      aria-busy={exportingPage === i}
                      className="absolute -right-12 top-16 z-10 grid h-9 w-9 place-items-center bg-canvas/85 text-accent shadow-[0_4px_16px_-4px_rgba(0,0,0,0.5)] backdrop-blur-md transition duration-150 hover:bg-accent hover:text-canvas active:scale-90"
                      aria-label={t("Download current page")}
                    >
                      {exportingPage === i ? (
                        <LoaderCircle size={17} className="animate-spin" />
                      ) : (
                        <Download size={17} />
                      )}
                    </button>
                  )}
                </div>
              </div>
            ))}
            <div className="flex w-full justify-center py-16">{completeCard}</div>
          </div>
        )}
      </div>

      {exportNotice && (
        <div
          role="status"
          className="pointer-events-none absolute inset-x-0 top-16 z-[70] flex justify-center"
        >
          <span className="rounded-full bg-canvas/95 px-4 py-2 text-sm text-ink shadow-lg">
            {exportNotice}
          </span>
        </div>
      )}
      {pagesHidden && !loading && !failed && (
        <div className="pointer-events-none absolute inset-0 z-30 flex items-center justify-center bg-black">
          <div className="flex flex-col items-center gap-2 px-6 text-center">
            <EyeOff size={30} strokeWidth={1.8} className="text-ink-subtle" />
            <p className="text-[15px] font-semibold text-ink">{t("Chapter hidden")}</p>
            <p className="text-[12.5px] text-ink-subtle">{t("Reading on phone")}</p>
            <button
              type="button"
              onClick={() => {
                setPagesHidden(false);
                setExitLocalSeq((n) => n + 1);
              }}
              className="pointer-events-auto mt-2 flex h-11 items-center gap-1.5 rounded-full bg-accent px-5 text-[13.5px] font-semibold text-canvas transition-transform active:scale-95"
            >
              <BookOpen size={15} strokeWidth={2.4} /> {t("Read here")}
            </button>
          </div>
        </div>
      )}

      {!loading && !failed && !complete && controlsVisible && (
        <ReaderNav
          pos={prefs.navPos}
          nextLeft={nextLeft}
          onPrev={book ? () => bookApi.current?.prev() : prevPage}
          onNext={
            book ? (bookAtEnd ? advanceFromBookEnd : () => bookApi.current?.next()) : nextPage
          }
        />
      )}

      {!loading && !failed && (
        <EndOfChapterHint
          visible={atChapterEnd && !prefs.hideChapterEndHint && !hintDismissed}
          atLastChapter={atLastChapter}
          titleCompleted={titleCompleted}
          nextLeft={nextLeft}
          nextLabel={nextIndex != null ? chapterLabel(chapters[nextIndex]) : undefined}
          onNext={() => nextIndex != null && onChangeIndex(nextIndex)}
          onDismiss={() => setHintDismissed(true)}
        />
      )}

      <div
        className="absolute inset-x-0 top-0 z-40"
        onTouchStart={barVisible ? showChrome : undefined}
        onTouchMove={barVisible ? showChrome : undefined}
      >
        <ReaderBar
          visible={barVisible}
          chapters={collapsed}
          index={orderPos}
          onJumpChapter={(pos) => onChangeIndex(readingOrder[pos] ?? 0)}
          onChapterMenuOpenChange={setChapterMenuOpen}
          fullscreen={fullscreen}
          onToggleFullscreen={toggleFullscreen}
          onOpenSettings={() => setSettingsOpen((v) => !v)}
          onExit={onExit}
          onOpenDetail={onExit}
          flipSound={book ? prefs.flipSound : null}
          onToggleFlipSound={() => patchPrefs({ flipSound: !prefs.flipSound })}
          privateReading={privateReading}
          onTogglePrivateReading={() => patchPrefs({ privateReading: !privateReading })}
          nightReading={night.active}
          onToggleNightReading={night.toggle}
        />
      </div>

      {settingsOpen && (
        <ReaderSettings
          prefs={{ ...prefs, privateReading }}
          onChange={(patch) => {
            if (patch.mode) setAutoLong(false);
            patchPrefs(patch);
          }}
          onClose={() => setSettingsOpen(false)}
          night={night}
          backgroundControls={readerBackground.controls}
          backgroundError={readerBackground.error}
        />
      )}

      {!persistenceDisabled && controlsVisible && !chapterMenuOpen && !loading && !failed && (
        <button
          type="button"
          onClick={() => setBookmarksOpen((v) => !v)}
          onMouseDown={(e) => e.preventDefault()}
          className={`absolute end-6 top-[70px] z-[92] grid h-11 w-11 place-items-center rounded-full bg-canvas/85 shadow-[0_4px_16px_-4px_rgba(0,0,0,0.5)] backdrop-blur-md transition duration-150 hover:text-accent active:scale-90 ${bookmarksOpen ? "text-accent" : "text-ink-muted"}`}
          aria-label={t("Bookmarks")}
        >
          <Bookmark size={19} />
        </button>
      )}

      {!disableMangaPersistence &&
        controlsVisible &&
        !chapterMenuOpen &&
        !loading &&
        !failed &&
        effMode === "long" && (
          <button
            type="button"
            onClick={() => patchPrefs({ enablePageDownload: !prefs.enablePageDownload })}
            onMouseDown={(e) => e.preventDefault()}
            className={`absolute end-6 top-[124px] z-[92] grid h-11 w-11 place-items-center rounded-full bg-canvas/85 shadow-[0_4px_16px_-4px_rgba(0,0,0,0.5)] backdrop-blur-md transition duration-150 hover:text-accent active:scale-90 ${prefs.enablePageDownload ? "text-accent" : "text-ink-muted"}`}
            aria-label={t("Download page")}
            aria-pressed={prefs.enablePageDownload}
          >
            <Download size={19} />
          </button>
        )}

      {!privateReading && bookmarksOpen && (
        <BookmarksPanel
          mangaId={manga.id}
          current={bookmarkCurrent}
          canPick={(book || double) && spreadPages.length > 1}
          onPickPage={startPickBookmark}
          onJump={jumpBookmark}
          onClose={() => setBookmarksOpen(false)}
        />
      )}

      {!privateReading && pickBookmark && (
        <BookmarkPagePicker
          pages={spreadPages}
          onPick={bookmarkAtPage}
          onCancel={() => setPickBookmark(false)}
        />
      )}

      {!privateReading && matchQueue.length > 0 && (
        <ReaderMatchPicker
          title={matchQueue[0].title}
          pid={pid}
          trackers={matchQueue.map((r) => r.tracker)}
          shortcut={isBindingSet(matchBinding) ? formatBindingForDisplay(matchBinding) : undefined}
          onClose={() => setMatchQueue([])}
        />
      )}

      {!loading && !failed && !book && (
        <ReaderProgressMeter
          currentPage={currentPage}
          totalPages={total}
          chapterNumber={chapter.chapter}
          visible={!controlsVisible}
          nextLeft={nextLeft}
        />
      )}

      {!loading &&
        !failed &&
        !complete &&
        !pagesHidden &&
        (controlsVisible || autoScroll.state.running || autoScrollExpanded) && (
          <div className="absolute start-4 z-[45]" style={{ bottom: book ? 24 : 84 }}>
            <AutoScrollControl
              state={autoScroll.state}
              update={autoScroll.update}
              paged={paged}
              disabled={!canAutoScroll}
              expanded={autoScrollExpanded}
              onExpandedChange={setAutoScrollExpanded}
            />
          </div>
        )}
      {!book && (
        <div
          className="absolute inset-x-0 bottom-0 z-40"
          onTouchStart={footerVisible ? showChrome : undefined}
          onTouchMove={footerVisible ? showChrome : undefined}
        >
          <ReaderFooter
            visible={footerVisible}
            mode={effMode}
            nextLeft={nextLeft}
            currentPage={displayPage}
            totalPages={total}
            pageLabel={double && spreadPages.length ? spreadPages.join("-") : undefined}
            onScrubTo={goToPage}
            onPrevPage={prevPage}
            onNextPage={nextPage}
            atFirstChapter={atFirstChapter}
            atLastChapter={atLastChapter}
            onPrevChapter={() => prevIndex != null && onChangeIndex(prevIndex)}
            onNextChapter={() => nextIndex != null && onChangeIndex(nextIndex)}
            zoom={prefs.zoom}
            onZoom={(z) => patchPrefs({ zoom: z })}
          />
        </div>
      )}

      {!loading && !failed && controlsVisible && total > 0 && (
        <ReaderPageJump
          currentPage={displayPage}
          totalPages={total}
          label={(book || double) && spreadPages.length ? spreadPages.join("-") : undefined}
          onJump={(n) => {
            if (book) {
              bookApi.current?.goToPage(n + 1);
              setCurrentPage(n);
            } else {
              goToPage(n);
            }
          }}
        />
      )}
    </div>,
    document.body,
  );
}

function chapterLabel(c: MangaChapter): string {
  if (c.chapter) return t("Chapter {n}", { n: c.chapter });
  return c.title || t("Oneshot");
}

function connectedTrackers(): MangaTracker[] {
  const out: MangaTracker[] = [];
  if (anilistMangaAuthed()) out.push("anilist");
  if (malMangaAuthed()) out.push("mal");
  return out;
}
