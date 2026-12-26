import { UpscaleQueue, type UpscaleQueueState, type UpscaleJobInput } from "./queue-core";
import { getDownloadUpscalePolicy } from "./download-policy";
import { gpuJobs } from "./gpu-scheduler";
import { setItemWithRecovery } from "@/lib/storage-recovery";

export const UPSCALE_QUEUE_KEY = "harbor.manga.upscale.queue.v1";
function restore(): UpscaleQueueState | undefined {
  try {
    const raw = JSON.parse(localStorage.getItem(UPSCALE_QUEUE_KEY) || "null");
    if (raw && Array.isArray(raw.jobs)) return raw;
  } catch {}
  return undefined;
}
export const chapterUpscaleQueue = new UpscaleQueue(
  (state) => setItemWithRecovery(UPSCALE_QUEUE_KEY, JSON.stringify(state)),
  async (job, valid, onProgress, onModel) => {
    if (job.individualPage) {
      const { upscaleSavedIndividualPage } = await import("../individual-page-upscale");
      onProgress(0, 1);
      let recorded = false;
      const canRemoveOriginal = () =>
        getDownloadUpscalePolicy().keepUpscaledOnly !== false &&
        !chapterUpscaleQueue
          .snapshot()
          .jobs.some(
            (other) =>
              other.id !== job.id &&
              other.individualPage &&
              other.individualPage.root === job.individualPage?.root &&
              other.individualPage.mangaFolder === job.individualPage?.mangaFolder &&
              other.individualPage.name === job.individualPage?.name &&
              ["queued", "running", "paused", "failed"].includes(other.status),
          );
      const model = await upscaleSavedIndividualPage(
        job,
        valid,
        onModel,
        canRemoveOriginal,
        (model) => {
          onProgress(1, 1, model);
          recorded = true;
        },
      );
      if (!recorded) onProgress(1, 1, model);
      return;
    }
    const { preUpscaleChapter } = await import("./chapter");
    if (!job.offlineOnly) {
      const { initMangaSource, ensureMangaSources, listMangaSources } = await import("../sources");
      initMangaSource();
      await ensureMangaSources();
      if (job.sourceId && !listMangaSources().some((s) => s.id === job.sourceId)) {
        const { mangaDownloadStatus } = await import("../../manga-downloads");
        if (mangaDownloadStatus(job.chapterId).status !== "done")
          throw Error("Manga source is no longer available");
      }
    }
    await preUpscaleChapter(job.mangaId, job.chapterId, {
      quality: job.quality,
      autoDownload: job.autoDownload,
      sourceId: job.sourceId,
      offlineOnly: job.offlineOnly,
      isValid: valid,
      onProgress,
      onModel,
    });
  },
  restore(),
  () => gpuJobs.wake(),
);
export function enqueueChapterUpscale(input: UpscaleJobInput) {
  const id = chapterUpscaleQueue.enqueue(input);
  chapterUpscaleQueue.start();
  return id;
}
export function enqueueUpscaleJobs(inputs: readonly UpscaleJobInput[]) {
  const ids = chapterUpscaleQueue.enqueueMany(inputs);
  chapterUpscaleQueue.start();
  return ids;
}
let legacyChecked = false;
export function startChapterUpscaleQueue() {
  chapterUpscaleQueue.start();
  if (legacyChecked) return;
  legacyChecked = true;
  const legacy = chapterUpscaleQueue
    .snapshot()
    .jobs.filter((j) => j.status === "done" && j.individualPage && !j.modelCounts);
  if (legacy.length)
    void import("../individual-page-upscale")
      .then(async ({ legacySavedPageModel }) => {
        for (const job of legacy) {
          try {
            const model = await legacySavedPageModel(job);
            if (model) chapterUpscaleQueue.recordLegacyModel(job.id, model);
          } catch {
            /* unavailable old file: keep model unknown */
          }
        }
      })
      .catch(() => {});
}
