import { useEffect, useRef, useState, type CSSProperties } from "react";
import { ChevronRight, ChevronLeft, ChevronDown } from "lucide-react";
import { useT } from "@/lib/i18n";
import { centeredScrollOffset, viewportReadingPosition } from "@/lib/manga/reading-position";
import { ProxiedImg } from "./proxied-img";
import type { RemoteMangaStripSegment } from "@/lib/remote/protocol";
import { useAutoScrollMotion, type AutoScroll } from "@/lib/manga/use-auto-scroll";
import { usePinchZoom } from "./hooks/use-pinch-zoom";

const OBSERVER_FALLBACK_MS = 300;
const FOLLOW_IDLE_MS = 1200;

export function ModeStrip({
  pages,
  enhancedUrls,
  stripSegments,
  cropBorders,
  initialPage,
  initialFraction,
  followPage = initialPage,
  followFraction = initialFraction,
  onPageChange,
  onToggleChrome,
  onScrollState,
  direction = "vertical",
  rtl = false,
  showImages = true,
  zoom = 1,
  applyZoom = false,
  onZoom,
  onPan,
  autoScroll,
  onStopAutoScroll,
  onNextChapter,
  nextChapterLabel,
  renderPageAction,
}: {
  pages: string[];
  enhancedUrls?: (string | null)[];
  stripSegments?: RemoteMangaStripSegment[];
  cropBorders?: boolean;
  initialPage: number;
  initialFraction?: number;
  followPage?: number;
  followFraction?: number;
  onPageChange: (p: number, frac?: number) => void;
  onToggleChrome: () => void;
  onScrollState?: (page: number, frac: number, vel: number) => void;
  direction?: "vertical" | "horizontal";
  rtl?: boolean;
  showImages?: boolean;
  zoom?: number;
  applyZoom?: boolean;
  onZoom?: (z: number) => void;
  onPan?: (dx: number, dy: number) => void;
  autoScroll?: AutoScroll;
  onStopAutoScroll?: () => void;
  onNextChapter?: () => void;
  nextChapterLabel?: string;
  renderPageAction?: (pageIndex: number) => React.ReactNode;
}) {
  const t = useT();
  const rootRef = useRef<HTMLDivElement>(null);
  const els = useRef<Array<HTMLDivElement | null>>([]);
  const change = useRef(onPageChange);
  change.current = onPageChange;
  const scrollState = useRef(onScrollState);
  scrollState.current = onScrollState;
  const pinch = usePinchZoom({ zoom, onZoom, onPan, rootRef });

  const onRootClick = () => {
    if (pinch.shouldSuppressClick()) return;
    onToggleChrome();
  };

  const horizontal = direction === "horizontal";
  useAutoScrollMotion({
    running: !!autoScroll?.running,
    speed: autoScroll?.speed ?? 35,
    horizontal,
    rtl,
    root: rootRef,
    onStop: () => onStopAutoScroll?.(),
  });

  const quietUntil = useRef(0);
  const lastScrollSend = useRef(0);
  const lastInput = useRef(0);
  const userScroll = useRef(false);
  const autoRunning = useRef(false);
  autoRunning.current = !!autoScroll?.running;
  const stopRestore = useRef<(() => void) | null>(null);
  const currentRef = useRef(initialPage);
  const currentFraction = useRef(initialFraction);
  const targetRef = useRef({ page: followPage, fraction: followFraction });
  targetRef.current = { page: followPage, fraction: followFraction };
  const firstUrl = useRef(pages[0]);
  const firstDir = useRef(horizontal);
  const firstRtl = useRef(rtl);
  if (
    firstUrl.current !== pages[0] ||
    firstDir.current !== horizontal ||
    firstRtl.current !== rtl
  ) {
    firstUrl.current = pages[0];
    firstDir.current = horizontal;
    firstRtl.current = rtl;
    userScroll.current = false;
    quietUntil.current = performance.now() + 200;
  }

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const obs = new IntersectionObserver(
      () => {
        if (!userScroll.current && !autoRunning.current) return;
        if (performance.now() < quietUntil.current) return;
        if (performance.now() - lastScrollSend.current < OBSERVER_FALLBACK_MS) return;
        const pos = viewportReadingPosition(
          root,
          els.current.slice(0, pages.length),
          horizontal,
          rtl,
        );
        if (pos) {
          currentRef.current = pos.page;
          currentFraction.current = pos.fraction;
          change.current(pos.page, pos.fraction);
        }
      },
      { root, rootMargin: horizontal ? "0px -45% 0px -45%" : "-45% 0px -45% 0px" },
    );
    els.current.forEach((el) => el && obs.observe(el));
    return () => obs.disconnect();
  }, [pages, horizontal, rtl]);

  useEffect(() => {
    if (pages.length === 0) return;
    const root = rootRef.current;
    const target = els.current[initialPage];
    if (!root || !target) return;
    if (initialFraction === undefined) {
      if (initialPage > 0)
        target.scrollIntoView(
          horizontal ? { inline: "center", block: "nearest" } : { block: "start" },
        );
      else root.scrollTo({ top: 0, left: 0, behavior: "auto" });
      currentRef.current = initialPage;
      return;
    }
    // Re-center the source anchor while lazy image dimensions settle, but
    // relinquish control immediately if the reader starts interacting.
    let active = true;
    let raf = 0;
    let deadline = 0;
    const align = () => {
      raf = 0;
      if (!active) return;
      const a = root.getBoundingClientRect(),
        b = target.getBoundingClientRect();
      const max = horizontal
        ? root.scrollWidth - root.clientWidth
        : root.scrollHeight - root.clientHeight;
      let offset = centeredScrollOffset(
        horizontal ? root.scrollLeft : root.scrollTop,
        horizontal ? a.left : a.top,
        horizontal ? root.clientWidth : root.clientHeight,
        horizontal ? b.left : b.top,
        horizontal ? b.width : b.height,
        initialFraction,
        horizontal && rtl ? -max : 0,
        horizontal && rtl ? 0 : max,
      );
      if (initialPage === 0 && initialFraction === (horizontal && rtl ? 1 : 0)) offset = 0;
      else if (initialPage === pages.length - 1 && initialFraction === (horizontal && rtl ? 0 : 1))
        offset = horizontal && rtl ? -max : max;
      root.scrollTo(
        horizontal ? { left: offset, behavior: "auto" } : { top: offset, behavior: "auto" },
      );
      currentRef.current = initialPage;
      currentFraction.current = initialFraction;
    };
    const schedule = () => {
      if (!active) return;
      quietUntil.current = performance.now() + 500;
      if (!raf) raf = requestAnimationFrame(align);
    };
    const observer = new ResizeObserver(schedule);
    const finish = () => {
      if (!active) return;
      active = false;
      observer.disconnect();
      cancelAnimationFrame(raf);
      window.clearTimeout(deadline);
      root.removeEventListener("pointerdown", finish);
      root.removeEventListener("wheel", finish);
      quietUntil.current = performance.now() + 100;
    };
    for (let i = 0; i <= initialPage; i++) {
      const node = els.current[i];
      if (node) observer.observe(node);
    }
    observer.observe(root);
    if (root.firstElementChild) observer.observe(root.firstElementChild);
    root.addEventListener("pointerdown", finish, { once: true });
    root.addEventListener("wheel", finish, { once: true });
    quietUntil.current = performance.now() + 3500;
    deadline = window.setTimeout(finish, 3500);
    align();
    stopRestore.current = finish;
    return () => {
      finish();
      stopRestore.current = null;
    };
  }, [pages, horizontal, rtl]);

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    let raf = 0;
    let last = 0;
    let trailing = 0;
    let lastSample = { frac: -1, page: -1, t: 0 };
    const report = () => {
      raf = 0;
      const cb = scrollState.current;
      if (!cb) return;
      const now = performance.now();
      if ((!userScroll.current && !autoRunning.current) || now < quietUntil.current) return;
      const remaining = 50 - (now - last);
      if (remaining > 0) {
        window.clearTimeout(trailing);
        trailing = window.setTimeout(report, remaining + 1);
        return;
      }
      window.clearTimeout(trailing);
      trailing = 0;
      last = now;
      if (userScroll.current) lastInput.current = now;
      const pos = viewportReadingPosition(
        root,
        els.current.slice(0, pages.length),
        horizontal,
        rtl,
      );
      if (pos) {
        const { page, fraction } = pos;
        const vel =
          lastSample.page === page && now > lastSample.t
            ? (fraction - lastSample.frac) / (now - lastSample.t)
            : 0;
        lastSample = { frac: fraction, page, t: now };
        lastScrollSend.current = now;
        currentRef.current = page;
        currentFraction.current = fraction;
        cb(page, fraction, vel);
      }
    };
    const onScroll = () => {
      if (raf) return;
      raf = requestAnimationFrame(report);
    };
    const stamp = () => {
      lastInput.current = performance.now();
      userScroll.current = true;
      quietUntil.current = 0;
    };
    root.addEventListener("scroll", onScroll, { passive: true });
    root.addEventListener("pointerdown", stamp);
    root.addEventListener("wheel", stamp, { passive: true });
    root.addEventListener("keydown", stamp);
    return () => {
      root.removeEventListener("scroll", onScroll);
      root.removeEventListener("pointerdown", stamp);
      root.removeEventListener("wheel", stamp);
      root.removeEventListener("keydown", stamp);
      if (raf) cancelAnimationFrame(raf);
      window.clearTimeout(trailing);
    };
  }, [pages, horizontal, rtl]);

  useEffect(() => {
    let timer = 0;
    const follow = () => {
      const target = targetRef.current;
      const remaining = FOLLOW_IDLE_MS - (performance.now() - lastInput.current);
      if (userScroll.current && remaining > 0) {
        timer = window.setTimeout(follow, remaining + 30);
        return;
      }
      const root = rootRef.current;
      const node = els.current[target.page];
      if (!root || !node) return;
      if (
        target.page === currentRef.current &&
        (target.fraction === undefined ||
          target.fraction === currentFraction.current ||
          (target.fraction > 0 &&
            target.fraction < 1 &&
            currentFraction.current !== 0 &&
            currentFraction.current !== 1 &&
            Math.abs(target.fraction - (currentFraction.current ?? -1)) < 0.0001))
      )
        return;
      stopRestore.current?.();
      userScroll.current = false;
      quietUntil.current = performance.now() + 350;
      const a = root.getBoundingClientRect(),
        b = node.getBoundingClientRect();
      const extent = horizontal
        ? root.scrollWidth - root.clientWidth
        : root.scrollHeight - root.clientHeight;
      if (target.fraction === undefined) {
        node.scrollIntoView(
          horizontal ? { inline: "center", block: "nearest" } : { block: "start" },
        );
      } else {
        const first = target.page === 0 && target.fraction === (horizontal && rtl ? 1 : 0);
        const last =
          target.page === pages.length - 1 && target.fraction === (horizontal && rtl ? 0 : 1);
        const offset = first
          ? 0
          : last
            ? horizontal && rtl
              ? -extent
              : extent
            : centeredScrollOffset(
                horizontal ? root.scrollLeft : root.scrollTop,
                horizontal ? a.left : a.top,
                horizontal ? root.clientWidth : root.clientHeight,
                horizontal ? b.left : b.top,
                horizontal ? b.width : b.height,
                target.fraction,
                horizontal && rtl ? -extent : 0,
                horizontal && rtl ? 0 : extent,
              );
        root.scrollTo(
          horizontal ? { left: offset, behavior: "auto" } : { top: offset, behavior: "auto" },
        );
      }
      currentRef.current = target.page;
      currentFraction.current = target.fraction;
    };
    follow();
    return () => window.clearTimeout(timer);
  }, [followPage, followFraction, horizontal, rtl, pages]);

  const innerStyle: CSSProperties = horizontal
    ? {
        paddingLeft: "calc(env(safe-area-inset-left, 0px) + 108px)",
        paddingRight: "calc(env(safe-area-inset-right, 0px) + 96px)",
      }
    : {
        paddingTop: "calc(env(safe-area-inset-top, 0px) + 108px)",
        paddingBottom: "calc(env(safe-area-inset-bottom, 0px) + 96px)",
      };

  const [viewport, setViewport] = useState({ w: 0, h: 0 });
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const update = () => {
      const w = Math.max(1, Math.round(root.clientWidth));
      const h = Math.max(1, Math.round(root.clientHeight));
      setViewport((v) => (v.w === w && v.h === h ? v : { w, h }));
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(root);
    return () => ro.disconnect();
  }, [pages, horizontal, rtl]);

  const zoomed = applyZoom && zoom > 1;
  const imgStyle: CSSProperties | undefined =
    !zoomed || viewport.w <= 0 || viewport.h <= 0
      ? undefined
      : horizontal
        ? { height: `${Math.round(viewport.h * zoom)}px`, width: "auto" }
        : { width: `${Math.round(viewport.w * zoom)}px`, height: "auto" };

  return (
    <div
      ref={rootRef}
      data-reader-scroll
      dir={horizontal ? (rtl ? "rtl" : "ltr") : undefined}
      className={`h-full w-full overscroll-contain ${
        horizontal
          ? "overflow-x-auto"
          : zoomed
            ? "overflow-x-auto overflow-y-auto"
            : "overflow-y-auto"
      }`}
      style={{ overflowAnchor: "none", touchAction: onZoom ? "pan-x pan-y" : undefined }}
      onClick={onRootClick}
      onPointerDown={pinch.onPointerDown}
      onPointerMove={pinch.onPointerMove}
      onPointerUp={pinch.onPointerUp}
      onPointerCancel={pinch.onPointerCancel}
    >
      <div
        className={
          horizontal
            ? "flex h-full w-max min-w-full flex-row items-center"
            : "flex flex-col items-center"
        }
        style={innerStyle}
      >
        {pages.map((url, i) => (
          <div
            key={i}
            data-page={i}
            ref={(el) => {
              els.current[i] = el;
            }}
            className={
              horizontal
                ? "relative flex h-full shrink-0 items-center justify-center bg-[#0b0b0d]"
                : "relative flex min-h-[40vh] w-full items-center justify-center bg-[#0b0b0d]"
            }
            style={horizontal ? { minWidth: "36vw" } : undefined}
          >
            {renderPageAction && (
              <div className="pointer-events-none absolute end-3 top-3 z-10">
                {renderPageAction(i)}
              </div>
            )}
            {showImages ? (
              <ProxiedImg
                url={url}
                enhancedUrl={enhancedUrls?.[i]}
                stripSegments={
                  !horizontal ? stripSegments?.filter((segment) => segment.page === i) : undefined
                }
                cropBorders={cropBorders}
                preserveVerticalGaps={!horizontal}
                className={horizontal ? "block h-full w-auto object-contain" : "block w-full"}
                style={imgStyle}
              />
            ) : (
              <span className="text-[15px] font-semibold tabular-nums text-ink-subtle">
                {i + 1}
              </span>
            )}
          </div>
        ))}
        {onNextChapter && (
          <div
            data-strip-end
            className={
              horizontal
                ? "flex h-full w-[min(78vw,340px)] shrink-0 items-center justify-center px-5"
                : "flex w-full flex-col items-center justify-center px-5 py-12"
            }
          >
            <div className="flex w-full max-w-xs flex-col items-center gap-3 rounded-2xl border border-edge-soft bg-elevated/80 px-5 py-6 text-center">
              <span className="text-xs font-semibold uppercase tracking-widest text-ink-subtle">
                {t("Chapter finished")}
              </span>
              {nextChapterLabel && (
                <span className="text-sm font-medium text-ink-muted">{nextChapterLabel}</span>
              )}
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onNextChapter();
                }}
                className="flex items-center justify-center gap-2 rounded-full bg-accent px-6 py-3 text-sm font-bold text-canvas active:scale-95"
              >
                {t("Next chapter")}
                {horizontal ? (
                  rtl ? (
                    <ChevronLeft size={18} />
                  ) : (
                    <ChevronRight size={18} />
                  )
                ) : (
                  <ChevronDown size={18} />
                )}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
