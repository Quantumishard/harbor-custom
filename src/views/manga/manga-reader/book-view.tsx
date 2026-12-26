import type { ContextAction } from "@/lib/context-actions";
import { Image } from "lucide-react";
import { ContextImageViewer } from "@/components/context-image-viewer";
import type { ContextImage } from "@/lib/context-image";
import { visibleReaderPages } from "./reader-context";
import { useEffect, useRef, useState } from "react";
import { useContextMenu, useContextTarget, type ContextMenuTarget } from "@/lib/context-menu";
import { useT } from "@/lib/i18n";
import {
  disposeFlipbook,
  fitLevel,
  guardPageLoaded,
  hasNativeZoom,
  nativePan,
  type FlipBookView,
  type FlipCtor,
  type FlipInstance,
} from "./flipbook";
import { IMAGE_FALLBACK_HEADERS, measureAspect } from "./reader-utils";
import { chapterImageBlob } from "./chapter-image-cache";
import { mangaPaperOptions, paperReturnProgress, physicalBookTurn } from "@/lib/manga/book-physics";
import { createBookLiveImages } from "./book-live-images";

const BASE = "/flipbook";
const NAME = "harborBook";
let bookGeneration = 0;
const isTauri = typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
const hostOf = (u: string): string => {
  try {
    return new URL(u).host;
  } catch {
    return "";
  }
};

const SNAP_BACK_MS = 220;
const ASPECT_TIMEOUT_MS = 3000;

function prefersReducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true
  );
}

const CHROME_HIDDEN = [
  ".flipbook-nav",
  ".flipbook-menuTop",
  ".flipbook-menuBottom",
  ".flipbook-menu-btn-wrapper",
  ".flipbook-menu-floating",
  ".flipbook-menu-fixed",
  ".flipbook-center-btn-expand",
  ".flipbook-currentPageNumber",
  ".flipbook-currentPageInput",
  ".flipbook-progress-bar",
  ".flipbook-left-arrow",
  ".flipbook-right-arrow",
]
  .map((c) => `.harbor-flipbook ${c}`)
  .join(",");

let loaded: Promise<void> | null = null;

function ensureStyle() {
  if (document.getElementById("harbor-flipbook-chrome")) return;
  const st = document.createElement("style");
  st.id = "harbor-flipbook-chrome";
  st.textContent = `${CHROME_HIDDEN}{display:none!important}`;
  document.head.appendChild(st);
}

function loadFlipbook(): Promise<void> {
  if (loaded) return loaded;
  loaded = new Promise((resolve, reject) => {
    if ((window as unknown as { FlipBook?: unknown }).FlipBook) {
      resolve();
      return;
    }
    if (!document.getElementById("harbor-flipbook-css")) {
      const css = document.createElement("link");
      css.id = "harbor-flipbook-css";
      css.rel = "stylesheet";
      css.href = `${BASE}/css/flipbook.min.css`;
      document.head.appendChild(css);
    }
    const s = document.createElement("script");
    s.src = `${BASE}/js/flipbook.min.js`;
    s.onload = () => resolve();
    s.onerror = () => reject(new Error("flipbook script failed"));
    document.head.appendChild(s);
  });
  return loaded;
}

function sampleAspect(src: string): Promise<number> {
  return new Promise((resolve) => {
    let settled = false;
    const timer = window.setTimeout(() => {
      if (settled) return;
      settled = true;
      resolve(1.4);
    }, ASPECT_TIMEOUT_MS);
    void measureAspect(src).then(
      (aspect) => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timer);
        resolve(aspect);
      },
      () => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timer);
        resolve(1.4);
      },
    );
  });
}

function sampledAspect(srcs: string[]): Promise<number> {
  if (srcs.length === 0) return Promise.resolve(1.4);
  const idxs = [
    ...new Set(
      [
        0,
        Math.floor(srcs.length * 0.25),
        Math.floor(srcs.length * 0.5),
        Math.floor(srcs.length * 0.75),
      ].filter((i) => i < srcs.length),
    ),
  ];
  return Promise.all(idxs.map((i) => sampleAspect(srcs[i]))).then((aspects) => {
    const valid = aspects.filter((a) => a > 0.2 && a < 6).sort((a, b) => a - b);
    if (!valid.length) return 1.4;
    return valid[Math.floor((valid.length - 1) / 2)];
  });
}

export type BookApi = {
  goToPage: (page: number) => void;
  view: () => number;
  next: () => void;
  prev: () => void;
  pan: (dx: number, dy: number) => void;
  drag: (progress: number) => void;
  dragEnd: (commit: boolean, dir: "next" | "prev") => void;
};

