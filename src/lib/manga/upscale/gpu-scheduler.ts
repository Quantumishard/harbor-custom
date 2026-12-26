import { ModelJobQueue } from "./model-job-queue";

/** Both workers compete for the same physical GPU. Serialize model setup and
 * inference, retaining their separate models and persistent caches. */
export const gpuJobs = new ModelJobQueue();

export type WorkPriority = boolean | (() => boolean);
const visibleDemands = new Set<() => boolean>();
export function registerVisibleUpscaleDemand(pending: () => boolean): () => void {
  visibleDemands.add(pending);
  gpuJobs.wake();
  return () => {
    visibleDemands.delete(pending);
    gpuJobs.wake();
  };
}
export function hasVisibleUpscaleDemand(): boolean {
  return [...visibleDemands].some((pending) => pending());
}

/** Duplicate requests can promote a queued preload when its page becomes visible.
 * Cancellation belongs to the consumers, not just the first caller. */
export class UpscaleDemand {
  private consumers: { background: WorkPriority; valid: () => boolean }[] = [];
  constructor(background: WorkPriority, valid: () => boolean) {
    this.add(background, valid);
  }
  add(background: WorkPriority, valid: () => boolean) {
    this.consumers.push({ background, valid });
  }
  valid = () => this.consumers.some((c) => c.valid());
  background = () =>
    !this.consumers.some(
      (c) => c.valid() && !(typeof c.background === "function" ? c.background() : c.background),
    );
}

/** Use frame delivery as a rendering-pressure proxy. WebGPU does not expose
 * portable GPU utilization/VRAM telemetry. Hysteresis avoids rapid toggling. */
export class FramePressure {
  private slow = 0;
  private healthy = 0;
  private pressured = false;
  sample(ms: number): boolean {
    if (!Number.isFinite(ms) || ms <= 0) return this.pressured;
    if (ms > 34) {
      this.slow++;
      this.healthy = 0;
    } else {
      this.slow = Math.max(0, this.slow - 1);
      this.healthy++;
    }
    if (this.slow >= 4) this.pressured = true;
    if (this.healthy >= 30) this.pressured = false;
    return this.pressured;
  }
}

export function observeUpscalePressure(): () => void {
  const pressure = new FramePressure();
  let raf = 0,
    previous = 0,
    busy = false,
    scrollUntil = 0;
  const update = () =>
    gpuJobs.setBackgroundPaused(
      document.hidden || busy || hasVisibleUpscaleDemand() || performance.now() < scrollUntil,
    );
  const frame = (now: number) => {
    if (previous && !document.hidden) busy = pressure.sample(now - previous);
    previous = now;
    update();
    raf = requestAnimationFrame(frame);
  };
  const scroll = () => {
    scrollUntil = performance.now() + 350;
    update();
  };
  const visibility = () => {
    previous = 0;
    update();
  };
  document.addEventListener("visibilitychange", visibility);
  window.addEventListener("scroll", scroll, true);
  raf = requestAnimationFrame(frame);
  update();
  return () => {
    cancelAnimationFrame(raf);
    document.removeEventListener("visibilitychange", visibility);
    window.removeEventListener("scroll", scroll, true);
    gpuJobs.setBackgroundPaused(false);
  };
}
