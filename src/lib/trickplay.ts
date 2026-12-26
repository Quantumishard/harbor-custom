import { makeSafeTauriUnlisten } from "./tauri-unlisten";
import { previewWindow } from "./trickplay-policy";
import {
  getPlaybackBuffered,
  getPlaybackPosition,
  getSeekHovering,
  subscribeSeekHovering,
} from "./player/playback-clock";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { invoke } from "@tauri-apps/api/core";
import { useSyncExternalStore } from "react";

export type TrickplayState = { active: boolean; bufferedOnly: boolean };
const IDLE: TrickplayState = { active: false, bufferedOnly: false };
let state: TrickplayState = IDLE;
const listeners = new Set<() => void>();

export function setTrickplayState(next: TrickplayState): void {
  if (state.active === next.active && state.bufferedOnly === next.bufferedOnly) return;
  state = next;
  for (const l of listeners) l();
}

export function useTrickplayState(): TrickplayState {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => state,
    () => IDLE,
  );
}

const thumbCache = new Map<number, string>();
const thumbReceivedAt = new Map<number, number>();
const THUMB_CACHE_MAX_BYTES = 24 * 1024 * 1024;
let thumbCacheBytes = 0;
const thumbListeners = new Set<(bucket: number) => void>();
let session: string | null = null;
let generation = 0;
let lifecycle: Promise<void> = Promise.resolve();
let unlisten: UnlistenFn | null = null;
let prefetchAllowed = false;
let duration = 0;
let lastHover: number | null = null;

export function subscribeThumbnails(listener: (bucket: number) => void): () => void {
  thumbListeners.add(listener);
  return () => {
    thumbListeners.delete(listener);
  };
}

export function useThumbnailSession(): number {
  return useSyncExternalStore(
    subscribeThumbnails,
    () => generation,
    () => 0,
  );
}

function notifyThumbnail(bucket: number): void {
  for (const listener of thumbListeners) listener(bucket);
}

export function thumbCacheGet(bucket: number): string | undefined {
  return thumbCache.get(bucket);
}

export function thumbCacheReceivedAt(bucket: number): number | undefined {
  return thumbReceivedAt.get(bucket);
}

export function thumbCacheSet(bucket: number, dataUri: string): void {
  if (dataUri.length > THUMB_CACHE_MAX_BYTES) return;
  thumbCacheBytes -= thumbCache.get(bucket)?.length ?? 0;
  thumbCache.delete(bucket);
  thumbCache.set(bucket, dataUri);
  thumbReceivedAt.set(bucket, performance.now());
  thumbCacheBytes += dataUri.length;
  while (thumbCache.size > 512 || thumbCacheBytes > THUMB_CACHE_MAX_BYTES) {
    const oldest = thumbCache.keys().next().value!;
    thumbCacheBytes -= thumbCache.get(oldest)!.length;
    thumbCache.delete(oldest);
    thumbReceivedAt.delete(oldest);
  }
  notifyThumbnail(bucket);
}

export function thumbCacheNearest(bucket: number, maxDistance: number): string | undefined {
  const exact = thumbCache.get(bucket);
  if (exact) return exact;
  // Scan outward by distance; the first hit is the nearest cached frame.
  for (let d = 1; d <= maxDistance; d++) {
    const after = thumbCache.get(bucket + d);
    if (after) return after;
    const before = thumbCache.get(bucket - d);
    if (before) return before;
  }
  return undefined;
}

export function trickplaySetUrl(url: string, headers?: Record<string, string>): Promise<void> {
  const current = ++generation;
  clearRequests();
  session = null;
  prefetchAllowed = false;
  lastHover = null;
  thumbCache.clear();
  thumbReceivedAt.clear();
  thumbCacheBytes = 0;
  notifyThumbnail(-1);
  unlisten?.();
  unlisten = null;
  lifecycle = lifecycle
    .then(async () => {
      if (current !== generation) return;
      const stop = await listen<{ session: string; bucket: number; uri: string | null }>(
        "thumb-ready",
        ({ payload }) => {
          if (current !== generation || payload.session !== session) return;
          if (payload.uri) thumbCacheSet(payload.bucket, payload.uri);
          else notifyThumbnail(payload.bucket);
        },
      );
      if (current !== generation) {
        makeSafeTauriUnlisten(stop)();
        return;
      }
      unlisten = makeSafeTauriUnlisten(stop);
      const id = await invoke<string>("thumbs_set_url", { url, headers: headers ?? {} });
      if (current === generation) session = id;
    })
    .catch(() => {});
  return lifecycle;
}

export async function trickplaySpawnEager(): Promise<void> {
  const current = generation;
  await lifecycle;
  if (current !== generation || !session) return;
  try {
    await invoke("thumbs_spawn_eager");
  } catch {}
}

export async function trickplayGet(timeSec: number): Promise<string | null> {
  const current = generation;
  await lifecycle;
  if (current !== generation || !session) return null;
  try {
    const result = await invoke<string | null>("thumbs_get", { timeSec, session });
    if (current !== generation) return null;
    if (result) thumbCacheSet(Math.round(timeSec / 2), result);
    return result;
  } catch {
    return null;
  }
}

const REQUEST_TIMEOUT_MS = 8000;
const MAX_REQUEST_ATTEMPTS = 3;
/** Extra seconds of buffer the seek bar and the jump grid treat as reachable. */
export const BUFFER_PAD_SEC = 4;
let requestQueue: number[] = [];
let requestBucket: number | null = null;
let requestStop: (() => void) | null = null;
let requestTimer: ReturnType<typeof setTimeout> | null = null;
let seekWatchStop: (() => void) | null = null;
let requestAttempts = new Map<number, number>();
// A seek-bar hover can pause an in-flight grid request; refund that pause once per bucket so a dead target still hits the cap.
let requestRefunded = new Set<number>();

