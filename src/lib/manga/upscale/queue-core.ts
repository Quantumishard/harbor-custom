import type { RequestedUpscaleQuality, UpscaleQuality } from "./export-page";

export type UpscaleJobInput = {
  mangaId: string;
  chapterId: string;
  title?: string;
  chapter?: string | null;
  sourceId?: string;
  quality: RequestedUpscaleQuality;
  autoDownload: boolean;
  offlineOnly?: boolean;
  keepUpscaledOnly?: boolean;
  individualPage?: { root: string; mangaFolder: string; name: string; page: number };
};
export type UpscaleJob = UpscaleJobInput & {
  id: string;
  status: "queued" | "running" | "paused" | "failed" | "done";
  done: number;
  total: number;
  error?: string;
  modelCounts?: { fast: number; best: number };
  currentModel?: UpscaleQuality;
};
export type UpscaleQueueState = { paused: boolean; jobs: UpscaleJob[]; storageError?: boolean };
type Run = (
  job: UpscaleJob,
  valid: () => boolean,
  progress: (done: number, total: number, model?: UpscaleQuality) => void,
  onModel: (model: UpscaleQuality) => void,
) => Promise<void>;
const identity = (j: UpscaleJobInput) =>
  j.individualPage
    ? JSON.stringify([
        "individual",
        j.individualPage.root,
        j.individualPage.mangaFolder,
        j.individualPage.name,
        j.quality,
      ])
    : JSON.stringify([j.mangaId, j.chapterId, j.quality]);

/** One durable chapter worker. Progress is informational; resumed jobs recheck
 * cached pages rather than assuming previously processed pages still exist. */
