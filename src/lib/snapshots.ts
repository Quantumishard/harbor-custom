import { LOCAL_STORAGE_CHARS } from "@/lib/storage-quota";
import { useSyncExternalStore } from "react";
import { setItemWithRecovery } from "./storage-recovery";
import {
  hydrateSavedFrames,
  savedFrame,
  savedFrameIds,
  storeSavedFrame,
  pruneSavedFrames,
  clearSavedFrames,
} from "./snapshot-store";

let snapVersion = 0;
const snapListeners = new Set<() => void>();

function bumpSnapVersion(): void {
  snapVersion += 1;
  for (const l of snapListeners) l();
}

export function useSnapshotVersion(): number {
  return useSyncExternalStore(
    (cb) => {
      snapListeners.add(cb);
      return () => snapListeners.delete(cb);
    },
    () => snapVersion,
    () => snapVersion,
  );
}

const PREFIX = "harbor.snap.";
const INDEX_KEY = "harbor.snap.index";
const RETENTION_KEY = "harbor.snap.retention";
const MAX_ENTRIES = 80;
// Frame sizes are counted in characters, as the store counts them. A quarter of the store, so frames
// never crowd out what the user made.
const MAX_TOTAL_CHARS = LOCAL_STORAGE_CHARS / 4;
// Room a frame save leaves free when the store had it before the save, the size storage recovery's
// boot probe asks for: enough for the next settings or layout write.
const HEADROOM_CHARS = 32 * 1024;
const HEADROOM_PROBE_KEY = "harbor.storage.probe";
const DEFAULT_RETENTION_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;

type IndexEntry = { id: string; t: number; aliases?: string[] };

function readIndex(): IndexEntry[] {
  try {
    const raw = localStorage.getItem(INDEX_KEY);
    if (!raw) return [];
    return (JSON.parse(raw) as IndexEntry[]).filter(
      (e) => typeof e?.id === "string" && Number.isFinite(e.t),
    );
  } catch {
    return [];
  }
}

function writeIndex(entries: IndexEntry[]): void {
  try {
    localStorage.setItem(INDEX_KEY, JSON.stringify(entries));
  } catch {
    /* noop */
  }
}

function retentionDays(): number {
  try {
    const raw = localStorage.getItem(RETENTION_KEY);
    if (raw !== null) {
      const n = Number(raw);
      if (Number.isFinite(n) && n >= 0) return Math.round(n);
    }
  } catch {
    /* noop */
  }
  return DEFAULT_RETENTION_DAYS;
}

function retentionMs(): number {
  return retentionDays() * DAY_MS;
}

function snapshotsDisabled(): boolean {
  return retentionDays() === 0;
}

function dropEntry(id: string): void {
  try {
    localStorage.removeItem(PREFIX + id);
  } catch {
    /* noop */
  }
}

function pruneExpired(index: IndexEntry[]): IndexEntry[] {
  const cutoff = Date.now() - retentionMs();
  const kept: IndexEntry[] = [];
  for (const e of index) {
    if (e.t < cutoff) {
      dropEntry(e.id);
    } else {
      kept.push(e);
    }
  }
  return kept;
}

function frameChars(id: string): number {
  try {
    return localStorage.getItem(PREFIX + id)?.length ?? 0;
  } catch {
    return 0;
  }
}

/** Storage recovery can delete frames to make room for other saves without updating this index. */
function liveIndex(sizes?: Map<string, number>): IndexEntry[] {
  return readIndex().filter((e) => {
    const size = frameChars(e.id);
    sizes?.set(e.id, size);
    return size > 0;
  });
}

function enforceCharBudget(index: IndexEntry[], sizes: Map<string, number>): IndexEntry[] {
  let total = 0;
  for (const e of index) total += sizes.get(e.id) ?? 0;
  while (total > MAX_TOTAL_CHARS && index.length > 1) {
    const evicted = index.shift();
    if (!evicted) break;
    total -= sizes.get(evicted.id) ?? 0;
    dropEntry(evicted.id);
  }
  return index;
}

