import { needsSegmentedUpscale } from "./strip-segments";
import { MANGA_UPSCALE_MODEL, MODEL_CACHE, PAGE_CACHE } from "./model";
import { gpuJobs, UpscaleDemand, type WorkPriority } from "./gpu-scheduler";
import { MangaWorkerClient } from "./worker-client";
import { notifyMangaPageCached } from "./events";
import {
  clearUpscaledPages,
  readUpscaledPage,
  storeUpscaledPage,
  upscaleCacheUsage,
  removeRetiredColorPages,
} from "./page-cache";

const worker = new MangaWorkerClient("fast");
const inFlight = new Map<string, { promise: Promise<Blob>; demand: UpscaleDemand }>();
let ready: Promise<void> | null = null;

function storage(): CacheStorage | null {
  try {
    return typeof caches === "undefined" ? null : caches;
  } catch {
    return null;
  }
}

function resetWorker() {
  worker.reset();
  inFlight.clear();
  ready = null;
}

let unloadTimer: number | null = null;
let active = false;
let backgroundJobs = 0;

export function retainMangaUpscaler(): () => void {
  backgroundJobs++;
  cancelUnload();
  return () => {
    backgroundJobs--;
    if (!active && backgroundJobs === 0) scheduleMangaUpscalerUnload();
  };
}

function cancelUnload() {
  if (unloadTimer === null) return;
  window.clearTimeout(unloadTimer);
  unloadTimer = null;
}

/** Cancels a pending idle unload while the reader is open. */
export function keepMangaUpscalerLoaded(): void {
  active = true;
  cancelUnload();
}

/** Frees the worker and its GPU model once the reader has been closed for a while.
 *  An in-flight page keeps it alive until that page finishes. */
export function scheduleMangaUpscalerUnload(delayMs = 7000): void {
  active = false;
  cancelUnload();
  unloadTimer = window.setTimeout(() => {
    unloadTimer = null;
    if (inFlight.size > 0 || backgroundJobs > 0) {
      scheduleMangaUpscalerUnload(delayMs);
      return;
    }
    resetWorker();
  }, delayMs);
}

export function isMangaUpscalerActive(): boolean {
  return active;
}

function sessionReady(): Promise<void> {
  if (ready) return ready;
  ready = (async () => {
    const cache = storage();
    if (!cache) throw new Error("Model storage is unavailable");
    const hit = await (await cache.open(MODEL_CACHE)).match(MANGA_UPSCALE_MODEL.url);
    if (!hit) throw new Error("The manga upscale model is not installed");
    const model = await hit.arrayBuffer();
    await worker.ensure(model, MANGA_UPSCALE_MODEL.url);
  })().catch((error) => {
    ready = null;
    throw error;
  });
  return ready;
}

/** Boots the worker while a page downloads so the first page does not pay for it. */
export function warmMangaUpscaler(): void {
  if (!storage()) return;
  if (!ready)
    void gpuJobs
      .run(
        () => sessionReady(),
        true,
        () => active,
      )
      .catch(() => {});
}

export type MangaUpscaleStatus = {
  installed: boolean;
  pages: number;
  bestPages: number;
  cacheBytes: number;
  provider: "webgpu" | "wasm" | null;
};

export function mangaUpscaleProvider(): "webgpu" | "wasm" | null {
  return worker.activeProvider;
}

function pageKey(key: string): string {
  // Cache keys must be absolute http(s) URLs, so pages are namespaced under a
  // fixed host instead of the page URL itself.
  return `https://harbor.local/manga-upscale/${MANGA_UPSCALE_MODEL.id}?page=${encodeURIComponent(key)}`;
}

export async function cachedMangaPage(key: string): Promise<Blob | null> {
  return readUpscaledPage(PAGE_CACHE, pageKey(key));
}

