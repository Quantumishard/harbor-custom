import { useEffect, useMemo, useRef, useState } from "react";
import { Moon, ShieldCheck, X } from "lucide-react";
import { useNightReading } from "@/lib/manga/use-night-reading";
import { NightReadingSettings } from "@/views/manga/manga-reader/night-reading-settings";
import { readingScope, canReplayReadingPosition } from "@/lib/remote/manga-devices";
import { viewportReadingPosition } from "@/lib/manga/reading-position";
import { isRtl, useT, useUiLanguage } from "@/lib/i18n";
import { useReducedMotion } from "@/lib/use-reduced-motion";
import { useMobileRemote } from "../mobile-remote";
import { ReaderTopbar } from "./reader-topbar";
import { ReaderDock } from "./reader-dock";
import { ModeStrip } from "./mode-strip";
import { ModePaged } from "./mode-paged";
import { ModeBook } from "./mode-book";
import type { BookApi } from "@/views/manga/manga-reader/book-view";
import { useLocalPager } from "./hooks/use-local-pager";
import {
  buildSpreads,
  spreadAt,
  adjacentSpread,
  visibleSpreadNumbers,
} from "@/lib/manga/spread-layout";
import { useReaderFullscreen } from "./hooks/use-reader-fullscreen";
import { useReaderWakeLock } from "./hooks/use-reader-wake-lock";
import { RemoteUpscaleControl } from "./remote-upscale-control";
import { AutoScrollControl } from "@/views/manga/manga-reader/auto-scroll-control";
import { useAutoScrollState, useAutoPageTurn } from "@/lib/manga/use-auto-scroll";
import {
  loadLocalMode,
  loadLocalRtl,
  loadLocalZoom,
  loadStripPreview,
  mapDesktopMode,
  mapLocalToDesktopMode,
  saveLocalMode,
  saveLocalRtl,
  saveLocalZoom,
  saveStripPreview,
  type LocalMode,
} from "./local-reader-types";