/** Whether the store still takes HEADROOM_CHARS more. */
function hasHeadroom(): boolean {
  try {
    localStorage.setItem(HEADROOM_PROBE_KEY, "x".repeat(HEADROOM_CHARS));
    localStorage.removeItem(HEADROOM_PROBE_KEY);
    return true;
  } catch {
    return false;
  }
}

/** Drops the oldest frames, never the newest, until the room is back. */
function leaveHeadroom(index: IndexEntry[]): IndexEntry[] {
  while (index.length > 1 && !hasHeadroom()) {
    const evicted = index.shift();
    if (evicted) dropEntry(evicted.id);
  }
  return index;
}

let loadedSavedFrames = false;
function loadSavedFrames(): void {
  if (typeof indexedDB === "undefined" || loadedSavedFrames || snapshotsDisabled()) return;
  loadedSavedFrames = true;
  hydrateSavedFrames(() => {
    if (snapshotsDisabled()) clearSavedFrames();
    else pruneSavedFrames(Date.now() - retentionMs());
    bumpSnapVersion();
  });
  // Migrate existing captures before shared-cache eviction can remove them.
  for (const entry of readIndex()) {
    if (Date.now() - entry.t > retentionMs()) continue;
    try {
      const image = localStorage.getItem(PREFIX + entry.id);
      if (image) storeSavedFrame({ ...entry, image });
    } catch {
      /* The durable store remains available when localStorage is blocked. */
    }
  }
}

export function readSnapshot(id: string): string | null {
  if (snapshotsDisabled()) return null;
  loadSavedFrames();
  const durable = savedFrame(id);
  if (durable && Date.now() - durable.t <= retentionMs()) return durable.image;
  const index = readIndex();
  const entry = [...index].reverse().find((e) => e.id === id || e.aliases?.includes(id));
  if (!entry) return tryReadOrphan(id);
  if (Date.now() - entry.t > retentionMs()) {
    dropEntry(entry.id);
    writeIndex(index.filter((e) => e.id !== entry.id));
    return null;
  }
  try {
    const image = localStorage.getItem(PREFIX + entry.id);
    if (image) storeSavedFrame({ ...entry, image });
    return image;
  } catch {
    return null;
  }
}

function tryReadOrphan(id: string): string | null {
  try {
    const raw = localStorage.getItem(PREFIX + id);
    if (!raw) return null;
    const index = readIndex();
    if (!index.some((e) => e.id === id)) {
      index.push({ id, t: Date.now() });
      writeIndex(index);
    }
    return raw;
  } catch {
    return null;
  }
}

export function saveSnapshot(
  id: string,
  dataUrl: string,
  aliases: readonly string[] = [],
): boolean {
  if (snapshotsDisabled() || !id || !dataUrl) return false;
  loadSavedFrames();
  const distinctAliases = [...new Set(aliases.filter((alias) => alias && alias !== id))];
  const durableAvailable = typeof indexedDB !== "undefined";
  // Keep durable frames outside the shared, evictable WebView localStorage quota.
  if (durableAvailable) {
    storeSavedFrame({ id, image: dataUrl, t: Date.now(), aliases: distinctAliases });
    pruneSavedFrames(Date.now() - retentionMs());
    bumpSnapVersion();
  }
  const hadRoom = hasHeadroom();
  const sizes = new Map<string, number>();
  let index = liveIndex(sizes).filter((e) => e.id !== id);
  index = pruneExpired(index);
  index.push({
    id,
    t: Date.now(),
    ...(distinctAliases.length ? { aliases: distinctAliases } : {}),
  });
  while (index.length > MAX_ENTRIES) {
    const evicted = index.shift();
    if (evicted) dropEntry(evicted.id);
  }
  for (;;) {
    try {
      localStorage.setItem(PREFIX + id, dataUrl);
      break;
    } catch {
      if (index.length === 1) {
        if (!durableAvailable && setItemWithRecovery(PREFIX + id, dataUrl)) break;
        // Keep the old index so a failed replacement retains its aliases.
        return durableAvailable;
      }
      dropEntry(index.shift()!.id);
    }
  }
  sizes.set(id, dataUrl.length);
  index = enforceCharBudget(index, sizes);
  if (hadRoom) index = leaveHeadroom(index);
  writeIndex(index);
  bumpSnapVersion();
  return true;
}

