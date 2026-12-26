import { adaptivePageAction, analyzeAdaptiveBitmap } from "@/lib/manga/upscale/adaptive-display";
import { sharpenDisplayPixels, displaySharpenStrength } from "@/lib/manga/upscale/display-render";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { RefreshCw } from "lucide-react";
import { useT } from "@/lib/i18n";
import { useContextTarget } from "@/lib/context-menu";
import { useSettings } from "@/lib/settings";
import {
  MAX_GPU_PAGE_PIXELS,
  canRestoreColorPage,
  shouldUpscale,
} from "@/lib/manga/upscale/eligibility";
import { cachedMangaPage, mangaUpscaleProvider, upscaleMangaPage } from "@/lib/manga/upscale";
import {
  bestModelInstalled,
  cachedBestPage,
  chapterBestHeight,
  downloadBestModel,
  noteMangaPageHeight,
  upscaleBestPage,
} from "@/lib/manga/upscale/best";
import { MANGA_PAGE_CACHED_EVENT } from "@/lib/manga/upscale/events";
import { fetchImageObjectUrl, IMAGE_FALLBACK_HEADERS, rememberPageAspect } from "./reader-utils";
import { useEnhancedImageUrl } from "./use-enhanced-image-url";
import { TallStripEnhancement } from "./tall-strip-enhancement";
import { needsSegmentedUpscale } from "@/lib/manga/upscale/strip-segments";
import { cachedChapterImage, chapterImageBlob } from "./chapter-image-cache";
import { ReaderImageError } from "./chapter-image-cache-core";
import { isSuwayomiServerUrl } from "@/lib/manga/sources/suwayomi/auth-registry";
import { isBatcaveImageUrl } from "./image-request-headers";
import { gpuJobs, registerVisibleUpscaleDemand } from "@/lib/manga/upscale/gpu-scheduler";
import {
  cropPixels,
  croppedPageBlob,
  pageBorderCrop,
  type PageBorderCrop,
} from "@/lib/manga/border-crop";
import { classifyMangaPage } from "@/lib/manga/upscale/page-color";
import { noteRenderedPageWidth, readBlob, readableBlob } from "./manga-upscale";

type Status = "loading" | "loaded" | "error";

const isTauri = typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
const needsRecoveredImage = (url: string, headers?: Record<string, string>) =>
  isTauri &&
  (isSuwayomiServerUrl(url) || isBatcaveImageUrl(url) || !!cachedChapterImage(url, headers));

