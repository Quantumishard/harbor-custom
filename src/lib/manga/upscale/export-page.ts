import {
  cachedMangaPage,
  downloadMangaModel,
  mangaUpscaleStatus,
  retainMangaUpscaler,
  upscaleMangaPage,
} from "./index";
import {
  bestModelInstalled,
  cachedBestPage,
  chapterBestHeight,
  downloadBestModel,
  retainBestUpscaler,
  upscaleBestPage,
} from "./best";
import { MAX_GPU_PAGE_PIXELS } from "./eligibility";
import { classifyMangaBitmap } from "./page-color";
import { readBlob } from "@/views/manga/manga-reader/manga-upscale";
import { chapterImageBlob } from "@/views/manga/manga-reader/chapter-image-cache";
import type { WorkPriority } from "./gpu-scheduler";

export type UpscaleQuality = "fast" | "best";
export type RequestedUpscaleQuality = UpscaleQuality | "adaptive";
export type EnhancedPage = { blob: Blob; quality: UpscaleQuality };

/** Explicit exports and offline chapter jobs use the same keys and in-flight
 * demands as the reader, but don't depend on viewport stretch eligibility. */
export async function enhancePageForExport(options: {
  key: string;
  url: string;
  headers?: Record<string, string>;
  sourceBlob?: Blob;
  quality: RequestedUpscaleQuality;
  onModel?: (quality: UpscaleQuality) => void;
  autoDownload: boolean;
  priority?: WorkPriority;
  valid?: () => boolean;
}): Promise<EnhancedPage> {
  const {
    key,
    url,
    headers,
    sourceBlob,
    quality,
    onModel,
    autoDownload,
    priority = false,
    valid = () => true,
  } = options;
  const check = () => {
    if (!valid()) throw new Error("Page is no longer available");
  };
  check();
  if (quality !== "fast") {
    const cached = await cachedBestPage(key);
    if (cached) {
      check();
      onModel?.("best");
      return { blob: cached, quality: "best" };
    }
  } else {
    const cached = await cachedMangaPage(key);
    if (cached) {
      check();
      onModel?.("fast");
      return { blob: cached, quality: "fast" };
    }
  }
  const releaseFast = retainMangaUpscaler();
  const releaseBest = retainBestUpscaler();
  let bitmap: ImageBitmap | undefined;
  try {
    // The local asset transport is also used by the ordinary offline reader.
    const source =
      sourceBlob ??
      (await readBlob(url, headers)) ??
      (await chapterImageBlob(url, headers, { priority: "visible" }));
    check();
    bitmap = await createImageBitmap(source);
    if (bitmap.width * bitmap.height > MAX_GPU_PAGE_PIXELS)
      throw new Error("Page is too large to upscale");
    if (quality !== "fast" && classifyMangaBitmap(bitmap) === "mono") {
      const height = chapterBestHeight(bitmap.height, key);
      const installed = await bestModelInstalled(height);
      // Adaptive chooses MangaJaNai for monochrome when its model is ready,
      // otherwise Fast. Explicit Best retains the existing model-install policy.
      if (quality === "best" || installed) {
        onModel?.("best");
        if (!installed) {
          if (!autoDownload) throw new Error("Install the manga upscale model first");
          await downloadBestModel(height);
        }
        check();
        const blob = await upscaleBestPage(key, source, height, priority, valid);
        check();
        return { blob, quality: "best" };
      }
    }
    onModel?.("fast");
    const cached = await cachedMangaPage(key);
    if (cached) {
      check();
      return { blob: cached, quality: "fast" };
    }
    if (!(await mangaUpscaleStatus()).installed) {
      if (!autoDownload) throw new Error("Install the manga upscale model first");
      await downloadMangaModel();
    }
    check();
    const input = bitmap;
    bitmap = undefined; // The worker owns and closes the bitmap, including cache hits.
    const blob = await upscaleMangaPage(key, input, priority, valid);
    check();
    return { blob, quality: "fast" };
  } finally {
    bitmap?.close();
    releaseFast();
    releaseBest();
  }
}