export function BookFlip({
  pages,
  rtl,
  bg,
  resumePage,
  soundEnabled,
  instanceName = NAME,
  contextActions,
  zoom = 1,
  pageHeaders,
  instantTurns = false,
  paperPhysics = false,
  pageAspectRatio,
  pageOverrides,
  mappedLeaves = false,
  decodeOverride,
  onProgress,
  onReady,
  onError,
}: {
  pages: string[];
  rtl: boolean;
  bg: string;
  resumePage: number;
  soundEnabled: boolean;
  instanceName?: string;
  contextActions?: () => ContextAction[];
  zoom?: number;
  pageHeaders?: Record<string, Record<string, string>>;
  instantTurns?: boolean;
  paperPhysics?: boolean;
  /** Smart books crop only their rendered leaf textures. */
  cropBorders?: boolean;
  /** Known height / width avoids probing synthetic on-demand PDF texture URLs. */
  pageAspectRatio?: number;
  /** Remote-only, same-origin replacement images; does not rebuild the book. */
  pageOverrides?: (string | null)[];
  mappedLeaves?: boolean;
  decodeOverride?: (key: string) => Promise<ImageBitmap>;
  onProgress: (page: number, spread: string) => void;
  onReady?: (api: BookApi) => void;
  onError?: (error: unknown) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const report = useRef(onProgress);
  report.current = onProgress;
  const ready = useRef(onReady);
  ready.current = onReady;
  const failed = useRef(onError);
  failed.current = onError;
  const soundOn = useRef(soundEnabled);
  soundOn.current = soundEnabled;
  const headersRef = useRef(pageHeaders);
  headersRef.current = pageHeaders;
  const hostHeadersRef = useRef<Map<string, Record<string, string>>>(new Map());
  const hostHeaders = new Map<string, Record<string, string>>();
  for (const [url, headers] of Object.entries(pageHeaders ?? {})) {
    const host = hostOf(url);
    const referer = Object.entries(headers).find(([name]) => name.toLowerCase() === "referer")?.[1];
    if (host && referer) {
      hostHeaders.set(host, { ...IMAGE_FALLBACK_HEADERS, Referer: referer });
    }
  }
  hostHeadersRef.current = hostHeaders;
  const instRef = useRef<FlipInstance | null>(null);
  const lastPosition = useRef<{ pages: string[]; resume: number; page: number } | null>(null);
  const overridesRef = useRef(pageOverrides);
  overridesRef.current = pageOverrides;
  const liveImagesEnabled = pageOverrides !== undefined;
  const updateLiveImages = useRef<() => void>(() => {});
  useEffect(() => {
    if (!liveImagesEnabled) return;
    const update = () => live.tick(instRef.current, pages, overridesRef.current ?? []);
    const live = createBookLiveImages(decodeOverride, update);
    updateLiveImages.current = update;
    update();
    const timer = window.setInterval(update, 50);
    return () => {
      window.clearInterval(timer);
      updateLiveImages.current = () => {};
      live.dispose();
    };
  }, [pages, liveImagesEnabled]);
  useEffect(() => {
    updateLiveImages.current();
  }, [pageOverrides]);
  const wrapRef = useRef<HTMLDivElement>(null);
  const panRef = useRef({ x: 0, y: 0 });
  const zoomRef = useRef(1);
  const visiblePages = useRef<ReturnType<typeof visibleReaderPages>>([]);
  const [image, setImage] = useState<ContextImage | null>(null);
  const contextOrigin = useRef<HTMLDivElement | null>(null);
  const t = useT();
  const { open } = useContextMenu();
  const contextTarget = (): ContextMenuTarget => ({
    kind: "actions",
    id: `reader-pages:${instanceName}`,
    label: t("Visible pages"),
    actions: () => [
      ...(contextActions?.() ?? []),
      ...visiblePages.current.map((page) => ({
        id: `reader-page:${instanceName}:${page.number}`,
        icon: <Image size={16} />,
        label: t("View page {number}", { number: page.number }),
        restoreFocus: false,
        run: () =>
          setImage({
            src: page.src,
            label: t("Page {number}", { number: page.number }),
            filename: `page-${page.number}`,
          }),
      })),
    ],
  });
  const contextRef = useContextTarget(contextTarget);

  const applyTransform = (smooth: boolean) => {
    const el = wrapRef.current;
    if (!el) return;
    el.style.transition =
      smooth && !prefersReducedMotion() ? "transform 240ms cubic-bezier(0.22,0.61,0.36,1)" : "none";
    el.style.transform = `translate3d(${panRef.current.x}px, ${panRef.current.y}px, 0) scale(${zoomRef.current})`;
  };

  const clampPan = () => {
    const host = wrapRef.current?.parentElement;
    if (!host) return;
    const z = zoomRef.current;
    const maxX = Math.max(0, (host.clientWidth * (z - 1)) / 2);
    const maxY = Math.max(0, (host.clientHeight * (z - 1)) / 2);
    const p = panRef.current;
    p.x = Math.max(-maxX, Math.min(maxX, p.x));
    p.y = Math.max(-maxY, Math.min(maxY, p.y));
  };

  const resetWrapper = () => {
    const el = wrapRef.current;
    if (!el) return;
    el.style.transition = "none";
    el.style.transform = "translate3d(0px, 0px, 0) scale(1)";
  };

  const applyZoom = (smooth: boolean) => {
    const inst = instRef.current;
    const z = zoomRef.current;
    if (hasNativeZoom(inst) && inst) {
      resetWrapper();
      const level = z <= 1.001 ? fitLevel(inst) : z;
      try {
        inst.zoomTo?.(level, 0);
      } catch {
        /* noop */
      }
      return;
    }
    clampPan();
    applyTransform(smooth);
  };

  useEffect(() => {
    instRef.current?.toggleSound?.(soundEnabled);
  }, [soundEnabled]);

  useEffect(() => {
    const z = Math.max(1, Math.min(3, zoom));
    zoomRef.current = z;
    if (z <= 1.001) panRef.current = { x: 0, y: 0 };
    applyZoom(true);
  }, [zoom]);

  useEffect(() => {
    ensureStyle();
    let cancelled = false;
    let inst: FlipInstance | null = null;
    visiblePages.current = [];
    const eventName = paperPhysics ? `${instanceName}-${++bookGeneration}` : instanceName;
    // A direction change recreates the vendor book. Plain books must resume
    // the last settled source page, not their original chapter resume point.
    const oldPosition = lastPosition.current;
    const start =
      paperPhysics &&
      !mappedLeaves &&
      oldPosition?.pages === pages &&
      oldPosition.resume === resumePage
        ? oldPosition.page
        : resumePage;
    lastPosition.current = { pages, resume: resumePage, page: start };
    let initialEvent = true;

    const origFetch = window.fetch;
    const origOnPopState = window.onpopstate;
    const hosts = new Set<string>();
    if (isTauri) {
      for (const p of pages) {
        if (p.includes(".localhost")) continue;
        const h = hostOf(p);
        if (h) hosts.add(h);
      }
    }
    const useNativeImages = hosts.size > 0;
    const chapterUrls = new Set(pages);
    if (useNativeImages) {
      window.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
        const u = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
        const host = hostOf(u);
        const supplied =
          headersRef.current?.[u] ??
          (host ? hostHeadersRef.current.get(host) : undefined) ??
          (host && hosts.has(host) ? IMAGE_FALLBACK_HEADERS : undefined);
        // Only route chapter images through this temporary fetch hook.
        // Other requests must retain the original Fetch semantics.
        if (
          supplied &&
          chapterUrls.has(u) &&
          (!init?.method || init.method.toUpperCase() === "GET")
        ) {
          return chapterImageBlob(u, supplied).then(
            (blob) => new Response(blob, { status: 200, headers: { "content-type": blob.type } }),
          );
        }
        return origFetch(input, init);
      }) as typeof fetch;
    }

    const onPage = (e: Event) => {
      const d = (e as CustomEvent).detail as { page?: string | number; name?: string } | undefined;
      if (cancelled || !d || d.name !== eventName) return;
      const view = inst?.Book;
      if (paperPhysics && view?.isFlipping?.()) return;
      // The WebGL front/back leaf indices identify the actual visible spread.
      // Vendor page labels are derived from its direction-dependent sheet
      // count and may be stale or offset during a direction change.
      const left = view?.getLeftPage?.()?.indexB;
      const right = view?.getRightPage?.()?.indexF;
      const physical = [left, right]
        .filter(
          (i): i is number =>
            typeof i === "number" && Number.isInteger(i) && i >= 0 && i < pages.length,
        )
        .map((i) => i + 1);
      const nums =
        paperPhysics && view?.view === 2 && physical.length
          ? physical
          : String(d.page)
              .split("-")
              .map(Number)
              .filter((n) => Number.isInteger(n) && n > 0 && n <= pages.length);
      if (!nums.length) return;
      const first = Math.min(...nums);
      // Vendor initialization reports an edge before seeking to startPage.
      // Do not publish that transient page into the new reading direction.
      if (paperPhysics && initialEvent) {
        initialEvent = false;
        if (!nums.includes(Math.min(pages.length, start + 1))) return;
      }
      visiblePages.current = visibleReaderPages(pages, nums.join("-"));
      lastPosition.current = {
        pages,
        resume: resumePage,
        page: (paperPhysics && !mappedLeaves && nums.length > 1 ? Math.max(...nums) : first) - 1,
      };
      report.current(first - 1, nums.sort((a, b) => a - b).join("-"));
    };
    window.addEventListener("r3d-pagechange", onPage);
    void (async () => {
      // The flipbook treats an initial 403 as a permanent failed texture even
      // when the reader verifies the image host a moment later. Complete that
      // verification before the flipbook starts its own concurrent page fetches.
      const firstPage = pages[Math.min(Math.max(start, 0), pages.length - 1)];
      if (isTauri && firstPage) {
        const pageHost = hostOf(firstPage).toLowerCase();
        if (pageHost === "batcave.biz" || pageHost.endsWith(".batcave.biz")) {
          const supplied =
            headersRef.current?.[firstPage] ??
            hostHeadersRef.current.get(pageHost) ??
            IMAGE_FALLBACK_HEADERS;
          await chapterImageBlob(firstPage, supplied);
          if (cancelled) return;
        }
      }
      const aspect =
        pageAspectRatio && Number.isFinite(pageAspectRatio)
          ? pageAspectRatio
          : await sampledAspect(pages);
      await loadFlipbook();
      if (cancelled || !ref.current) return;
      guardPageLoaded();
      const Ctor = (window as unknown as { FlipBook?: FlipCtor }).FlipBook;
      if (!Ctor) throw new Error("Flipbook constructor is unavailable");
      const FB = (window as unknown as { FLIPBOOK?: Record<string, unknown> }).FLIPBOOK;
      if (FB) {
        FB.threejsSrc = `${BASE}/js/libs/three.min.js`;
        FB.flipbookWebGlSrc = `${BASE}/js/flipbook.webgl.min.js`;
      }
      const singlePageMode = !mappedLeaves && (aspect < 1.2 || aspect > 1.9);
      inst = new Ctor(ref.current, {
        name: eventName,
        pages: pages.map((src) => ({ src })),
        // Harbor's Tauri/WebView origin can be http:. The vendor defaults to
        // matchProtocol=true and silently rewrites https: chapter URLs to http:,
        // defeating verified image recovery and breaking signed image CDNs.
        matchProtocol: false,
        viewMode: "webgl",
        singlePageMode,
        singlePageModeIfMobile: !mappedLeaves,
        ...(mappedLeaves ? { responsiveView: false } : {}),
        cover: false,
        rightToLeft: rtl,
        startPage: Math.min(pages.length, Math.max(1, start + 1)),
        sound: true,
        backgroundColor: bg,
        backgroundTransparent: true,
        assets: { flipMp3: `${BASE}/assets/mp3/turnPage.mp3` },
        mobile: { currentPage: { enabled: true } },
        instantFlip: instantTurns || (paperPhysics && prefersReducedMotion()),
        ...(paperPhysics
          ? mangaPaperOptions(
              pages.length,
              !isTauri && window.matchMedia("(pointer: coarse)").matches,
              prefersReducedMotion(),
            )
          : {}),
        autoEnableOutline: false,
        autoEnableThumbnail: false,
        lightboxCloseOnBack: false,
        deeplinkingEnabled: false,
        pageTextureSize: 2048,
        pageTextureSizeSmall: 2048,
        minPixelRatio: 2,
        loadPagesF: 4,
        loadPagesB: 2,
      });
      const local = inst;
      instRef.current = local;
      updateLiveImages.current();
      local.toggleSound?.(soundOn.current);
      if (zoomRef.current > 1.001) applyZoom(false);
      const snapBack = (view: FlipBookView, dir: "next" | "prev") => {
        const page = dir === "next" ? view.getRightPage?.() : view.getLeftPage?.();
        const rest = dir === "next" ? 0 : 180;
        if (!page || typeof page._setAngle !== "function") return;
        const from = typeof page.angle === "number" ? (page.angle * 180) / Math.PI : rest;
        const settle = () => {
          try {
            page._setAngle?.(rest);
          } catch {
            /* noop */
          }
          page.dragging = false;
        };
        if (prefersReducedMotion() || Math.abs(from - rest) < 0.5) {
          settle();
          return;
        }
        const t0 = performance.now();
        const stepBack = () => {
          if (instRef.current !== local) return;
          const k = Math.min(1, (performance.now() - t0) / (paperPhysics ? 280 : SNAP_BACK_MS));
          const eased = paperPhysics ? paperReturnProgress(k) : 1 - Math.pow(1 - k, 3);
          try {
            page._setAngle?.(from + (rest - from) * eased);
          } catch {
            return;
          }
          if (k < 1) requestAnimationFrame(stepBack);
          else settle();
        };
        requestAnimationFrame(stepBack);
      };
      ready.current?.({
        goToPage: (n) => {
          if (cancelled || instRef.current !== local) return;
          try {
            local?.goToPage?.(n, mappedLeaves ? true : undefined);
          } catch {
            /* noop */
          }
        },
        view: () => {
          try {
            if (local == null) return 1;
            const v = (local as unknown as { view?: unknown }).view;
            return typeof v === "number" ? v : 1;
          } catch {
            return 1;
          }
        },
        next: () => {
          if (cancelled || instRef.current !== local || local?.Book?.isFlipping?.()) return;
          try {
            updateLiveImages.current();
            // Vendor flip directions are physical, but our API uses reading order.
            if (physicalBookTurn("next", rtl) === "next") local?.nextPage?.();
            else local?.prevPage?.();
          } catch {
            /* noop */
          }
        },
        prev: () => {
          if (cancelled || instRef.current !== local || local?.Book?.isFlipping?.()) return;
          try {
            updateLiveImages.current();
            if (physicalBookTurn("prev", rtl) === "next") local?.nextPage?.();
            else local?.prevPage?.();
          } catch {
            /* noop */
          }
        },
        pan: (dx, dy) => {
          if (hasNativeZoom(local)) {
            nativePan(local, dx, dy);
            return;
          }
          if (zoomRef.current <= 1.001) return;
          panRef.current.x += dx;
          panRef.current.y += dy;
          clampPan();
          applyTransform(false);
        },
        drag: (progress) => {
          if (cancelled || instRef.current !== local || local?.Book?.isFlipping?.()) return;
          const view = local?.Book;
          const w = view?.wrapperW ?? 0;
          if (!view || typeof view.onSwipe !== "function" || !(w > 0)) return;
          if (view.isZoomed?.()) return;
          const p = Math.max(-1, Math.min(1, progress));
          try {
            view.onSwipe(null, "move", p * w, 0, 0, 1);
          } catch {
            /* noop */
          }
        },
        dragEnd: (commit, dir) => {
          if (cancelled || instRef.current !== local || local?.Book?.isFlipping?.()) return;
          updateLiveImages.current();
          const physical = physicalBookTurn(dir, rtl);
          const turn = () => {
            try {
              if (physical === "next") local?.nextPage?.();
              else local?.prevPage?.();
            } catch {
              /* noop */
            }
          };
          const view = local?.Book;
          if (!view || typeof view.onSwipe !== "function") {
            if (commit) turn();
            return;
          }
          if (commit) {
            try {
              view.onSwipe(null, "end", physical === "next" ? -1 : 1, 0, 0, 1);
            } catch {
              turn();
            }
            return;
          }
          snapBack(view, physical);
        },
      });
      window.setTimeout(() => {
        if (instRef.current === local) window.dispatchEvent(new Event("resize"));
      }, 250);
    })().catch((error) => {
      if (cancelled) return;
      console.warn("[flipbook]", error);
      failed.current?.(error);
    });
    return () => {
      cancelled = true;
      instRef.current = null;
      if (useNativeImages) window.fetch = origFetch;
      window.onpopstate = origOnPopState;
      window.removeEventListener("r3d-pagechange", onPage);
      disposeFlipbook(inst);
      try {
        inst?.dispose?.();
        inst?.destroy?.();
      } catch {
        /* noop */
      }
      ref.current?.replaceChildren();
    };
  }, [
    pages,
    rtl,
    bg,
    resumePage,
    instanceName,
    pageAspectRatio,
    mappedLeaves,
    paperPhysics,
    instantTurns,
  ]);

  return (
    <div
      ref={(node) => {
        contextOrigin.current = node;
        contextRef(node);
      }}
      tabIndex={0}
      aria-label={t("Visible pages")}
      className="relative h-full w-full overflow-hidden"
      onContextMenuCapture={(event) => {
        if (event.target instanceof Node && event.currentTarget.contains(event.target))
          open(event, contextTarget());
      }}
    >
      <div
        ref={wrapRef}
        className="h-full w-full"
        style={{ transformOrigin: "center center", willChange: "transform" }}
      >
        <div ref={ref} data-manga-night-book className="harbor-flipbook h-full w-full" />
      </div>
      {image && (
        <ContextImageViewer
          image={image}
          returnFocus={contextOrigin.current}
          onClose={() => setImage(null)}
        />
      )}
    </div>
  );
}