export function PageImage({
  hdrDisplay,
  url,
  headers,
  cacheKey,
  className,
  style,
  inline,
  spreadSide,
  fillHeight,
  deferNativeFetch = false,
  cropBorders = false,
  preserveVerticalGaps = false,
  onAspect,
}: {
  hdrDisplay: boolean;
  url: string;
  headers?: Record<string, string>;
  /** Stable page identity; sources can hand out fresh URLs for the same page. */
  cacheKey?: string;
  className?: string;
  style?: React.CSSProperties;
  inline?: boolean;
  /** The physical side of a two-page spread, independent of reading direction. */
  spreadSide?: "left" | "right";
  fillHeight?: boolean;
  /** Scrolling readers only recover images near the viewport. */
  deferNativeFetch?: boolean;
  cropBorders?: boolean;
  preserveVerticalGaps?: boolean;
  onAspect?: (aspect: number) => void;
}) {
  const t = useT();
  const { settings } = useSettings();
  const cacheId = cacheKey ?? url;
  const [status, setStatus] = useState<Status>("loading");
  const [imageError, setImageError] = useState<ReaderImageError | null>(null);
  const suwayomi = isSuwayomiServerUrl(url);
  const [bust, setBust] = useState(0);
  const [blobUrl, setBlobUrl] = useState<string | null>(null);
  const [headerFailed, setHeaderFailed] = useState(false);
  const [nativeFallback, setNativeFallback] = useState(() => needsRecoveredImage(url, headers));
  const [enhanced, setEnhanced] = useState<ImageBitmap | null>(null);
  const [enhancedBlob, setEnhancedBlob] = useState<Blob | null>(null);
  const [cropState, setCropState] = useState<{
    url: string;
    bust: number;
    preserve: boolean;
    objectUrl: string;
    info: PageBorderCrop;
  } | null>(null);
  const activeCrop =
    cropBorders &&
    cropState?.url === url &&
    cropState.bust === bust &&
    cropState.preserve === preserveVerticalGaps
      ? cropState
      : null;
  const enhancedRect =
    enhanced && activeCrop
      ? cropPixels(enhanced.width, enhanced.height, activeCrop.info.crop)
      : null;
  const holderRef = useRef<HTMLDivElement | null>(null);
  const [nearViewport, setNearViewport] = useState(!deferNativeFetch);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const enhancedRef = useRef<ImageBitmap | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const [loadedTick, setLoadedTick] = useState(0);
  const dimensions = useRef<{ url: string; width: number; height: number } | null>(null);
  const enhanceToken = useRef(0);
  const autoRetried = useRef(false);
  const prevUrl = useRef(url);
  const headersRef = useRef(headers);
  headersRef.current = headers;

  const wantHeaderFetch = isTauri && !!headers && Object.keys(headers).length > 0 && !headerFailed;
  const wantUpscaleBytes = isTauri && settings.mangaUpscaleEnabled;
  const nativeFetch = wantHeaderFetch || (isTauri && nativeFallback);

  const failHeaders = () => {
    setBlobUrl(null);
    setHeaderFailed(true);
  };

  if (prevUrl.current !== url) {
    prevUrl.current = url;
    setStatus("loading");
    setImageError(null);
    setBust(0);
    setBlobUrl(null);
    setHeaderFailed(false);
    setNativeFallback(needsRecoveredImage(url, headers));
    enhancedRef.current?.close();
    enhancedRef.current = null;
    setEnhanced(null);
    setEnhancedBlob(null);
    enhanceToken.current += 1;
    autoRetried.current = false;
  }

  useEffect(() => {
    return () => {
      enhanceToken.current += 1;
      enhancedRef.current?.close();
      enhancedRef.current = null;
    };
  }, []);

  const hdrUrl = useEnhancedImageUrl({
    blob: hdrDisplay ? enhancedBlob : null,
    crop: activeCrop?.info.crop,
  });

  useEffect(() => {
    if (!deferNativeFetch) {
      setNearViewport(true);
      return;
    }
    const holder = holderRef.current;
    if (!holder || typeof IntersectionObserver === "undefined") {
      setNearViewport(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) setNearViewport(true);
      },
      { rootMargin: fillHeight ? "0px 100%" : "100% 0px", threshold: 0 },
    );
    observer.observe(holder);
    return () => observer.disconnect();
  }, [deferNativeFetch, fillHeight, url]);

  useEffect(() => {
    enhanceToken.current += 1;
    enhancedRef.current?.close();
    enhancedRef.current = null;
    setEnhanced(null);
    setEnhancedBlob(null);
    const img = imgRef.current;
    if (img) {
      delete img.dataset.mangaFast;
      delete img.dataset.mangaBest;
      delete img.dataset.mangaPageType;
      delete img.dataset.mangaModel;
      delete img.dataset.mangaAdaptiveAction;
    }
  }, [
    wantUpscaleBytes,
    settings.mangaUpscaleQuality,

    settings.mangaAdaptiveEnhancement,
  ]);

  useLayoutEffect(() => {
    const canvas = canvasRef.current;
    const img = imgRef.current;
    if (
      !canvas ||
      !img ||
      !enhanced ||
      enhancedRef.current !== enhanced ||
      !enhanced.width ||
      !enhanced.height
    )
      return;
    let frame = 0;
    let lastGeometry = "";
    const render = () => {
      if (enhancedRef.current !== enhanced || !enhanced.width) return;
      const bounds = img.getBoundingClientRect();
      if (bounds.width <= 0 || bounds.height <= 0) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 3);
      const source = enhancedRect ?? { x: 0, y: 0, width: enhanced.width, height: enhanced.height };
      // Bound backing resolution by the enhanced source and a memory budget.
      const factor = Math.min(1, Math.sqrt(8_000_000 / (bounds.width * bounds.height * dpr * dpr)));
      const w = Math.max(1, Math.min(source.width, Math.round(bounds.width * dpr * factor)));
      const h = Math.max(1, Math.min(source.height, Math.round(bounds.height * dpr * factor)));
      const geometry = `${w}:${h}:${bounds.width}:${bounds.height}`;
      if (geometry === lastGeometry) return;
      lastGeometry = geometry;
      if (canvas.width !== w) canvas.width = w;
      if (canvas.height !== h) canvas.height = h;
      const ctx = canvas.getContext("2d", { willReadFrequently: true, colorSpace: "srgb" });
      if (!ctx) return;
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = "high";
      ctx.clearRect(0, 0, w, h);
      ctx.drawImage(enhanced, source.x, source.y, source.width, source.height, 0, 0, w, h);
      const strength =
        img.dataset.mangaModel === "restore"
          ? 0.85
          : displaySharpenStrength(
              img.dataset.mangaModel,
              Math.min(w / source.width, h / source.height),
            );
      if (strength > 0.01) {
        const pixels = ctx.getImageData(0, 0, w, h);
        sharpenDisplayPixels(pixels.data, w, h, strength);
        ctx.putImageData(pixels, 0, 0);
      }
      canvas.dataset.mangaDisplay = "adaptive";
      canvas.dataset.mangaDisplayStrength = strength.toFixed(2);
      // Explicit geometry prevents the backing dimensions from affecting layout.
      canvas.style.width = bounds.width + "px";
      canvas.style.height = bounds.height + "px";
    };
    const schedule = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(render);
    };
    render();
    const observer = new ResizeObserver(schedule);
    observer.observe(img);
    window.addEventListener("resize", schedule);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener("resize", schedule);
    };
  }, [enhanced, activeCrop, hdrUrl]);

  useEffect(() => {
    // Suwayomi requests already have a bounded, shared retry policy. Do not
    // start a second retry loop or bypass a server cooldown in the renderer.
    if (status !== "error" || autoRetried.current || suwayomi) return;
    autoRetried.current = true;
    const id = window.setTimeout(() => {
      setStatus("loading");
      setBust((b) => b + 1);
    }, 1500);
    return () => window.clearTimeout(id);
  }, [status, suwayomi]);

  useLayoutEffect(() => {
    if (!nativeFetch || (deferNativeFetch && !nearViewport)) return;
    let alive = true;
    let created: string | null = null;
    setStatus("loading");
    setImageError(null);
    const requestHeaders = wantHeaderFetch && headers ? headers : IMAGE_FALLBACK_HEADERS;
    const warmed = bust === 0 ? cachedChapterImage(url, requestHeaders) : undefined;
    if (warmed) {
      const obj = URL.createObjectURL(warmed);
      setBlobUrl(obj);
      return () => URL.revokeObjectURL(obj);
    }
    const holder = holderRef.current;
    const rect = holder?.getBoundingClientRect();
    const viewport = holder?.closest("[data-reader-scroll]")?.getBoundingClientRect();
    const visible =
      !deferNativeFetch ||
      !rect ||
      (rect.bottom > (viewport?.top ?? 0) &&
        rect.top < (viewport?.bottom ?? window.innerHeight) &&
        rect.right > (viewport?.left ?? 0) &&
        rect.left < (viewport?.right ?? window.innerWidth));
    const priority = visible ? "visible" : "near";
    let failedNear = false;
    let promoted = false;
    fetchImageObjectUrl(url, requestHeaders, 30_000, {
      refresh: bust > 0,
      priority,
      valid: () => alive,
    })
      .then((obj) => {
        if (!alive) {
          URL.revokeObjectURL(obj);
          return;
        }
        created = obj;
        setBlobUrl(obj);
      })
      .catch((error: unknown) => {
        if (!alive) return;
        if (suwayomi) {
          failedNear = priority === "near" && !promoted;
          setImageError(error instanceof ReaderImageError ? error : null);
          setStatus("error");
        } else if (wantHeaderFetch) failHeaders();
        else setStatus("error");
      });
    const promotion =
      priority === "near" && holder
        ? new IntersectionObserver(
            ([entry]) => {
              if (entry.isIntersecting && alive) {
                promoted = true;
                // Retry a failed speculative fetch once when actually reached; otherwise promote it.
                if (failedNear) setBust((b) => b + 1);
                else
                  void chapterImageBlob(url, requestHeaders, { priority: "visible" }).catch(
                    () => {},
                  );
                promotion?.disconnect();
              }
            },
            { root: holder?.closest("[data-reader-scroll]") },
          )
        : null;
    if (promotion && holder) promotion.observe(holder);
    return () => {
      alive = false;
      promotion?.disconnect();
      if (created) URL.revokeObjectURL(created);
    };
  }, [url, headers, nativeFetch, wantHeaderFetch, bust, deferNativeFetch, nearViewport, suwayomi]);

  useEffect(() => {
    setCropState(null);
    if (!cropBorders || status !== "loaded") return;
    let cancelled = false;
    let objectUrl: string | undefined;
    void (async () => {
      // The original source is retained for upscaling, downloads and context actions.
      const blob = await readBlob(url, headersRef.current);
      if (!blob || cancelled) return;
      const info = await pageBorderCrop(
        JSON.stringify([url, headersRef.current, bust]),
        async () => blob,
        preserveVerticalGaps,
      );
      if (!info || cancelled) return;
      const cropped = await croppedPageBlob(blob, info.crop);
      if (cancelled) return;
      objectUrl = URL.createObjectURL(cropped);
      setCropState({ url, bust, preserve: preserveVerticalGaps, objectUrl, info });
    })().catch(() => {});
    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [url, bust, cropBorders, preserveVerticalGaps, status]);

  const rawSrc = bust ? `${url}${url.includes("?") ? "&" : "?"}h=${bust}` : url;
  const src = nativeFetch ? blobUrl : rawSrc;
  const imageTarget = useContextTarget<HTMLImageElement>(() => ({
    kind: "content",
    label: t("Manga page"),
    // Header-authorized images stay tied to the bytes this reader already owns.
    // Never add source headers or a private server URL to generic image metadata.
    image: src ? { src, label: t("Manga page") } : undefined,
  }));

  const retry = () => {
    setStatus("loading");
    setBust((b) => b + 1);
  };

  const loaded = status === "loaded";

  const handleLoad = (event: React.SyntheticEvent<HTMLImageElement>) => {
    setStatus("loaded");
    setImageError(null);
    const img = event.currentTarget;
    imgRef.current = img;
    if (img.naturalWidth && img.naturalHeight) {
      dimensions.current = { url, width: img.naturalWidth, height: img.naturalHeight };
      if (!activeCrop) {
        rememberPageAspect(url, img.naturalHeight / img.naturalWidth);
        onAspect?.(img.naturalHeight / img.naturalWidth);
      }
    }
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    noteRenderedPageWidth(
      (img.getBoundingClientRect().width * dpr) /
        (activeCrop ? 1 - activeCrop.info.crop.left - activeCrop.info.crop.right : 1),
    );
    setLoadedTick((n) => n + 1);
  };

  // Uncached pages start one viewport early so they are usually sharp before
  // they scroll in. The delay only skips work while the reader is mid-scroll.
  useEffect(() => {
    const img = imgRef.current;
    if (!wantUpscaleBytes || status !== "loaded" || !img) return;
    if (needsSegmentedUpscale(img.naturalWidth, img.naturalHeight)) return;

    let timer = 0;
    let near = false;
    let disposed = false;
    let running = false;
    let pending = false;
    let pendingFull = false;
    let retries = 0;
    let retryTimer = 0;
    let finalFallback = false;
    let adaptiveSoft: boolean | undefined;
    let adaptiveSize = "";
    const adaptive = settings.mangaAdaptiveEnhancement;
    const root = img.closest("[data-reader-scroll]");
    const background = () => {
      const r = img.getBoundingClientRect();
      const viewport = root?.getBoundingClientRect();
      return (
        r.bottom <= (viewport?.top ?? 0) ||
        r.top >= (viewport?.bottom ?? window.innerHeight) ||
        r.right <= (viewport?.left ?? 0) ||
        r.left >= (viewport?.right ?? window.innerWidth)
      );
    };
    const valid = () => !disposed && near;
    const terminal = () =>
      finalFallback ||
      img.dataset.mangaBest === "1" ||
      (img.dataset.mangaFast === "1" &&
        (img.dataset.mangaPageType === "color" ||
          img.dataset.mangaPageType === "smooth" ||
          (img.dataset.mangaPageType === "mono" && settings.mangaUpscaleQuality !== "best")));
    const unregisterVisible = registerVisibleUpscaleDemand(
      () =>
        !disposed && near && !background() && !terminal() && (running || !!timer || !!retryTimer),
    );

    const eligible = () => {
      const rendered =
        img.getBoundingClientRect().width /
        (activeCrop ? 1 - activeCrop.info.crop.left - activeCrop.info.crop.right : 1);
      const dpr = typeof window === "undefined" ? 1 : window.devicePixelRatio || 1;
      // WebGPU handles a double-page spread in about a second; the CPU fallback does not.
      const maxPixels = mangaUpscaleProvider() === "webgpu" ? MAX_GPU_PAGE_PIXELS : undefined;
      const decision = shouldUpscale({
        naturalWidth: activeCrop?.info.sourceWidth ?? img.naturalWidth,
        naturalHeight: activeCrop?.info.sourceHeight ?? img.naturalHeight,
        renderedWidth: rendered,
        dpr,
        maxPixels,
      });
      if (import.meta.env.DEV)
        console.info("[manga-upscale]", {
          natural: `${img.naturalWidth}x${img.naturalHeight}`,
          rendered: Math.round(rendered),
          dpr: Math.round(dpr * 100) / 100,
          upscale: decision,
        });
      return decision;
    };

    const run = (cacheOnly = false) => {
      timer = 0;
      if (disposed) return;
      if (running) {
        pending = true;
        pendingFull ||= !cacheOnly;
        return;
      }
      if (adaptive) {
        if (cacheOnly || !valid() || background()) return;
        const rect = img.getBoundingClientRect();
        const w = img.naturalWidth,
          h = img.naturalHeight;
        const dpr = window.devicePixelRatio || 1;
        const size = `${w}:${h}:${Math.round(rect.width * dpr)}:${Math.round(rect.height * dpr)}`;
        if (size === adaptiveSize) return;
        running = true;
        const token = ++enhanceToken.current;
        const apply = (
          bitmap: ImageBitmap | null,
          action: "preserve" | "restore" | "fast",
          blob?: Blob,
        ) => {
          if (disposed || token !== enhanceToken.current) {
            bitmap?.close();
            return;
          }
          adaptiveSize = size;
          img.dataset.mangaAdaptiveAction = action;
          img.dataset.mangaModel = action;
          finalFallback = true;
          enhancedRef.current?.close();
          enhancedRef.current = bitmap;
          setEnhanced(bitmap);
          setEnhancedBlob(blob ?? null);
        };
        void (async () => {
          let bitmap: ImageBitmap | undefined;
          try {
            const preliminary = adaptivePageAction(w, h, rect.width, rect.height, dpr, false);
            if (preliminary === "fast") {
              const key = cacheId;
              const hit = await cachedMangaPage(key);
              if (hit) {
                apply(await createImageBitmap(hit), "fast", hit);
                return;
              }
              const blob = await readableBlob(activeCrop ? null : img, url, headersRef.current);
              if (!blob || !valid()) return;
              const upscaled = await upscaleMangaPage(
                key,
                await createImageBitmap(blob),
                background,
                valid,
              );
              apply(await createImageBitmap(upscaled), "fast", upscaled);
              return;
            }
            if (adaptiveSoft === false) {
              apply(null, "preserve");
              return;
            }
            const blob = await readableBlob(activeCrop ? null : img, url, headersRef.current);
            if (!blob || !valid()) return;
            bitmap = await createImageBitmap(blob);
            adaptiveSoft ??= analyzeAdaptiveBitmap(bitmap);
            const action = adaptivePageAction(w, h, rect.width, rect.height, dpr, adaptiveSoft);
            if (action === "restore") {
              const restored = bitmap;
              bitmap = undefined;
              apply(restored, "restore");
            } else apply(null, "preserve");
          } catch (error) {
            if (import.meta.env.DEV) console.warn("[manga-upscale] adaptive enhancement", error);
            if (!disposed) {
              adaptiveSize = "";
              finalFallback = false;
            }
          } finally {
            bitmap?.close();
            running = false;
            if (pending && !disposed) {
              const full = pendingFull;
              pending = false;
              pendingFull = false;
              if (full && near) run(false);
            }
          }
        })();
        return;
      }
      const wantsBest = settings.mangaUpscaleQuality === "best";
      const pageType = img.dataset.mangaPageType;
      if (
        img.dataset.mangaBest === "1" ||
        (img.dataset.mangaFast === "1" &&
          (finalFallback ||
            pageType === "color" ||
            pageType === "smooth" ||
            (pageType === "mono" && !wantsBest)))
      )
        return;
      running = true;
      const token = ++enhanceToken.current;
      const show = async (blob: Blob, quality: "fast" | "best") => {
        const result = await createImageBitmap(blob);
        if (disposed || token !== enhanceToken.current) {
          result.close();
          return;
        }
        delete img.dataset.mangaFast;
        delete img.dataset.mangaBest;
        if (quality === "fast") img.dataset.mangaFast = "1";
        else img.dataset.mangaBest = "1";
        img.dataset.mangaModel = quality;
        enhancedRef.current?.close();
        enhancedRef.current = result;
        setEnhanced(result);
        setEnhancedBlob(blob);
        if (import.meta.env.DEV)
          console.info(
            "[manga-upscale]",
            cacheId,
            img.dataset.mangaModel,
            "overlay",
            result.width,
            result.height,
          );
      };
      const retry = () => {
        if (!disposed && near && retries < 4 && !retryTimer) {
          retryTimer = window.setTimeout(
            () => {
              retryTimer = 0;
              if (near && !disposed) {
                retries++;
                run(false);
              }
            },
            350 * 2 ** retries,
          );
        }
      };
      void (async () => {
        try {
          // Only the versioned, color-checked monochrome cache is eligible.
          const bestHit = wantsBest ? await cachedBestPage(cacheId) : null;
          if (bestHit) {
            img.dataset.mangaPageType = "mono";
            await show(bestHit, "best");
            return;
          }
          const fast = await cachedMangaPage(cacheId);
          if (fast && !img.dataset.mangaFast) await show(fast, "fast");
          if (cacheOnly || !valid() || background()) return;
          const sizeOK = canRestoreColorPage(
            activeCrop?.info.sourceWidth ?? img.naturalWidth,
            activeCrop?.info.sourceHeight ?? img.naturalHeight,
          );
          if (!sizeOK || !eligible()) return;
          const source = await readableBlob(activeCrop ? null : img, url, headersRef.current);
          if (!source || !valid()) return;
          const pageType = await classifyMangaPage(source);
          img.dataset.mangaPageType = pageType;
          if (import.meta.env.DEV)
            console.info("[manga-upscale]", cacheId, "page type", img.dataset.mangaPageType);
          const fallback = async () => {
            if (!fast && valid()) {
              const result = await upscaleMangaPage(
                cacheId,
                await createImageBitmap(source),
                background,
                valid,
              );
              await show(result, "fast");
            }
          };
          if (pageType !== "mono") {
            await fallback();
            finalFallback = true;
            return;
          }
          if (!eligible()) return;
          if (!wantsBest) {
            await fallback();
            finalFallback = true;
            return;
          }
          const height = chapterBestHeight(
            activeCrop?.info.sourceHeight ?? img.naturalHeight,
            cacheId,
          );
          noteMangaPageHeight(activeCrop?.info.sourceHeight ?? img.naturalHeight);
          if (!(await bestModelInstalled(height))) {
            if (!settings.mangaUpscaleAutoDownload) {
              await fallback();
              finalFallback = true;
              return;
            }
            await fallback();
            await downloadBestModel(height);
          }
          if (valid())
            await show(await upscaleBestPage(cacheId, source, height, background, valid), "best");
        } catch (error) {
          if (error instanceof Error && error.message === "Manga preload cancelled") {
            retry();
          } else {
            if (import.meta.env.DEV)
              console.warn("[manga-upscale]", cacheId, "upscale failed", error);
            if (valid()) {
              try {
                if (!img.dataset.mangaFast) {
                  const source = await readableBlob(
                    activeCrop ? null : img,
                    url,
                    headersRef.current,
                  );
                  if (source && valid())
                    await show(
                      await upscaleMangaPage(
                        cacheId,
                        await createImageBitmap(source),
                        background,
                        valid,
                      ),
                      "fast",
                    );
                }
              } catch {
                /* retain original */
              }
            }
            retry();
          }
        } finally {
          running = false;
          if (pending && !disposed) {
            const full = pendingFull;
            pending = false;
            pendingFull = false;
            if (full && near) run(false);
            else run(true);
          }
        }
      })();
    };

    const observer = new IntersectionObserver(
      (entries) => {
        near = entries.some((entry) => entry.isIntersecting);
        if (near) {
          retries = 0;
          if (!background() && !timer) timer = window.setTimeout(() => run(false), 100);
        } else if (timer) {
          window.clearTimeout(timer);
          timer = 0;
        }
      },
      { root: root ?? null, rootMargin: "100%", threshold: 0 },
    );
    observer.observe(img);
    // A job dropped while speculative must be retried when it becomes visible,
    // even if it never left the larger near-viewport observer.
    const visibleObserver = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          retries = 0;
          gpuJobs.wake();
          if (!timer) timer = window.setTimeout(() => run(false), 0);
        }
      },
      { root: root ?? null },
    );
    visibleObserver.observe(img);

    // Zooming or resizing can make an already-loaded page worth upscaling.
    const resizeObserver = new ResizeObserver(() => {
      if (near && !background() && !timer) timer = window.setTimeout(() => run(false), 100);
    });
    resizeObserver.observe(img);
    const onDisplayResize = () => {
      if (near && !background() && !timer) timer = window.setTimeout(() => run(false), 100);
    };
    window.addEventListener("resize", onDisplayResize);
    let dprQuery = matchMedia(`(resolution: ${devicePixelRatio}dppx)`);
    const onDensity = () => {
      dprQuery.removeEventListener("change", onDensity);
      dprQuery = matchMedia(`(resolution: ${devicePixelRatio}dppx)`);
      dprQuery.addEventListener("change", onDensity);
      onDisplayResize();
    };
    dprQuery.addEventListener("change", onDensity);

    // Apply an already cached result immediately, even off screen, so pages are
    // sharp before they scroll into view. Only uncached pages wait for visibility.
    void run(true);

    const onCached = (event: Event) => {
      const detail = (event as CustomEvent<{ key?: string }>).detail;
      if (detail?.key === cacheId) void run(true);
    };
    window.addEventListener(MANGA_PAGE_CACHED_EVENT, onCached);

    return () => {
      disposed = true;
      enhanceToken.current += 1;
      unregisterVisible();
      gpuJobs.wake();
      observer.disconnect();
      visibleObserver.disconnect();
      window.clearTimeout(retryTimer);
      resizeObserver.disconnect();
      window.removeEventListener("resize", onDisplayResize);
      dprQuery.removeEventListener("change", onDensity);
      window.removeEventListener(MANGA_PAGE_CACHED_EVENT, onCached);
      if (timer) window.clearTimeout(timer);
    };
  }, [
    url,
    cacheId,
    wantUpscaleBytes,
    status,
    loadedTick,
    activeCrop,
    settings.mangaUpscaleQuality,
    settings.mangaUpscaleAutoDownload,

    settings.mangaAdaptiveEnhancement,
  ]);

  return (
    <div
      ref={holderRef}
      className={
        inline
          ? `relative my-auto flex max-w-full ${spreadSide === "left" ? "justify-self-end justify-end" : spreadSide === "right" ? "justify-self-start justify-start" : "justify-center"}`
          : fillHeight
            ? "relative flex h-full items-center justify-center"
            : "relative flex w-full justify-center"
      }
      style={
        loaded
          ? undefined
          : fillHeight
            ? { minWidth: "36vw" }
            : {
                minHeight: dimensions.current?.url === url ? undefined : "60vh",
                ...(dimensions.current?.url === url
                  ? {
                      width: `min(${dimensions.current.width}px, 100%)`,
                      aspectRatio: `${dimensions.current.width} / ${dimensions.current.height}`,
                    }
                  : {}),
                ...(inline ? { minWidth: spreadSide ? "min(28vw, 100%)" : "28vw" } : {}),
              }
      }
    >
      {src && (
        <img
          ref={imageTarget}
          key={src}
          src={activeCrop?.objectUrl ?? src}
          data-manga-night-artwork
          data-manga-cropped={activeCrop ? "1" : undefined}
          alt=""
          loading={deferNativeFetch ? "lazy" : "eager"}
          decoding="async"
          draggable={false}
          referrerPolicy="no-referrer"
          onLoad={handleLoad}
          onError={() => {
            if (activeCrop) {
              setCropState(null);
              return;
            }
            if (suwayomi) {
              setImageError(new ReaderImageError("decode"));
              setStatus("error");
            } else if (wantHeaderFetch) failHeaders();
            else if (isTauri && !nativeFallback) setNativeFallback(true);
            else setStatus("error");
          }}
          className={`${className ?? ""} ${nativeFetch && bust === 0 && cachedChapterImage(url, headers) ? "" : "transition-opacity duration-500"} ${loaded ? "opacity-100" : "opacity-0"}`}
          style={style}
        />
      )}
      {loaded &&
        wantUpscaleBytes &&
        preserveVerticalGaps &&
        imgRef.current &&
        needsSegmentedUpscale(imgRef.current.naturalWidth, imgRef.current.naturalHeight) && (
          <TallStripEnhancement
            key={JSON.stringify([cacheId, activeCrop?.objectUrl ?? src])}
            image={imgRef.current}
            cacheId={JSON.stringify([cacheId, activeCrop?.info.crop ?? null])}
            pageKey={cacheId}
          />
        )}
      {enhanced && !hdrUrl && (
        <canvas
          ref={canvasRef}
          data-manga-night-artwork
          aria-hidden
          className={`${className ?? ""} pointer-events-none absolute [overflow-anchor:none] ${spreadSide ? "inset-0" : "left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2"}`}
          style={
            spreadSide
              ? { width: "100%", height: "100%", visibility: loaded ? undefined : "hidden" }
              : style
          }
        />
      )}
      {enhanced && hdrUrl && (
        <img
          src={hdrUrl}
          alt=""
          data-manga-night-artwork
          aria-hidden
          draggable={false}
          className={`${className ?? ""} pointer-events-none absolute [overflow-anchor:none] ${spreadSide ? "inset-0" : "left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2"}`}
          style={{
            ...(spreadSide
              ? { width: "100%", height: "100%", visibility: loaded ? undefined : "hidden" }
              : style),
            filter: "var(--manga-enhanced-hdr-filter, var(--manga-night-filter, none))",
          }}
        />
      )}
      {status === "loading" && (
        <div className="pointer-events-none absolute inset-0 animate-pulse bg-gradient-to-b from-elevated/50 to-elevated/20" />
      )}
      {status === "error" && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 bg-canvas/60 text-center backdrop-blur-sm">
          <span className="text-[13px] font-medium text-ink-muted">{t("Page failed to load")}</span>
          {suwayomi && imageError && (
            <span className="max-w-full px-3 text-xs text-ink-subtle">
              {imageError.kind === "http"
                ? `Suwayomi: HTTP ${imageError.status}`
                : imageError.kind === "timeout"
                  ? `Suwayomi: ${t("manga.reader.timeout")}`
                  : imageError.kind === "network"
                    ? `Suwayomi: ${t("Network error")}`
                    : imageError.kind === "decode"
                      ? t("manga.reader.decodeFailed")
                      : "Suwayomi: " + t("manga.reader.invalidImage")}
              {imageError.status === 429 && (
                <span className="block">{t("manga.reader.rateLimited")}</span>
              )}
            </span>
          )}
          <button
            type="button"
            onClick={retry}
            className="flex h-10 items-center gap-2 rounded-full border border-edge-soft bg-surface px-4 text-[13px] font-semibold text-ink-muted shadow-[0_2px_8px_-4px_rgba(15,15,18,0.22)] transition-all hover:-translate-y-px hover:border-edge hover:text-ink"
          >
            <RefreshCw size={15} strokeWidth={2.2} />
            {t("Retry")}
          </button>
        </div>
      )}
    </div>
  );
}
