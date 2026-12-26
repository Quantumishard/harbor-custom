import { useSyncExternalStore } from "react";
import { Sparkles, Pause, Play, RotateCcw, X } from "lucide-react";
import { useT } from "@/lib/i18n";
import { chapterUpscaleQueue as queue } from "@/lib/manga/upscale/queue";

const buttonClass =
  "grid h-9 w-9 shrink-0 place-items-center rounded-lg text-ink-muted transition-colors hover:bg-elevated hover:text-ink";
export function MangaUpscaleQueuePanel() {
  const t = useT();
  const state = useSyncExternalStore(queue.subscribe, queue.snapshot, queue.snapshot);
  const unfinished = state.jobs.filter((j) => j.status !== "done");
  const completed = state.jobs.length - unfinished.length;
  if (!state.jobs.length && !state.storageError) return null;
  return (
    <section
      aria-label={t("Upscaling queue")}
      className="overflow-hidden rounded-2xl border border-edge-soft bg-surface/40"
    >
      <div className="flex flex-wrap items-center gap-3 border-b border-edge-soft/60 px-5 py-4">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-accent/10 text-accent">
          <Sparkles size={20} />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="text-base font-semibold text-ink">{t("Upscaling queue")}</h2>
          <p className="text-xs text-ink-muted">
            {t("{n} remaining", { n: unfinished.length })} {"\u00b7"}{" "}
            {t("{n} completed", { n: completed })}
          </p>
        </div>
        {unfinished.length > 0 && (
          <button
            type="button"
            className="inline-flex items-center gap-2 rounded-lg bg-elevated px-3 py-2 text-sm text-ink"
            onClick={() => queue.pauseAll(!state.paused)}
          >
            {state.paused ? <Play size={16} /> : <Pause size={16} />}{" "}
            {t(state.paused ? "Resume upscaling" : "Pause upscaling")}
          </button>
        )}
        {completed > 0 && (
          <button
            type="button"
            className="rounded-lg px-3 py-2 text-sm text-ink-muted hover:bg-elevated"
            onClick={() => queue.clearCompleted()}
          >
            {t("Clear completed")}
          </button>
        )}
      </div>
      <p className="px-5 py-3 text-xs text-ink-muted">
        {t(
          "Reading takes priority. Chapter enhancements use the cache; individual page exports are saved to disk.",
        )}
      </p>
      {state.storageError && (
        <div role="alert" className="flex items-center gap-3 px-5 pb-3 text-sm text-danger">
          <span className="flex-1">{t("Could not save upscaling queue")}</span>
          <button
            type="button"
            className={buttonClass}
            aria-label={t("Retry")}
            onClick={() => queue.retryStorage()}
          >
            <RotateCcw size={16} />
          </button>
        </div>
      )}
      <div className="max-h-[440px] overflow-y-auto">
        {[...unfinished, ...state.jobs.filter((j) => j.status === "done").reverse()].map((job) => {
          const paused =
            job.status === "paused" ||
            (state.paused && job.status !== "done" && job.status !== "failed");
          const status = paused
            ? "Paused"
            : job.status === "running"
              ? "Upscaling"
              : job.status === "failed"
                ? "Failed"
                : job.status === "done"
                  ? "Completed"
                  : "Queued";
          const counts = job.modelCounts;
          const model =
            job.status === "running" && job.currentModel
              ? t(job.currentModel === "best" ? "MangaJaNai" : "Fast")
              : counts?.fast && counts.best
                ? t("Mixed models")
                : counts?.fast
                  ? t("Fast")
                  : counts?.best
                    ? t("MangaJaNai")
                    : job.status === "done"
                      ? t("Model not recorded")
                      : t("Model pending");
          const requested = t(
            job.quality === "adaptive" ? "Adaptive" : job.quality === "best" ? "Best" : "Fast",
          );
          return (
            <div
              key={job.id}
              className="flex flex-col gap-2 border-t border-edge-soft/40 px-5 py-3"
            >
              <div className="flex items-center gap-3">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-ink">
                    {job.title || job.mangaId}
                  </p>
                  <p className="text-xs text-ink-muted">
                    {job.chapter == null ? t("Chapter") : t("Chapter {n}", { n: job.chapter })}{" "}
                    {job.individualPage && (
                      <>
                        {"\u00b7"} {t("Page {n}", { n: job.individualPage.page })}{" "}
                      </>
                    )}
                    {"\u00b7"} {model} {"\u00b7"} {t(status)}
                    {job.total > 0 && ` \u00b7 ${job.done}/${job.total}`}
                  </p>
                  <p className="text-xs text-ink-subtle">
                    {t("Requested: {model}", { model: requested })}
                    {counts && counts.fast + counts.best > 0 && (
                      <>
                        {" "}
                        {"\u00b7"} {t("Fast: {n}", { n: counts.fast })} {"\u00b7"}{" "}
                        {t("MangaJaNai: {n}", { n: counts.best })}
                      </>
                    )}
                  </p>
                  {job.error && (
                    <p className="mt-1 break-words text-xs text-danger">{t(job.error)}</p>
                  )}
                </div>
                {job.status === "paused" || job.status === "failed" ? (
                  <button
                    type="button"
                    className={buttonClass}
                    aria-label={t(job.status === "failed" ? "Retry upscaling" : "Resume job")}
                    onClick={() => queue.resume(job.id)}
                  >
                    {job.status === "failed" ? <RotateCcw size={16} /> : <Play size={16} />}
                  </button>
                ) : (
                  (job.status === "running" || job.status === "queued") && (
                    <button
                      type="button"
                      className={buttonClass}
                      aria-label={t("Pause job")}
                      onClick={() => queue.pause(job.id)}
                    >
                      <Pause size={16} />
                    </button>
                  )
                )}
                <button
                  type="button"
                  className={buttonClass}
                  aria-label={t(job.status === "done" ? "Remove from queue" : "Cancel upscaling")}
                  onClick={() => queue.remove(job.id)}
                >
                  <X size={16} />
                </button>
              </div>
              {job.total > 0 && (
                <div
                  role="progressbar"
                  aria-label={t("Upscaling progress")}
                  aria-valuemin={0}
                  aria-valuemax={job.total}
                  aria-valuenow={Math.min(job.done, job.total)}
                  className="h-1.5 overflow-hidden rounded-full bg-elevated"
                >
                  <div
                    className="h-full rounded-full bg-accent transition-[width]"
                    style={{ width: `${Math.min(100, (job.done / job.total) * 100)}%` }}
                  />
                </div>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}