let retiredCleanup: Promise<void> | undefined;
function retireIllustrationModels(): Promise<void> {
  return (retiredCleanup ??= (async () => {
    const cache = storage();
    if (!cache) return;
    await cache.delete("harbor.manga.upscale.color.model.v1");
    await removeRetiredColorPages();
  })().catch(() => {
    retiredCleanup = undefined;
  }));
}
export async function mangaUpscaleStatus(): Promise<MangaUpscaleStatus> {
  const cache = storage();
  const provider = worker.activeProvider;
  if (!cache) return { installed: false, pages: 0, bestPages: 0, cacheBytes: 0, provider };
  try {
    await retireIllustrationModels();
    const model = await (await cache.open(MODEL_CACHE)).match(MANGA_UPSCALE_MODEL.url);
    const usage = await upscaleCacheUsage();
    return {
      installed: !!model,
      pages: usage.fast,
      bestPages: usage.best,
      cacheBytes: usage.bytes,
      provider,
    };
  } catch {
    return { installed: false, pages: 0, bestPages: 0, cacheBytes: 0, provider };
  }
}

function hex(buffer: ArrayBuffer): string {
  return [...new Uint8Array(buffer)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export async function downloadMangaModel(): Promise<void> {
  const cache = storage();
  if (!cache) throw new Error("Model storage is unavailable");
  const response = await fetch(MANGA_UPSCALE_MODEL.url, { cache: "no-store" });
  if (!response.ok) throw new Error(`Model download failed (${response.status})`);
  const bytes = await response.arrayBuffer();
  if (bytes.byteLength !== MANGA_UPSCALE_MODEL.bytes)
    throw new Error("Model download is incomplete");
  if (hex(await crypto.subtle.digest("SHA-256", bytes)) !== MANGA_UPSCALE_MODEL.sha256)
    throw new Error("Model checksum does not match");
  await (
    await cache.open(MODEL_CACHE)
  ).put(
    MANGA_UPSCALE_MODEL.url,
    new Response(bytes, { headers: { "content-type": "application/octet-stream" } }),
  );
}

export async function removeMangaModel(): Promise<void> {
  resetWorker();
  await storage()?.delete(MODEL_CACHE);
}

export async function clearMangaPages(): Promise<void> {
  inFlight.clear();
  await clearUpscaledPages();
}

/**
 * Returns a 2x PNG for a page. The original bitmap is consumed. Cached results
 * are keyed by a stable page identity, so revisiting a URL with a fresh token
 * still hits the cache.
 */
export async function upscaleMangaPage(
  key: string,
  bitmap: ImageBitmap,
  background: WorkPriority = false,
  valid = () => true,
): Promise<Blob> {
  if (needsSegmentedUpscale(bitmap.width, bitmap.height)) {
    bitmap.close();
    throw new Error("Oversized strip requires segmented upscaling");
  }
  const cacheKey = pageKey(key);
  const running = inFlight.get(cacheKey);
  if (running) {
    bitmap.close();
    running.demand.add(background, valid);
    gpuJobs.wake();
    return running.promise;
  }
  const demand = new UpscaleDemand(background, valid);
  let transferred = false;
  const task = (async () => {
    const hit = await readUpscaledPage(PAGE_CACHE, cacheKey);
    if (hit) {
      return hit;
    }
    const blob = await gpuJobs.run(
      async () => {
        if (!demand.valid()) throw new Error("Manga preload cancelled");
        await sessionReady();
        if (!demand.valid()) throw new Error("Manga preload cancelled");
        transferred = true;
        return worker.upscale(bitmap);
      },
      demand.background,
      demand.valid,
    );
    await storeUpscaledPage(PAGE_CACHE, cacheKey, blob);
    notifyMangaPageCached(key);
    return blob;
  })();
  inFlight.set(cacheKey, { promise: task, demand });
  try {
    return await task;
  } finally {
    if (!transferred) bitmap.close();
    if (inFlight.get(cacheKey)?.promise === task) inFlight.delete(cacheKey);
  }
}

/** WebGPU is the only path fast enough to keep up with reading; wasm is a fallback. */
export async function mangaUpscaleSupport(): Promise<{ worker: boolean; webgpu: boolean }> {
  const workerSupport =
    typeof Worker !== "undefined" &&
    typeof OffscreenCanvas !== "undefined" &&
    typeof createImageBitmap === "function";
  let webgpu = false;
  try {
    const gpu = (navigator as Navigator & { gpu?: { requestAdapter(): Promise<unknown> } }).gpu;
    webgpu = !!(gpu && (await gpu.requestAdapter()));
  } catch {
    webgpu = false;
  }
  return { worker: workerSupport, webgpu };
}