export function MangaLocalReader({ onExit }: { onExit: () => void }) {
  const { connected, snapshot, sendCommand } = useMobileRemote();
  const reduce = useReducedMotion();
  const t = useT();
  const m = snapshot.manga;

  const [mode, setMode] = useState<LocalMode>(() =>
    m ? mapDesktopMode(m.mode) : loadLocalMode("strip"),
  );
  const [chromeHidden, setChromeHidden] = useState(false);
  const night = useNightReading("harbor.localreader.nightReading.v1");
  const [nightOpen, setNightOpen] = useState(false);
  const { fullscreen, toggleFullscreen, exitFullscreen } = useReaderFullscreen(
    Boolean(m?.open),
    setChromeHidden,
  );
  useReaderWakeLock(Boolean(m?.open));
  const autoScroll = useAutoScrollState("harbor.localreader.autoScroll.v1");
  const [showPreview, setShowPreview] = useState(loadStripPreview);
  const [localZoom, setLocalZoomState] = useState(() => (mode === "book" ? 1 : loadLocalZoom()));
  const [zoomFlash, setZoomFlash] = useState(false);
  const zoomFlashTimer = useRef(0);
  const zoomPct = Math.round(localZoom * 100);
  useEffect(() => {
    if (!chromeHidden) {
      setZoomFlash(false);
      window.clearTimeout(zoomFlashTimer.current);
      return;
    }
    setZoomFlash(true);
    window.clearTimeout(zoomFlashTimer.current);
    zoomFlashTimer.current = window.setTimeout(() => setZoomFlash(false), 1500);
    return () => window.clearTimeout(zoomFlashTimer.current);
  }, [zoomPct, chromeHidden]);
  const [bookSpread, setBookSpread] = useState("");
  const [bookStart, setBookStart] = useState(() => m?.pageIndex ?? 0);
  const bookApiLocal = useRef<BookApi | null>(null);
  const bookFollow = useRef<number | null>(null);
  const [bookActual, setBookActual] = useState(-1);
  const bookIntent = useRef(false);

  const chapterId = m?.chapterId ?? "";
  const chapterIndex = m?.chapterIndex ?? 0;
  const chapterLabel = m?.chapterLabel ?? "";
  const [localRtl, setLocalRtl] = useState<boolean | null>(() => m?.rtl ?? loadLocalRtl());
  const rtl = m?.rtl ?? localRtl ?? true;
  const appRtl = isRtl(useUiLanguage());
  const hasPrev = m?.hasPrev ?? false;
  const hasNext = m?.hasNext ?? false;

  const rawPages = m?.pageUrls;
  const pageSignature = JSON.stringify(rawPages ?? []);
  const pages = useMemo<string[]>(() => JSON.parse(pageSignature), [pageSignature]);
  const upscaleSignature = JSON.stringify(m?.upscaledPageUrls ?? []);
  const enhancedUrls = useMemo<(string | null)[]>(
    () => JSON.parse(upscaleSignature),
    [upscaleSignature],
  );
  const total = pages.length || (m?.pageCount ?? 0);

  const scope = m?.scope ?? readingScope(m?.mangaId ?? "", chapterId);
  const rootRef = useRef<HTMLDivElement>(null);

  const snapshotPage =
    mode === "strip" || mode === "strip-h"
      ? (m?.readingPosition?.page ?? m?.pageIndex ?? 0)
      : (m?.pageIndex ?? 0);
  const authoritative = { page: snapshotPage, fraction: m?.readingPosition?.fraction };
  const pendingProgress = useRef<{
    scope: string;
    page: number;
    scroll?: number;
    base: typeof authoritative;
  } | null>(null);
  if (pendingProgress.current?.scope !== scope) pendingProgress.current = null;
  const { page, setPage } = useLocalPager(
    scope,
    total,
    snapshotPage,
    connected && !pendingProgress.current,
  );

  useEffect(() => {
    if (mode !== "book" || !connected || pendingProgress.current || bookActual === snapshotPage)
      return;
    const timer = window.setTimeout(() => {
      const api = bookApiLocal.current;
      if (!api) return;
      bookFollow.current = snapshotPage;
      api.goToPage(snapshotPage + 1);
      setPage(snapshotPage);
    }, 1300);
    return () => window.clearTimeout(timer);
  }, [mode, connected, snapshotPage, bookActual, scope]);

  const double = mode === "double";
  const groups = useMemo(
    () => m?.doubleSpreads ?? buildSpreads(total, [], false),
    [m?.doubleSpreads, total],
  );
  const pair = double ? spreadAt(groups, page) : [page];
  const anchor = pair[0];

  const firstChapter = useRef(true);
  const exitSeqSeen = useRef<number | null>(null);
  useEffect(() => {
    const seq = m?.exitLocalReader ?? 0;
    if (exitSeqSeen.current == null) {
      exitSeqSeen.current = seq;
      return;
    }
    if (seq !== exitSeqSeen.current) {
      exitSeqSeen.current = seq;
      onExit();
    }
  }, [m?.exitLocalReader, onExit]);
  useEffect(() => {
    if (!connected) return;
    sendCommand({ action: "mangaSetPagesHidden", hidden: !loadStripPreview() });
    return () => {
      sendCommand({ action: "mangaSetPagesHidden", hidden: false });
    };
  }, [connected, sendCommand]);
  useEffect(() => {
    if (firstChapter.current) {
      firstChapter.current = false;
      return;
    }
    setBookStart(m?.pageIndex ?? 0);
    setBookSpread("");
    setBookActual(-1);
    bookFollow.current = null;
    bookIntent.current = false;
  }, [chapterId]);

  const prevMode = useRef(mode);
  useEffect(() => {
    if (mode === "book" && prevMode.current !== "book") {
      setBookStart(page);
      setBookSpread("");
      setLocalZoom(1);
    }
    prevMode.current = mode;
  }, [mode, page]);

  const desktopMapped = mapDesktopMode((m?.mode as any) ?? "long");
  const desktopModeRef = useRef(desktopMapped);
  useEffect(() => {
    if (desktopMapped === desktopModeRef.current) return;
    desktopModeRef.current = desktopMapped;
    setMode(desktopMapped);
    saveLocalMode(desktopMapped);
  }, [desktopMapped]);

  const reportRef = useRef({ scope, page: -1, frac: -1, at: 0 });
  if (reportRef.current.scope !== scope) reportRef.current = { scope, page: -1, frac: -1, at: 0 };
  // Replay only the most recent local reading position, and only into the same
  // manga/chapter after the new socket has received an authoritative snapshot.
  useEffect(() => {
    const pending = pendingProgress.current;
    if (!connected || !pending || pending.scope !== scope) return;
    if (!canReplayReadingPosition(pending.base, authoritative)) {
      pendingProgress.current = null;
      setPage(snapshotPage);
      return;
    }
    if (
      sendCommand({
        action: "mangaSetPage",
        scope,
        page: pending.page,
        scroll: pending.scroll,
        vel: 0,
      })
    ) {
      setPage(pending.page);
      pendingProgress.current = null;
    }
  }, [connected, scope, sendCommand, snapshotPage, m?.readingPosition?.fraction]);
  const reportStripPage = (page: number, scroll?: number, vel?: number) => {
    setPage(page);
    const last = reportRef.current;
    const frac =
      scroll == null
        ? page === last.page
          ? last.frac
          : 0
        : Math.max(0, Math.min(1, Math.round(scroll * 100000) / 100000));
    const v = vel == null || !Number.isFinite(vel) ? 0 : Math.round(vel * 100000) / 100000;
    if (page === last.page && frac === last.frac && performance.now() - last.at < 200) return;
    reportRef.current = { scope, page, frac, at: performance.now() };
    const sent = sendCommand(
      scroll == null
        ? { action: "mangaSetPage", scope, page }
        : { action: "mangaSetPage", scope, page, scroll: frac, vel: v },
    );
    pendingProgress.current = sent
      ? null
      : {
          scope,
          page,
          scroll: scroll == null ? undefined : frac,
          base: pendingProgress.current?.base ?? authoritative,
        };
  };

  const pageLabel = useMemo(() => {
    if (total <= 0) return "";
    if (mode === "book" && bookSpread) {
      const nums = visibleSpreadNumbers(
        bookSpread.split("-").map((n) => Number(n) - 1),
        rtl,
        total,
      );
      return `${nums.join("-")} / ${total}`;
    }
    if (double) {
      const nums = visibleSpreadNumbers(pair, rtl, total);
      return `${nums.join("-")} / ${total}`;
    }
    return `${Math.min(page + 1, total)} / ${total}`;
  }, [mode, bookSpread, double, page, total, pair, rtl]);

  const strip = mode === "strip" || mode === "strip-h";
  const stopAutoScroll = () => autoScroll.update({ running: false });
  useEffect(() => {
    stopAutoScroll();
  }, [scope, mode]);
  useAutoPageTurn(
    autoScroll.state.running && !strip && total > 0 && !!m?.open,
    autoScroll.state.interval,
    scope + mode,
    () => {
      const lastBookPage = Math.max(
        0,
        ...bookSpread.split("-").map(Number).filter(Number.isFinite),
      );
      if (mode === "book") {
        if (lastBookPage >= total || page >= total - 1) stopAutoScroll();
        else {
          bookIntent.current = true;
          bookApiLocal.current?.next();
        }
      } else if (double ? adjacentSpread(groups, anchor, "next") >= total : page >= total - 1)
        stopAutoScroll();
      else turn("next");
    },
    stopAutoScroll,
  );
  if (!m || !m.open) return null;

  const jumpChapter = (index: number) => sendCommand({ action: "mangaJumpChapter", index });

  const turn = (dir: "next" | "prev") => {
    if (dir === "next") {
      const target = double ? adjacentSpread(groups, anchor, "next") : anchor + 1;
      if (target < total) reportStripPage(target);
      else if (hasNext) jumpChapter(m.nextChapterIndex ?? chapterIndex + 1);
    } else {
      const target = double ? adjacentSpread(groups, anchor, "prev") : anchor - 1;
      if (target >= 0) reportStripPage(target);
      else if (hasPrev) jumpChapter(m.prevChapterIndex ?? chapterIndex - 1);
    }
  };

  const pickMode = (next: LocalMode) => {
    setMode(next);
    saveLocalMode(next);
    sendCommand({ action: "mangaSetMode", mode: mapLocalToDesktopMode(next) });
    setLocalZoom(1);
    if (next === "double") reportStripPage(page);
  };

  const togglePreview = (next: boolean) => {
    setShowPreview(next);
    saveStripPreview(next);
    sendCommand({ action: "mangaSetPagesHidden", hidden: !next });
  };

  const toggleDirection = () => {
    const next = !rtl;
    setLocalRtl(next);
    saveLocalRtl(next);
    sendCommand({ action: "mangaSetRtl", rtl: next });
  };

  const handleExit = () => {
    // Flush the actual visible position before returning to the desktop,
    // even if the final scroll event is still waiting in its throttle window.
    if (strip) {
      const root = rootRef.current?.querySelector<HTMLElement>("[data-reader-scroll]");
      if (root) {
        const pos = viewportReadingPosition(
          root,
          Array.from(root.querySelectorAll<HTMLElement>("[data-page]")),
          mode === "strip-h",
          rtl,
        );
        if (pos && performance.now() - reportRef.current.at < 1200)
          reportStripPage(pos.page, pos.fraction, 0);
      }
    }
    exitFullscreen();
    setShowPreview(true);
    saveStripPreview(true);
    sendCommand({ action: "mangaSetPagesHidden", hidden: false });
    onExit();
  };

  const setLocalZoom = (z: number) => {
    const clamped = Math.max(0.5, Math.min(3, Math.round(z * 100) / 100));
    setLocalZoomState(clamped);
    saveLocalZoom(clamped);
  };

  const toggleChrome = () => setChromeHidden((v) => !v);
  const chromeVisible = !chromeHidden;
  const chromeCls = `${reduce ? "" : "transition-opacity duration-200 motion-reduce:transition-none "}${
    chromeVisible ? "opacity-100" : "pointer-events-none opacity-0"
  }`;
  const zoomBadgeVisible = (chromeVisible && zoomPct !== 100) || zoomFlash;
  const waiting = pages.length === 0;

  return (
    <div
      ref={rootRef}
      style={night.style}
      onPointerDownCapture={(e) => {
        if (mode === "book" && (e.target as Element).closest(".harbor-flipbook")) {
          bookIntent.current = true;
          bookFollow.current = null;
        }
        if (
          autoScroll.state.running &&
          !(e.target as Element).closest("[data-auto-scroll-control]")
        )
          stopAutoScroll();
      }}
      data-manga-fullscreen={fullscreen ? "" : undefined}
      className="fixed inset-0 z-[70] select-none overflow-hidden bg-[#0b0b0d] text-ink"
    >
      <div className="absolute inset-0">
        {waiting ? (
          <div className="grid h-full w-full place-items-center">
            <div className="flex flex-col items-center gap-3 text-ink-subtle">
              <span className="h-8 w-8 rounded-full border-2 border-edge-soft border-t-accent animate-spin motion-reduce:animate-none" />
              <span className="text-[13px] font-medium">{t("Loading chapter")}</span>
            </div>
          </div>
        ) : mode === "strip" || mode === "strip-h" ? (
          <ModeStrip
            key={scope + mode}
            pages={pages}
            enhancedUrls={enhancedUrls}
            stripSegments={m.upscaledStripSegments}
            cropBorders={m.display?.cropBorders}
            initialPage={page}
            initialFraction={
              m.readingPosition?.page === page ? m.readingPosition.fraction : undefined
            }
            followPage={connected && !pendingProgress.current ? snapshotPage : page}
            followFraction={
              connected && !pendingProgress.current ? m.readingPosition?.fraction : undefined
            }
            onPageChange={(p, f) => reportStripPage(p, f)}
            onScrollState={(p, f, v) => reportStripPage(p, f, v)}
            onToggleChrome={toggleChrome}
            direction={mode === "strip-h" ? "horizontal" : "vertical"}
            rtl={rtl}
            zoom={localZoom}
            applyZoom
            autoScroll={autoScroll.state}
            onStopAutoScroll={stopAutoScroll}
            onNextChapter={
              hasNext ? () => jumpChapter(m.nextChapterIndex ?? chapterIndex + 1) : undefined
            }
            nextChapterLabel={
              m.chapters.find((c) => c.index === (m.nextChapterIndex ?? chapterIndex + 1))?.label
            }
            onZoom={setLocalZoom}
          />
        ) : mode === "book" ? (
          <ModeBook
            key={scope}
            pages={pages}
            enhancedUrls={enhancedUrls}
            cropBorders={m.display?.cropBorders}
            groups={m.doubleSpreads}
            widePages={m.bookWidePages}
            rtl={rtl}
            resumePage={bookStart}
            zoom={localZoom}
            onZoom={setLocalZoom}
            onToggleChrome={toggleChrome}
            onProgress={(p, sp) => {
              setBookActual(p);
              // A programmatic seek or initial book load is not a new local turn.
              if (bookFollow.current !== null) {
                if (p === bookFollow.current) bookFollow.current = null;
              } else if (bookIntent.current && p !== snapshotPage) {
                bookIntent.current = false;
                reportStripPage(p);
              }
              setBookSpread(sp);
            }}
            onTurn={(dir) => {
              bookIntent.current = true;
              bookFollow.current = null;
              if (dir === "next") bookApiLocal.current?.next();
              else bookApiLocal.current?.prev();
            }}
            onReady={(api) => {
              bookApiLocal.current = api;
              bookIntent.current = false;
              bookFollow.current = snapshotPage;
              if (bookStart !== snapshotPage) api.goToPage(snapshotPage + 1);
            }}
          />
        ) : (
          <ModePaged
            pages={pages}
            enhancedUrls={enhancedUrls}
            cropBorders={m.display?.cropBorders}
            anchor={anchor}
            total={total}
            rtl={rtl}
            double={double}
            spread={pair}
            onTurn={turn}
            onToggleChrome={toggleChrome}
            zoom={localZoom}
            onZoom={setLocalZoom}
          />
        )}
      </div>

      {!connected && (
        <div
          role="status"
          className="pointer-events-none absolute inset-x-0 top-0 z-30 flex justify-center"
          style={{ paddingTop: "calc(env(safe-area-inset-top, 0px) + 8px)" }}
        >
          <span className="rounded-full bg-elevated/95 px-4 py-2 text-xs font-medium text-ink-muted">
            {t("Reconnecting to your computer")}
          </span>
        </div>
      )}
      <div inert={chromeHidden} className={`absolute inset-x-0 top-0 z-20 ${chromeCls}`}>
        <ReaderTopbar
          chapterLabel={chapterLabel}
          pageLabel={pageLabel}
          mode={mode}
          reduce={reduce}
          showPreview={showPreview}
          rtl={rtl}
          onExit={handleExit}
          onPickMode={pickMode}
          onTogglePreview={togglePreview}
          onToggleDirection={toggleDirection}
          fullscreen={fullscreen}
          onToggleFullscreen={toggleFullscreen}
        />
      </div>

      <div inert={chromeHidden} className={`absolute inset-x-0 bottom-0 z-20 ${chromeCls}`}>
        <ReaderDock
          hasPrev={hasPrev}
          hasNext={hasNext}
          nextLeft={mode === "strip" ? appRtl : rtl}
          onPrev={() => jumpChapter(m.prevChapterIndex ?? chapterIndex - 1)}
          onNext={() => jumpChapter(m.nextChapterIndex ?? chapterIndex + 1)}
          extra={
            <>
              {m.display && (
                <button
                  type="button"
                  aria-label={t("Private reading")}
                  aria-pressed={!!m.display.privateReading}
                  title={t("Private reading")}
                  onClick={() =>
                    sendCommand({
                      action: "mangaSetDisplay",
                      display: { privateReading: !m.display!.privateReading },
                    })
                  }
                  className={`grid h-11 w-11 shrink-0 place-items-center rounded-full ${m.display.privateReading ? "bg-accent/15 text-accent" : "text-ink-muted"}`}
                >
                  <ShieldCheck size={19} />
                </button>
              )}
            </>
          }
          options={
            <div className="flex items-center justify-center gap-2">
              <RemoteUpscaleControl compact />
              <button
                type="button"
                aria-label={t("Night reading")}
                aria-expanded={nightOpen}
                onClick={() => setNightOpen((v) => !v)}
                className={`grid h-10 w-10 shrink-0 place-items-center rounded-full bg-elevated/80 ring-1 ring-edge-soft ${night.active ? "text-accent" : "text-ink-muted"}`}
              >
                <Moon size={19} />
              </button>
            </div>
          }
        />
      </div>

      {nightOpen && !chromeHidden && (
        <div
          className="absolute inset-0 z-40 flex items-end justify-center bg-black/40 p-4"
          onClick={() => setNightOpen(false)}
        >
          <div
            role="dialog"
            aria-label={t("Night reading")}
            aria-modal="true"
            className="w-full max-w-md max-h-[85%] overflow-y-auto rounded-3xl border border-edge-soft bg-raised p-5 shadow-xl"
            style={{ marginBottom: "env(safe-area-inset-bottom, 0px)" }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-2 flex justify-end">
              <button
                type="button"
                aria-label={t("Close")}
                onClick={() => setNightOpen(false)}
                className="grid h-9 w-9 place-items-center rounded-full bg-elevated text-ink-muted"
              >
                <X size={18} />
              </button>
            </div>
            <NightReadingSettings night={night} />
          </div>
        </div>
      )}
      {(!chromeHidden || autoScroll.state.running) && !waiting && (
        <div
          className="absolute start-4 z-30"
          style={{ bottom: "calc(env(safe-area-inset-bottom, 0px) + 144px)" }}
        >
          <AutoScrollControl state={autoScroll.state} update={autoScroll.update} paged={!strip} />
        </div>
      )}
      <button
        type="button"
        aria-label={t("Reset zoom")}
        onClick={() => setLocalZoom(1)}
        className={`absolute end-4 z-20 rounded-full bg-elevated/70 px-2.5 py-1 text-[11.5px] font-semibold tabular-nums ring-1 ring-edge-soft/50 backdrop-blur-xl transition-opacity duration-200 motion-reduce:transition-none ${
          zoomBadgeVisible ? "text-ink opacity-100" : "pointer-events-none opacity-0"
        }`}
        style={{ bottom: "calc(env(safe-area-inset-bottom, 0px) + 96px)" }}
      >
        {zoomPct}%
      </button>
    </div>
  );
}
