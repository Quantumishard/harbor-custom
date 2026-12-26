/** Serialize model preparation and inference across both quality modes.
 * Foreground requests overtake speculative work; running inference is atomic. */
type Job = {
  background: () => boolean;
  valid: () => boolean;
  start: () => Promise<void>;
  cancel: () => void;
};

export class ModelJobQueue {
  private running = false;
  private pending: Job[] = [];
  private paused = false;

  /** Visible work can interrupt a speculative color tile between GPU dispatches. */
  get hasForeground() {
    return this.pending.some((job) => job.valid() && !job.background());
  }

  get snapshot() {
    return {
      running: this.running,
      foreground: this.pending.filter((j) => !j.background()).length,
      background: this.pending.filter((j) => j.background()).length,
      paused: this.paused,
    };
  }

  setBackgroundPaused(paused: boolean) {
    this.paused = paused;
    this.wake();
  }

  run<T>(
    job: () => Promise<T>,
    background: boolean | (() => boolean) = false,
    valid = () => true,
  ): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      this.pending.push({
        background: typeof background === "function" ? background : () => background,
        valid,
        start: async () => {
          try {
            resolve(await job());
          } catch (error) {
            reject(error);
          }
        },
        cancel: () => reject(new Error("Manga preload cancelled")),
      });
      this.wake();
    });
  }

  wake() {
    this.pending = this.pending.filter((job) => {
      if (job.valid()) return true;
      job.cancel();
      return false;
    });
    // Keep only a bounded number of speculative bitmaps/requests. Visible work
    // can always enter, and duplicate requests can upgrade their priority.
    let background = 0;
    this.pending = this.pending.filter((job) => {
      if (!job.background() || ++background <= 6) return true;
      job.cancel();
      return false;
    });
    if (this.running) return;
    let index = this.pending.findIndex((job) => !job.background());
    if (index < 0 && !this.paused) index = 0;
    if (index < 0 || index >= this.pending.length) return;
    const [job] = this.pending.splice(index, 1);
    this.running = true;
    void job.start().finally(() => {
      this.running = false;
      this.wake();
    });
  }
}