export class UpscaleQueue {
  private state: UpscaleQueueState = { paused: false, jobs: [] };
  private listeners = new Set<() => void>();
  private active: { id: string; token: object; interrupted: boolean } | null = null;
  private started = false;
  private blocked = false;
  private save: (state: UpscaleQueueState) => boolean;
  private run: Run;
  private wakeGpu: () => void;
  constructor(
    save: (state: UpscaleQueueState) => boolean,
    run: Run,
    restored?: UpscaleQueueState,
    wakeGpu: () => void = () => {},
  ) {
    this.save = save;
    this.run = run;
    this.wakeGpu = wakeGpu;
    if (restored)
      this.state = {
        paused: restored.paused === true,
        jobs: restored.jobs
          .filter(
            (j) =>
              j != null &&
              typeof j.mangaId === "string" &&
              typeof j.chapterId === "string" &&
              (j.quality === "fast" || j.quality === "best" || j.quality === "adaptive") &&
              ["queued", "running", "paused", "failed", "done"].includes(j.status),
          )
          .map((j) => ({
            ...j,
            id: identity(j),
            status: j.status === "running" ? "queued" : j.status,
            currentModel: undefined,
          })),
      };
  }
  snapshot = () => this.state;
  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  };
  private emit() {
    for (const fn of this.listeners) fn();
  }
  private commit(next: UpscaleQueueState): boolean {
    if (this.blocked && !this.active)
      next = {
        ...next,
        jobs: next.jobs.map((j) => (j.status === "running" ? { ...j, status: "queued" } : j)),
      };
    let saved = false;
    try {
      saved = this.save(next);
    } catch {
      /* keep last durable state */
    }
    if (!saved) {
      this.blocked = true;
      if (this.active) this.active.interrupted = true;
      this.state = { ...this.state, storageError: true };
      this.emit();
      this.wakeGpu();
      return false;
    }
    // A successful write after a storage failure must not strand a formerly running job.
    this.blocked = false;
    this.state = { ...next, storageError: undefined };
    this.emit();
    return true;
  }
  private update(id: string, patch: Partial<UpscaleJob>) {
    return this.commit({
      ...this.state,
      jobs: this.state.jobs.map((j) => (j.id === id ? { ...j, ...patch } : j)),
    });
  }
  start() {
    this.started = true;
    this.pump();
  }
  enqueue(input: UpscaleJobInput): string {
    return this.enqueueMany([input])[0];
  }
  enqueueMany(inputs: readonly UpscaleJobInput[]): string[] {
    const jobs = new Map(this.state.jobs.map((j) => [j.id, j]));
    const ids: string[] = [];
    let changed = false;
    for (const input of inputs) {
      const id = identity(input);
      ids.push(id);
      const old = jobs.get(id);
      if (old && (old.status === "queued" || old.status === "running" || old.status === "paused"))
        continue;
      jobs.delete(id);
      jobs.set(id, { ...input, id, status: "queued", done: 0, total: 0 });
      changed = true;
    }
    if (changed) {
      const all = [...jobs.values()];
      const completed = all.filter((j) => j.status === "done");
      const trim = new Set(
        completed.slice(0, Math.max(0, completed.length - 100)).map((j) => j.id),
      );
      if (!this.commit({ ...this.state, jobs: all.filter((j) => !trim.has(j.id)) }))
        throw new Error("Could not save upscaling queue");
    }
    this.pump();
    return ids;
  }
  pauseAll(paused: boolean) {
    if (this.commit({ ...this.state, paused })) {
      if (paused && this.active) this.active.interrupted = true;
      this.wakeGpu();
      this.pump();
    }
  }
  pause(id: string) {
    const j = this.state.jobs.find((j) => j.id === id);
    if (j && (j.status === "queued" || j.status === "running")) {
      if (this.active?.id === id) this.active.interrupted = true;
      this.update(id, { status: "paused" });
      this.wakeGpu();
    }
  }
  resume(id: string) {
    const j = this.state.jobs.find((j) => j.id === id);
    if (j && (j.status === "paused" || j.status === "failed")) {
      this.update(id, { status: "queued", error: undefined });
      this.wakeGpu();
      this.pump();
    }
  }
  remove(id: string) {
    if (this.commit({ ...this.state, jobs: this.state.jobs.filter((j) => j.id !== id) })) {
      if (this.active?.id === id) this.active.interrupted = true;
      this.wakeGpu();
      this.pump();
    }
  }
  recordLegacyModel(id: string, model: UpscaleQuality) {
    const job = this.state.jobs.find((j) => j.id === id);
    if (job?.status === "done" && !job.modelCounts)
      this.update(id, {
        modelCounts: { fast: model === "fast" ? 1 : 0, best: model === "best" ? 1 : 0 },
      });
  }
  clearCompleted() {
    this.commit({ ...this.state, jobs: this.state.jobs.filter((j) => j.status !== "done") });
  }
  retryStorage() {
    const jobs = this.state.jobs.map((j) =>
      j.status === "running" ? { ...j, status: "queued" as const } : j,
    );
    if (this.commit({ ...this.state, jobs })) this.pump();
  }
  private pump() {
    if (!this.started || this.active || this.state.paused || this.blocked) return;
    const job = this.state.jobs.find((j) => j.status === "queued");
    if (!job) return;
    if (
      !this.update(job.id, {
        status: "running",
        done: 0,
        error: undefined,
        modelCounts: { fast: 0, best: 0 },
        currentModel: undefined,
      })
    )
      return;
    const token = {};
    this.active = { id: job.id, token, interrupted: false };
    const valid = () =>
      !this.blocked &&
      !this.state.paused &&
      this.active?.token === token &&
      !this.active.interrupted &&
      this.state.jobs.some((j) => j.id === job.id && j.status === "running");
    const counts = { fast: 0, best: 0 };
    let completed = 0;
    const progress = (done: number, total: number, model?: UpscaleQuality) => {
      if (!valid()) return;
      if (model && done > completed) counts[model] += done - completed;
      completed = done;
      if (
        !this.update(job.id, { done, total, modelCounts: { ...counts }, currentModel: undefined })
      )
        throw new Error("Could not save upscaling queue");
    };
    const onModel = (model: UpscaleQuality) => {
      if (valid() && !this.update(job.id, { currentModel: model }))
        throw new Error("Could not save upscaling queue");
    };
    void Promise.resolve()
      .then(() => this.run(job, valid, progress, onModel))
      .then(() => {
        if (valid()) this.update(job.id, { status: "done", currentModel: undefined });
      })
      .catch((error) => {
        if (valid())
          this.update(job.id, {
            status: "failed",
            currentModel: undefined,
            error:
              error instanceof Error &&
              /^(Install the manga upscale model first|Downloaded chapter is no longer available|Manga source is no longer available|Page is too large to upscale|No chapter pages are available|Original page is no longer available|Saved page folder is no longer available|Could not save enhanced page|Existing enhanced image is invalid)$/.test(
                error.message,
              )
                ? error.message
                : "Upscaling failed",
          });
      })
      .finally(() => {
        if (this.active?.token !== token) return;
        this.active = null;
        const current = this.state.jobs.find((j) => j.id === job.id);
        if (current?.status === "running" && !this.blocked)
          this.update(job.id, { status: "queued" });
        this.pump();
      });
  }
}