function stopActiveRequest(): void {
  requestStop?.();
  requestStop = null;
  if (requestTimer != null) clearTimeout(requestTimer);
  requestTimer = null;
  requestBucket = null;
}

function stopSeekWatch(): void {
  seekWatchStop?.();
  seekWatchStop = null;
}

function clearRequests(): void {
  requestQueue = [];
  requestAttempts.clear();
  requestRefunded.clear();
  stopActiveRequest();
  stopSeekWatch();
}

/** Stops queued jump-grid requests (for example when the grid closes). */
export function trickplayCancelRequests(): void {
  clearRequests();
}

// thumbs_get serves one target at a time, so the seek bar's live preview and the
// grid's queue keep replacing each other. While the bar is hovered it owns the
// call: the grid parks its in-flight bucket at the front of the queue and
// resumes once the hover ends.
function pauseForSeekHover(): void {
  if (requestBucket == null) return;
  const attempts = requestAttempts.get(requestBucket);
  if (attempts != null && !requestRefunded.has(requestBucket)) {
    requestAttempts.set(requestBucket, Math.max(0, attempts - 1));
    requestRefunded.add(requestBucket);
  }
  requestQueue.unshift(requestBucket);
  stopActiveRequest();
}

/** Wakes the queue when the seek bar's hover ends; sleeps while it owns thumbs_get. */
function ensureSeekWatch(): void {
  if (seekWatchStop) return;
  seekWatchStop = subscribeSeekHovering(() => {
    if (getSeekHovering()) pauseForSeekHover();
    else pumpRequests();
  });
}

// thumbs_get serves only the latest target, so a burst would drop its own
// requests. Fetch them one at a time, waiting for each frame before the next.
function pumpRequests(): void {
  while (requestBucket == null && requestQueue.length > 0) {
    if (getSeekHovering()) {
      ensureSeekWatch();
      return;
    }
    const bucket = requestQueue.shift()!;
    if (thumbCacheGet(bucket) !== undefined) {
      requestAttempts.delete(bucket);
      continue;
    }
    const attempts = (requestAttempts.get(bucket) ?? 0) + 1;
    if (attempts > MAX_REQUEST_ATTEMPTS) {
      requestAttempts.delete(bucket);
      requestRefunded.delete(bucket);
      continue;
    }
    requestAttempts.set(bucket, attempts);
    requestBucket = bucket;
    const started = generation;
    const finish = (requeueMissing: boolean) => {
      const active = requestBucket;
      stopActiveRequest();
      if (started !== generation) {
        requestQueue = [];
        requestAttempts.clear();
        stopSeekWatch();
        return;
      }
      const missing = requeueMissing && active != null && thumbCacheGet(active) === undefined;
      if (missing) {
        requestQueue.unshift(active);
      } else if (active != null) {
        requestAttempts.delete(active);
        requestRefunded.delete(active);
      }
      if (requestQueue.length === 0 && requestBucket == null) stopSeekWatch();
      pumpRequests();
    };
    requestStop = subscribeThumbnails((ready) => {
      if (ready < 0 || ready === bucket) finish(false);
    });
    requestTimer = setTimeout(() => finish(true), REQUEST_TIMEOUT_MS);
    ensureSeekWatch();
    void trickplayGet(bucket * 2);
    return;
  }
  if (requestBucket == null) stopSeekWatch();
}

/** Asks for several frames (the jump grid) without letting each request cancel the previous one. */
export function trickplayRequestFrames(timesSec: number[]): void {
  for (const time of timesSec) {
    // A torrent can only render frames inside its buffered window, and fetching
    // past it would download pieces nothing is watching; the seek bar draws the
    // same line.
    if (
      state.bufferedOnly &&
      time > getPlaybackPosition() + Math.max(0, getPlaybackBuffered() - BUFFER_PAD_SEC)
    ) {
      continue;
    }
    const bucket = Math.round(time / 2);
    if (thumbCacheGet(bucket) === undefined && !requestQueue.includes(bucket)) {
      requestQueue.push(bucket);
    }
  }
  pumpRequests();
}

export async function trickplayWarm(
  position: number,
  durationSec: number,
  allowed: boolean,
): Promise<void> {
  prefetchAllowed = allowed;
  duration = durationSec;
  if (!session) return;
  const times = allowed ? previewWindow(Math.floor(position / 10) * 10, durationSec, 1, 10) : [];
  try {
    await invoke("thumbs_prefetch", { session, times, durationSec });
  } catch {}
}

export async function trickplayPrefetchHover(time: number): Promise<void> {
  const direction = lastHover !== null && time < lastHover ? -1 : 1;
  lastHover = time;
  if (!prefetchAllowed || !session) return;
  try {
    await invoke("thumbs_prefetch", { session, times: previewWindow(time, duration, direction) });
  } catch {}
}

/** Asks for set frames (the 0-9 jump points); they render ahead of the warm-up window while warm-up is allowed. */
export async function trickplayPin(times: number[]): Promise<void> {
  const current = generation;
  await lifecycle;
  if (current !== generation || !session) return;
  try {
    await invoke("thumbs_pin", { session, times });
  } catch {}
}

export function trickplayStop(): Promise<void> {
  ++generation;
  clearRequests();
  session = null;
  prefetchAllowed = false;
  thumbCache.clear();
  thumbReceivedAt.clear();
  thumbCacheBytes = 0;
  notifyThumbnail(-1);
  unlisten?.();
  unlisten = null;
  lifecycle = lifecycle.then(async () => {
    try {
      await invoke("thumbs_stop");
    } catch {}
  });
  return lifecycle;
}
