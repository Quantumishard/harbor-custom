import { chapterPages } from "@/lib/manga/api";
import { downloadedPages } from "@/lib/manga-downloads";
import { pageHeadersFor } from "@/lib/manga/plugins/adapter";
import { cachedChapterImage, chapterImageBlob } from "./chapter-image-cache";
import { cachedMangaPage, isMangaUpscalerActive, upscaleMangaPage } from "@/lib/manga/upscale";
import {
  cachedBestPage,
  bestModelInstalled,
  downloadBestModel,
  prepareBestChapter,
  isBestUpscalerActive,
  upscaleBestPage,
} from "@/lib/manga/upscale/best";
import { planChapterBestHeight, type ChapterSample } from "@/lib/manga/upscale/chapter-model-plan";
import { shouldUpscale, MAX_GPU_PAGE_PIXELS } from "@/lib/manga/upscale/eligibility";
import { classifyMangaBitmap } from "@/lib/manga/upscale/page-color";
import { PreparedChapters } from "@/lib/manga/prepared-chapters";
import { knownPageAspect, measureSpreadAspects } from "./reader-utils";
import type { MangaPage } from "@/lib/manga/plugins/adapter";

type PreparedChapter = { pages: MangaPage[]; autoLong?: boolean; aspects?: number[] };
const preparedChapters = new PreparedChapters<PreparedChapter>();
const preparedKey = (profile: string, manga: string, chapter: string) =>
  JSON.stringify([profile, manga, chapter]);

export function takePreparedReaderChapter(
  profile: string,
  manga: string,
  chapter: string,
): PreparedChapter | undefined {
  const prepared = preparedChapters.take(preparedKey(profile, manga, chapter));
  // Page descriptors remain useful even if a warm image failed or was evicted.
  return prepared;
}

/** Warm compressed original bytes sequentially, always leaving slots for
 * foreground requests. Do not start another image after the byte budget. */
export async function warmReaderPages(
  pages: readonly MangaPage[],
  maxBytes: number,
  valid: () => boolean,
): Promise<string[]> {
  let bytes = 0;
  const warmed: string[] = [];
  for (const page of pages) {
    if (!valid() || bytes >= maxBytes) break;
    try {
      const blob = await chapterImageBlob(page.url, page.headers, {
        priority: "near",
        timeoutMs: 15_000,
        valid,
      });
      bytes += blob.size;
      warmed.push(page.url);
    } catch {
      /* a speculative failure must not interrupt the reader */
    }
  }
  return warmed;
}
export async function loadReaderChapterUrls(chapterId: string): Promise<string[]> {
  return (await downloadedPages(chapterId)) ?? (await chapterPages(chapterId));
}

type PreloadOptions = {
  profileId: string;
  pageBudget: number;
  maxBytes: number;
  prepareSpreads: boolean;
  mangaId: string;
  chapterId: string;
  upscale: boolean;
  quality: "fast" | "best";
  autoDownload: boolean;
  renderedWidth: number;
  dpr: number;
  valid: () => boolean;
};

/** Warm a bounded adaptive window, sample up to three pages, then enhance
 * one eligible page. Best model jobs share one serialized worker with foreground
 * requests. Downloads obey the reader's existing auto-download preference. */
export async function preloadReaderChapter(options: PreloadOptions) {
  const { mangaId, chapterId, valid } = options;
  if (!valid()) return;
  const urls = await loadReaderChapterUrls(chapterId);
  const first = urls.slice(0, Math.min(12, Math.max(1, options.pageBudget)));
  const pages = urls.map((url) => {
    const headers = pageHeadersFor(url);
    return headers ? { url, headers } : { url };
  });
  // Publish as soon as the first image is ready, rather than waiting for the
  // entire adaptive window or a remote midpoint just to classify the layout.
  if (!valid() || !first[0]) return;
  const preparedId = preparedKey(options.profileId, mangaId, chapterId);
  preparedChapters.put(preparedId, { pages });
  const warmedFirst = await warmReaderPages(pages.slice(0, 1), options.maxBytes, valid);
  if (!valid()) return;
  const firstBlob = cachedChapterImage(first[0], pageHeadersFor(first[0]));
  const warmedRest = await warmReaderPages(
    pages.slice(1, first.length),
    Math.max(0, options.maxBytes - (firstBlob?.size ?? 0)),
    valid,
  );
  if (!valid()) return;
  // Only measure images already fetched within the preload budget. The active
  // reader will progressively classify the rest, prioritizing the visible page.
  if (options.prepareSpreads) {
    const warmed = new Set([...warmedFirst, ...warmedRest]);
    await measureSpreadAspects(
      first.filter((url) => warmed.has(url)),
      valid,
    ).catch(() => []);
    if (valid()) {
      const aspects = urls.map(knownPageAspect);
      preparedChapters.put(preparedId, {
        pages,
        autoLong: aspects[0]! >= 2.2 ? true : undefined,
        aspects,
      });
    }
  }
  if (first[0]) cachedChapterImage(first[0], pageHeadersFor(first[0]));
  if (!options.upscale || !isMangaUpscalerActive()) return;

  const chapterKey = `${mangaId}:${chapterId}`;
  const key = `${chapterKey}:0`;
  const source = cachedChapterImage(first[0], pageHeadersFor(first[0]));
  if (!source) return;
  const bitmap = await createImageBitmap(source);
  let transferred = false;
  try {
    if (!valid()) return;
    let height: number | null = null;
    const color = classifyMangaBitmap(bitmap) !== "mono";
    if (options.quality === "best") {
      const samples: ChapterSample[] = [{ height: bitmap.height, color }];
      for (const url of first.slice(1, 3)) {
        if (!valid()) return;
        const blob = cachedChapterImage(url, pageHeadersFor(url));
        if (!blob) continue;
        try {
          const sample = await createImageBitmap(blob);
          try {
            samples.push({ height: sample.height, color: classifyMangaBitmap(sample) !== "mono" });
          } finally {
            sample.close();
          }
        } catch {
          /* an unreadable sample does not block reading */
        }
      }
      const planned = planChapterBestHeight(samples);
      if (planned !== null && valid()) {
        height = prepareBestChapter(chapterKey, planned);
        if (options.autoDownload && !(await bestModelInstalled(height)) && valid()) {
          // Fetch model bytes ahead of navigation; never fetch for all-color chapters.
          await downloadBestModel(height).catch(() => {});
        }
      }
    }
    if (
      !valid() ||
      !shouldUpscale({
        naturalWidth: bitmap.width,
        naturalHeight: bitmap.height,
        renderedWidth: options.renderedWidth,
        dpr: options.dpr,
        maxPixels: MAX_GPU_PAGE_PIXELS,
      })
    )
      return;
    if (options.quality === "best" && !color && height !== null) {
      if ((await cachedBestPage(key)) || !valid()) return;
      if (isBestUpscalerActive() && (await bestModelInstalled(height)) && valid()) {
        await upscaleBestPage(key, source, height, true, valid);
        return;
      }
    }
    // Color, Fast preference, or unavailable Best model: use original pixels
    // with the light model, never stack a Best pass on its result.
    if ((await cachedMangaPage(key)) || !valid()) return;
    transferred = true;
    await upscaleMangaPage(key, bitmap, true, valid);
  } finally {
    if (!transferred) bitmap.close();
  }
}
