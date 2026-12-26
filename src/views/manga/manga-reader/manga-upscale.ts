import { classifyMangaBitmap } from "@/lib/manga/upscale/page-color";
import { cachedMangaPage, isMangaUpscalerActive, upscaleMangaPage } from "@/lib/manga/upscale";
import { MIN_STRETCH, canRestoreColorPage } from "@/lib/manga/upscale/eligibility";
import { needsSegmentedUpscale } from "@/lib/manga/upscale/strip-segments";
import {
  bestModelInstalled,
  cachedBestPage,
  chapterBestHeight,
  downloadBestModel,
  isBestUpscalerActive,
  upscaleBestPage,
} from "@/lib/manga/upscale/best";
import { cachedChapterImage, chapterImageBlob } from "./chapter-image-cache";
import { isSuwayomiServerUrl } from "@/lib/manga/sources/suwayomi/auth-registry";
import type { ImagePriority } from "./chapter-image-cache-core";
import { fetchImageObjectUrl, IMAGE_FALLBACK_HEADERS } from "./reader-utils";

const isTauri = typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
const dev = import.meta.env.DEV;
let lastRenderedWidth = 0;

export function noteRenderedPageWidth(width: number) {
  if (width > 0) lastRenderedWidth = width;
}

// Sources that do not send CORS only need to fail once; every later page from
// the same origin goes straight to the Harbor fetch.
const corsBlocked = new Set<string>();
const blobReads = new Map<string, Promise<Blob | null>>();
// Keep the last few original pages so the high-quality pass does not download
// the same source a second time.
const sourceBlobs = new Map<string, Blob>();
const SOURCE_BLOBS_MAX = 6;

function rememberSource(url: string, blob: Blob) {
  sourceBlobs.delete(url);
  sourceBlobs.set(url, blob);
  while (sourceBlobs.size > SOURCE_BLOBS_MAX) {
    const oldest = sourceBlobs.keys().next().value;
    if (!oldest) break;
    sourceBlobs.delete(oldest);
  }
}

function originOf(url: string): string {
  try {
    return new URL(url).origin;
  } catch {
    return url;
  }
}

function isCleanSource(src: string): boolean {
  if (src.startsWith("blob:") || src.startsWith("data:")) return true;
  try {
    return new URL(src, location.href).origin === location.origin;
  } catch {
    return false;
  }
}

export async function readBlob(
  url: string,
  headers?: Record<string, string>,
  options: { priority?: ImagePriority; valid?: () => boolean } = {},
): Promise<Blob | null> {
  // Suwayomi must use the shared request queue even for enhancement and crop.
  // A direct CORS fetch bypasses both the server limit and its 429 cooldown.
  if (isTauri && isSuwayomiServerUrl(url)) {
    try {
      return await chapterImageBlob(url, headers, options);
    } catch {
      return null;
    }
  }
  const cached = cachedChapterImage(url, headers);
  if (cached) return cached;
  const remembered = sourceBlobs.get(url);
  if (remembered) return remembered;
  const running = blobReads.get(url);
  if (running) return running;

  const task = (async (): Promise<Blob | null> => {
    const origin = originOf(url);
    let corsFailed = false;
    if (!corsBlocked.has(origin)) {
      try {
        const response = await fetch(url, { mode: "cors", credentials: "omit" });
        const blob = response.ok ? await response.blob() : null;
        if (blob?.type.startsWith("image/")) {
          if (dev) console.info("[manga-upscale] pixels via CORS fetch");
          return blob;
        }
      } catch (error) {
        corsFailed = true;
        if (dev) console.warn("[manga-upscale] CORS fetch failed", error);
      }
    }

    if (!isTauri) return null;
    let objectUrl: string | null = null;
    try {
      objectUrl = await fetchImageObjectUrl(
        url,
        headers && Object.keys(headers).length ? headers : IMAGE_FALLBACK_HEADERS,
      );
      const response = await fetch(objectUrl);
      const blob = await response.blob();
      if (blob.type.startsWith("image/")) {
        // Only bypass the browser after the alternate transport proves usable.
        // A transient HTTP failure or two failed transports must be retryable.
        if (corsFailed) corsBlocked.add(origin);
        if (dev) console.info("[manga-upscale] pixels via Harbor fetch");
        return blob;
      }
    } catch (error) {
      if (dev) console.warn("[manga-upscale] Harbor fetch failed", error);
    } finally {
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    }
    corsBlocked.delete(origin);
    return null;
  })();

  blobReads.set(url, task);
  try {
    const blob = await task;
    if (blob) rememberSource(url, blob);
    return blob;
  } finally {
    blobReads.delete(url);
  }
}

