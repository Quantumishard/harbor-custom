import { chapterPages } from "../api";
import { pageHeadersFor } from "../plugins/adapter";
import { downloadedPages } from "../../manga-downloads";
import {
  enhancePageForExport,
  type RequestedUpscaleQuality,
  type UpscaleQuality,
} from "./export-page";

type Options = {
  quality: RequestedUpscaleQuality;
  onModel?: (quality: UpscaleQuality) => void;
  autoDownload: boolean;
  sourceId?: string;
  offlineOnly?: boolean;
  isValid?: () => boolean;
  onProgress?: (done: number, total: number, model?: UpscaleQuality) => void;
};
const jobs = new Map<string, Promise<void>>();
let pending: Promise<void> = Promise.resolve();

/** Serial chapter jobs share the reader's stable cache keys and model workers. */
export function preUpscaleChapter(
  mangaId: string,
  chapterId: string,
  options: Options,
): Promise<void> {
  const id = JSON.stringify([
    mangaId,
    chapterId,
    options.sourceId,
    options.quality,
    !!options.offlineOnly,
  ]);
  const existing = jobs.get(id);
  if (existing) return existing;
  const task = pending.then(async () => {
    const valid = () => {
      if (options.isValid && !options.isValid()) throw new Error("Chapter is no longer available");
    };
    valid();
    const resolvedId =
      chapterId.includes("::") || !options.sourceId
        ? chapterId
        : `${options.sourceId}::${chapterId}`;
    const local = await downloadedPages(chapterId);
    if (options.offlineOnly && !local) throw new Error("Downloaded chapter is no longer available");
    const pages = local ?? (await chapterPages(resolvedId));
    if (!pages.length) throw new Error("No chapter pages are available");
    options.onProgress?.(0, pages.length);
    for (let index = 0; index < pages.length; index++) {
      valid();
      const url = pages[index];
      let actual: UpscaleQuality;
      for (let attempt = 0; ; attempt++) {
        try {
          const result = await enhancePageForExport({
            key: `${mangaId}:${chapterId}:${index}`,
            url,
            headers: pageHeadersFor(url),
            quality: options.quality,
            onModel: options.onModel,
            autoDownload: options.autoDownload,
            priority: true,
            valid: () => options.isValid?.() ?? true,
          });
          actual = result.quality;
          break;
        } catch (error) {
          valid();
          if (
            attempt >= 5 ||
            !(error instanceof Error) ||
            error.message !== "Manga preload cancelled"
          )
            throw error;
          await new Promise((resolve) => setTimeout(resolve, 500));
        }
      }
      valid();
      options.onProgress?.(index + 1, pages.length, actual);
    }
  });
  jobs.set(id, task);
  pending = task.catch(() => {});
  void task.finally(() => jobs.delete(id)).catch(() => {});
  return task;
}