export function setSnapshotRetentionDays(days: number): void {
  try {
    if (Number.isFinite(days) && days >= 0) {
      localStorage.setItem(RETENTION_KEY, String(Math.round(days)));
    } else {
      localStorage.removeItem(RETENTION_KEY);
    }
  } catch {
    /* noop */
  }
  if (snapshotsDisabled()) {
    clearAllSnapshots();
  } else {
    pruneExpiredSnapshots();
  }
}

export function pruneExpiredSnapshots(): void {
  pruneSavedFrames(Date.now() - retentionMs());
  const pruned = pruneExpired(readIndex());
  writeIndex(pruned);
}

export function clearAllSnapshots(): number {
  const durableIds = savedFrameIds();
  clearSavedFrames();
  bumpSnapVersion();
  const index = readIndex();
  for (const e of index) dropEntry(e.id);
  writeIndex([]);
  try {
    const orphans: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith(PREFIX) && k !== INDEX_KEY && k !== RETENTION_KEY) orphans.push(k);
    }
    for (const k of orphans) {
      try {
        localStorage.removeItem(k);
      } catch {
        /* noop */
      }
    }
    return new Set([
      ...durableIds,
      ...index.map((entry) => entry.id),
      ...orphans.map((key) => key.slice(PREFIX.length)),
    ]).size;
  } catch {
    return index.length;
  }
}

export function snapshotCount(): number {
  loadSavedFrames();
  return new Set([...savedFrameIds(), ...liveIndex().map((entry) => entry.id)]).size;
}

export function getSnapshotRetentionDays(): number {
  try {
    const raw = localStorage.getItem(RETENTION_KEY);
    const n = raw ? Number(raw) : NaN;
    if (Number.isFinite(n) && n > 0) return Math.round(n);
  } catch {
    /* noop */
  }
  return DEFAULT_RETENTION_DAYS;
}

const THUMB_WIDTH = 320;
const THUMB_QUALITY = 0.65;
const FULL_WIDTH = 1280;
const FULL_QUALITY = 0.9;

export function captureFrame(video: HTMLVideoElement, fullQuality = false): string | null {
  if (!video.videoWidth || !video.videoHeight) return null;
  try {
    const canvas = document.createElement("canvas");
    const targetW = fullQuality ? Math.min(FULL_WIDTH, video.videoWidth) : THUMB_WIDTH;
    const scale = targetW / video.videoWidth;
    canvas.width = targetW;
    canvas.height = Math.round(video.videoHeight * scale);
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/jpeg", fullQuality ? FULL_QUALITY : THUMB_QUALITY);
  } catch {
    return null;
  }
}

export async function captureMpvFrame(fullQuality = false): Promise<string | null> {
  const isTauri = "__TAURI__" in window || "__TAURI_INTERNALS__" in window;
  if (!isTauri) return null;
  try {
    const { invoke } = await import("@tauri-apps/api/core");
    const fullDataUrl = await invoke<string>("mpv_screenshot_data_url");
    if (!fullDataUrl) return null;
    return await downscaleDataUrl(
      fullDataUrl,
      fullQuality ? FULL_WIDTH : THUMB_WIDTH,
      fullQuality ? FULL_QUALITY : THUMB_QUALITY,
    );
  } catch (e) {
    console.warn("[snapshots] mpv frame capture failed", e);
    return null;
  }
}

async function downscaleDataUrl(
  dataUrl: string,
  targetW: number,
  quality: number,
): Promise<string | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      try {
        if (!img.naturalWidth || !img.naturalHeight) {
          resolve(null);
          return;
        }
        const canvas = document.createElement("canvas");
        const w = Math.min(targetW, img.naturalWidth);
        const scale = w / img.naturalWidth;
        canvas.width = w;
        canvas.height = Math.round(img.naturalHeight * scale);
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          resolve(null);
          return;
        }
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL("image/jpeg", quality));
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = dataUrl;
  });
}