/**
 * Gets origin-clean page bytes for the upscaler. A cross-origin `<img>`
 * produces a tainted bitmap that cannot cross the worker boundary, so only
 * blob, data and same-origin images use the element's own source.
 */
export async function readableBlob(
  img: HTMLImageElement | null,
  url: string,
  headers?: Record<string, string>,
): Promise<Blob | null> {
  const src = img?.currentSrc || img?.src;
  if (src && isCleanSource(src)) {
    try {
      const response = await fetch(src);
      if (response.ok) {
        const blob = await response.blob();
        if (blob.type.startsWith("image/")) {
          rememberSource(url, blob);
          return blob;
        }
      }
    } catch (error) {
      if (dev) console.warn("[manga-upscale] clean fetch failed", error);
    }
  }
  return readBlob(url, headers);
}

export { isColorBitmap, isColorPage } from "@/lib/manga/upscale/page-color";

/** Warms the next page with the high-quality model, when it is worth doing. */
export async function prefetchBestMangaPage(
  url: string,
  headers: Record<string, string> | undefined,
  key = url,
  autoDownload = false,
  remote = false,
  background: import("@/lib/manga/upscale/gpu-scheduler").WorkPriority = true,
  valid = () => isBestUpscalerActive(),
): Promise<void> {
  if (!url) return;
  if (!isBestUpscalerActive()) return;
  try {
    if ((await cachedBestPage(key)) || !valid()) return;
    const blob = await readBlob(url, headers, { priority: "near", valid });
    if (!blob) return;
    const bitmap = await createImageBitmap(blob);
    let height = 0;
    try {
      if (!canRestoreColorPage(bitmap.width, bitmap.height)) return;
      if (classifyMangaBitmap(bitmap) !== "mono") {
        // Color restoration keeps the same coverage as legacy Fast prefetch.
        await prefetchMangaPage(url, headers, key, background, valid);
        return;
      }
      if (!remote && lastRenderedWidth && bitmap.width * MIN_STRETCH > lastRenderedWidth) return;
      height = chapterBestHeight(bitmap.height, key);
    } finally {
      bitmap.close();
    }
    if (!(await bestModelInstalled(height))) {
      if (!autoDownload) return;
      await downloadBestModel(height);
    }
    if (!isBestUpscalerActive()) return;
    await upscaleBestPage(key, blob, height, background, valid);
  } catch {
    // Prefetch is best effort; the reader still runs the page pass on arrival.
  }
}

/** Warms the page cache for a page the reader has not reached yet. */
export async function prefetchMangaPage(
  url: string,
  headers?: Record<string, string>,
  key = url,
  background: import("@/lib/manga/upscale/gpu-scheduler").WorkPriority = true,
  valid = () => isMangaUpscalerActive(),
): Promise<void> {
  if (!url) return;
  if (!isMangaUpscalerActive()) return;
  try {
    if ((await cachedMangaPage(key)) || !valid()) return;
    const blob = await readBlob(url, headers, { priority: "near", valid });
    if (!blob) return;
    const bitmap = await createImageBitmap(blob);
    try {
      if (!isMangaUpscalerActive() || needsSegmentedUpscale(bitmap.width, bitmap.height)) {
        bitmap.close();
        return;
      }
      await upscaleMangaPage(key, bitmap, background, valid);
    } catch {
      bitmap.close();
    }
  } catch {
    // Prefetch is best effort; the reader still upscales on arrival.
  }
}
