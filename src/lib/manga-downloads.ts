import { useEffect, useState, useSyncExternalStore } from "react";
import { durableRemoveItem, durableSetItem } from "@/lib/durable-store";
import { chapterPages } from "@/lib/manga/api";
import { isSuwayomiServerUrl } from "@/lib/manga/sources/suwayomi/auth-registry";
import { pageHeadersFor } from "./manga/plugins/adapter";
import { getDownloadUpscalePolicy } from "./manga/upscale/download-policy";
import type { EnhancedPage } from "./manga/upscale/export-page";
import {
  downloadIdentity,
  retryPage,
  validateRaster,
  pageDigest,
  pageSourceKey,
} from "./manga/download-integrity";

export type MangaDownloadStatus = "idle" | "downloading" | "paused" | "done" | "error";

export type MangaDownloadRec = {
  status: MangaDownloadStatus;
  done: number;
  total: number;
  files: string[];
  /** Grouping/display context for in-progress chapters (persisted meta only exists once a chapter finishes). */
  mangaId?: string;
  title?: string;
  cover?: string;
  chapter?: string | null;
  num?: number;
};

export type MangaDownloadBatchStatus = "idle" | "downloading" | "paused" | "done" | "error";

export type MangaDownloadBatchRec = {
  status: MangaDownloadBatchStatus;
  done: number;
  total: number;
  failed: number;
};

export type MangaDownloadInfo = {
  title?: string;
  cover?: string;
  chapter?: string | null;
};

type PageFingerprint = { source: string; digest: string };

type MangaDownloadMetaRec = {
  pageFingerprints?: (PageFingerprint | null)[];
  mangaId: string;
  title?: string;
  cover?: string;
  chapter?: string | null;
  at: number;
};

/* Persisted record of a download that is still in progress (or was interrupted
   by a restart). Lets a later run resume the chapter instead of treating its
   partial files as a complete download or re-fetching everything. */
type MangaDownloadProg = {
  mangaId: string;
  title?: string;
  cover?: string;
  chapter?: string | null;
  total: number;
  done: number;
  at: number;
};

export type MangaDownloadChapterItem = {
  chapterId: string;
  label: string;
  chapterRaw: string | null | undefined;
  pages: number;
  files: string[];
  num: number;
  rec?: MangaDownloadRec;
};

export type MangaDownloadGroup = {
  key: string;
  title: string;
  cover?: string;
  chapters: MangaDownloadChapterItem[];
};

const MANIFEST_KEY = "harbor.manga.downloads.v1";
const META_KEY = "harbor.manga.downloads.meta.v1";
const DIR_KEY = "harbor.manga.downloads.dir.v1";
const PROG_KEY = "harbor.manga.downloads.prog.v1";
const runtime = new Map<string, MangaDownloadRec>();
const IDLE_DOWNLOAD: MangaDownloadRec = { status: "idle", done: 0, total: 0, files: [] };
// A grid asks about dozens of chapters in one render. Share the storage
// read only for that turn, without indexing every browsed chapter forever.
let statusSnapshot:
  | {
      files: ReturnType<typeof readManifest>;
      partial: ReturnType<typeof readProg>;
    }
  | undefined;

function clearStatusSnapshot() {
  statusSnapshot = undefined;
}
const batchRuntime = new Map<string, MangaDownloadBatchRec>();
const listeners = new Set<(changed?: string) => void>();
const individualPageListeners = new Set<() => void>();
export function notifyIndividualPageDownloads(): void {
  for (const listener of individualPageListeners) listener();
}
export function subscribeIndividualPageDownloads(listener: () => void): () => void {
  individualPageListeners.add(listener);
  return () => {
    individualPageListeners.delete(listener);
  };
}

type BatchControl = {
  paused: boolean;
  currentChapterId?: string;
  waiters: Set<() => void>;
  promise?: Promise<void>;
};

const batchControls = new Map<string, BatchControl>();

type ChapterGate = {
  paused: boolean;
  waiters: Set<() => void>;
};

const chapterControllers = new Map<string, AbortController>();
const chapterGates = new Map<string, ChapterGate>();
const chapterJobs = new Map<string, Promise<boolean>>();

function chapterGate(chapterId: string): ChapterGate {
  let gate = chapterGates.get(chapterId);
  if (!gate) {
    gate = { paused: false, waiters: new Set() };
    chapterGates.set(chapterId, gate);
  }
  return gate;
}

/** Resolves when a chapter is neither batch-paused nor self-paused; rejects if cancelled. */
function waitForResume(chapterId: string, batchControl?: BatchControl): Promise<void> {
  const gate = chapterGate(chapterId);
  const controller = chapterControllers.get(chapterId);
  const signal = controller?.signal;
  const batchWaiters = batchControl?.waiters;
  return new Promise<void>((resolve, reject) => {
    const onAbort = () => {
      cleanup();
      reject(new DOMException("aborted", "AbortError"));
    };
    const proceed = () => {
      // One pause can be released while the other remains active.
      if (batchControl?.paused || gate.paused) {
        if (batchControl?.paused) batchWaiters?.add(proceed);
        if (gate.paused) gate.waiters.add(proceed);
        return;
      }
      cleanup();
      resolve();
    };
    const cleanup = () => {
      signal?.removeEventListener("abort", onAbort);
      batchWaiters?.delete(proceed);
      gate.waiters.delete(proceed);
    };
    if (signal?.aborted) return onAbort();
    if (batchControl?.paused || gate.paused) {
      batchWaiters?.add(proceed);
      gate.waiters.add(proceed);
      signal?.addEventListener("abort", onAbort, { once: true });
    } else {
      proceed();
    }
  });
}

function notify(changed?: string): void {
  for (const l of listeners) l(changed);
}

export function subscribeMangaDownloads(cb: (changed?: string) => void): () => void {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}

function readManifest(): Record<string, string[]> {
  try {
    return JSON.parse(localStorage.getItem(MANIFEST_KEY) || "{}") || {};
  } catch {
    return {};
  }
}

function writeManifest(m: Record<string, string[]>): boolean {
  try {
    durableSetItem(MANIFEST_KEY, JSON.stringify(m));
    clearStatusSnapshot();
    return true;
  } catch {
    return false;
  }
}

function readMeta(): Record<string, MangaDownloadMetaRec> {
  try {
    return JSON.parse(localStorage.getItem(META_KEY) || "{}") || {};
  } catch {
    return {};
  }
}

function writeMeta(m: Record<string, MangaDownloadMetaRec>): boolean {
  try {
    durableSetItem(META_KEY, JSON.stringify(m));
    return true;
  } catch {
    return false;
  }
}

/* Serialize read-modify-write access to the manifest + meta so concurrent
   downloads cannot lose each other's updates. Each mutation runs through a
   single promise chain, so any number of overlapping downloads persist. */
let manifestMutex: Promise<void> = Promise.resolve();
function mutateManifest(fn: (m: Record<string, string[]>) => void): Promise<void> {
  const next = manifestMutex.then(() => {
    const m = readManifest();
    fn(m);
    if (!writeManifest(m))
      throw new Error("Manga download could not be saved to the offline library");
  });
  manifestMutex = next.catch(() => {});
  return next;
}
function mutateMeta(fn: (m: Record<string, MangaDownloadMetaRec>) => void): Promise<void> {
  const next = manifestMutex.then(() => {
    const m = readMeta();
    fn(m);
    if (!writeMeta(m)) throw new Error("Manga download metadata could not be saved");
  });
  manifestMutex = next.catch(() => {});
  return next;
}

function readProg(): Record<string, MangaDownloadProg> {
  try {
    return JSON.parse(localStorage.getItem(PROG_KEY) || "{}") || {};
  } catch {
    return {};
  }
}

function writeProg(p: Record<string, MangaDownloadProg>): void {
  try {
    localStorage.setItem(PROG_KEY, JSON.stringify(p));
    clearStatusSnapshot();
  } catch {
    throw new Error("Manga download progress could not be saved");
  }
}

function mutateProg(fn: (p: Record<string, MangaDownloadProg>) => void): Promise<void> {
  const next = manifestMutex.then(() => {
    const p = readProg();
    fn(p);
    writeProg(p);
  });
  manifestMutex = next.catch(() => {});
  return next;
}

/* Recovers a chapter id from its on-disk folder name (`safeName` output).
   Only reversible when the id is a ~-separated run of digits (the shape the
   numeric sources produce); anything else is ambiguous after sanitising, so
   it returns null and the chapter is skipped rather than mis-registered. */
function reverseSafeId(folder: string): string | null {
  if (!/^\d+(?:_\d+)+$/.test(folder)) return null;
  return folder.replace(/_/g, "~");
}

function naturalPageCompare(a: string, b: string): number {
  return a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" });
}

/* Scans the download directory and registers any on-disk chapter that is not
   yet in the manifest, so manga that were previously downloaded (before the
   manifest recorded them) show up in the Downloads view. Returns how many
   chapters were imported. */
export async function importMangaDownloadsFromDisk(): Promise<number> {
  const { join } = await import("@tauri-apps/api/path");
  const { readDir } = await import("@tauri-apps/plugin-fs");
  const base = getMangaDownloadDir() || (await defaultMangaDownloadDir());
  const mangas = await readDir(base).catch(() => []);
  let imported = 0;

  const malformed = Object.entries(readManifest()).filter(
    ([, files]) => !Array.isArray(files) || files.some((f) => typeof f !== "string"),
  );
  if (malformed.length) {
    await mutateManifest((m) => {
      for (const [chapterId] of malformed) delete m[chapterId];
    });
    await mutateMeta((m) => {
      for (const [chapterId] of malformed) delete m[chapterId];
    });
    notify();
  }

  for (const manga of mangas) {
    if (!manga.isDirectory) continue;
    const mangaPath = await join(base, manga.name);
    const chapterDirs = await readDir(mangaPath).catch(() => []);
    for (const chapter of chapterDirs) {
      if (!chapter.isDirectory) continue;
      const chapterId = reverseSafeId(chapter.name);
      if (!chapterId) continue;
      if (readManifest()[chapterId] || readProg()[chapterId]) continue;
      const chapterPath = await join(mangaPath, chapter.name);
      const pages = await readDir(chapterPath).catch(() => []);
      const pageNames = pages
        .filter((p) => p.isFile && /\.(jpe?g|png|webp|gif|avif)$/i.test(p.name))
        .map((p) => p.name)
        .sort((a, b) => naturalPageCompare(a, b));
      if (!pageNames.length) continue;
      const files = await Promise.all(pageNames.map((name) => join(chapterPath, name)));
      const segments = chapterId.split("~");
      const mangaId = segments.slice(0, 2).join("~");
      await mutateManifest((m) => {
        m[chapterId] = files;
      });
      await mutateMeta((m) => {
        m[chapterId] = { mangaId, chapter: segments[2] ?? null, at: Date.now() };
      });
      notify(chapterId);
      imported += 1;
    }
  }
  return imported;
}

/* Persists the real title and cover for every tracked chapter of a given
   manga, so an imported group (which only knows its id) shows a readable name
   and poster. The detail page calls this once it resolves them. */
export async function setMangaDetails(
  mangaId: string,
  title: string,
  cover?: string,
): Promise<void> {
  if (!mangaId) return;
  await mutateMeta((m) => {
    for (const [chapterId, rec] of Object.entries(m)) {
      if (rec.mangaId !== mangaId) continue;
      const next = { ...rec };
      let changed = false;
      if (title && rec.title !== title) {
        next.title = title;
        changed = true;
      }
      if (cover && rec.cover !== cover) {
        next.cover = cover;
        changed = true;
      }
      if (changed) m[chapterId] = next;
    }
  });
  notify();
}

export function getMangaDownloadDir(): string {
  try {
    return localStorage.getItem(DIR_KEY) || "";
  } catch {
    return "";
  }
}

export function setMangaDownloadDir(dir: string): void {
  try {
    if (dir) durableSetItem(DIR_KEY, dir);
    else durableRemoveItem(DIR_KEY);
  } catch {
    return;
  }
  notify();
}

export async function defaultMangaDownloadDir(): Promise<string> {
  const { appDataDir, join } = await import("@tauri-apps/api/path");
  return join(await appDataDir(), "manga-downloads");
}

export function useMangaDownloadDir(): string {
  const [dir, setDir] = useState(getMangaDownloadDir);
  useEffect(() => subscribeMangaDownloads(() => setDir(getMangaDownloadDir())), []);
  return dir;
}

function prettySlug(s: string): string {
  return s.replace(/_+/g, " ").trim() || "Manga";
}

export function listMangaDownloadGroups(): MangaDownloadGroup[] {
  const manifest = readManifest();
  const meta = readMeta();
  const groups = new Map<string, MangaDownloadGroup>();
  const partial = readProg();
  for (const [chapterId, files] of Object.entries(manifest)) {
    if (partial[chapterId]) continue;
    if (!Array.isArray(files) || files.length === 0) continue;
    if (typeof files[0] !== "string") continue;
    const m = meta[chapterId];
    const parts = files[0].split(/[\\/]/).filter(Boolean);
    const mangaSlug = parts.length >= 3 ? parts[parts.length - 3] : "manga";
    const chapterSlug = parts.length >= 2 ? parts[parts.length - 2] : chapterId;
    const key = m?.mangaId ?? mangaSlug;
    const label = m
      ? m.chapter == null
        ? "Oneshot"
        : `Chapter ${m.chapter}`
      : prettySlug(chapterSlug);
    const num = m?.chapter != null ? parseFloat(m.chapter) : NaN;
    let group = groups.get(key);
    if (!group) {
      group = { key, title: m?.title || prettySlug(mangaSlug), cover: m?.cover, chapters: [] };
      groups.set(key, group);
    }
    if (!group.cover && m?.cover) group.cover = m.cover;
    if (m?.title && group.title === prettySlug(mangaSlug)) group.title = m.title;
    group.chapters.push({
      chapterId,
      label,
      chapterRaw: m ? m.chapter : undefined,
      pages: files.length,
      files,
      num,
    });
  }
  const out = [...groups.values()];
  for (const g of out) {
    g.chapters.sort((a, b) => {
      const an = Number.isFinite(a.num) ? a.num : Infinity;
      const bn = Number.isFinite(b.num) ? b.num : Infinity;
      return an - bn || a.label.localeCompare(b.label);
    });
  }
  out.sort((a, b) => a.title.localeCompare(b.title));
  return out;
}

export function listActiveMangaDownloadGroups(): MangaDownloadGroup[] {
  // Include persisted interrupted downloads even before a retry has been started.
  for (const chapterId of Object.keys(readProg())) recOf(chapterId);
  const groups = new Map<string, MangaDownloadGroup>();
  for (const [chapterId, rec] of runtime) {
    if (rec.status !== "downloading" && rec.status !== "paused" && rec.status !== "error") continue;
    const key = rec.mangaId ?? "in-progress";
    const label = rec.chapter == null ? "Oneshot" : `Chapter ${rec.chapter}`;
    let group = groups.get(key);
    if (!group) {
      group = {
        key,
        title: rec.title || prettySlug(key),
        cover: rec.cover,
        chapters: [],
      };
      groups.set(key, group);
    }
    group.chapters.push({
      chapterId,
      label,
      chapterRaw: rec.chapter,
      pages: rec.done,
      files: rec.files,
      num: Number.isFinite(rec.num) ? rec.num! : NaN,
      rec,
    });
  }
  const out = [...groups.values()];
  for (const g of out) {
    g.chapters.sort((a, b) => {
      const an = Number.isFinite(a.num) ? a.num : Infinity;
      const bn = Number.isFinite(b.num) ? b.num : Infinity;
      return an - bn;
    });
  }
  out.sort((a, b) => a.title.localeCompare(b.title));
  return out;
}

/* After a restart, resumes any downloads that were interrupted so they finish
   instead of vanishing. Runs once (from a mount effect); each chapter's worker
   reuses the pages it already wrote (see downloadChapterWithControl) and only
   fetches the rest. */
let hydrationStarted = false;
export function hydrateDownloadProgress(): void {
  if (hydrationStarted) return;
  hydrationStarted = true;
  const prog = readProg();
  void (async () => {
    for (const [chapterId, p] of Object.entries(prog)) {
      if (readManifest()[chapterId] == null || !readProg()[chapterId]) continue;
      await downloadChapter(p.mangaId, chapterId, {
        title: p.title,
        cover: p.cover,
        chapter: p.chapter ?? null,
      });
    }
  })();
  notify();
}

function mergeDownloadGroups(): MangaDownloadGroup[] {
  const active = new Map(listActiveMangaDownloadGroups().map((g) => [g.key, g]));
  const merged = [...active.values()];
  const seen = new Set(merged.map((g) => g.key));
  for (const g of listMangaDownloadGroups()) {
    if (seen.has(g.key)) {
      const m = active.get(g.key)!;
      m.title = m.title || g.title;
      m.cover = m.cover || g.cover;
      m.chapters = [...g.chapters, ...m.chapters];
    } else {
      merged.push(g);
      seen.add(g.key);
    }
  }
  for (const g of merged) {
    g.chapters.sort((a, b) => {
      const an = Number.isFinite(a.num) ? a.num : Infinity;
      const bn = Number.isFinite(b.num) ? b.num : Infinity;
      return an - bn || a.label.localeCompare(b.label);
    });
  }
  merged.sort((a, b) => a.title.localeCompare(b.title));
  return merged;
}

export function useMangaDownloadGroups(): MangaDownloadGroup[] {
  const [groups, setGroups] = useState<MangaDownloadGroup[]>(mergeDownloadGroups);
  useEffect(() => subscribeMangaDownloads(() => setGroups(mergeDownloadGroups())), []);
  return groups;
}

export function useMangaDownloadsCount(): number {
  const compute = () => Object.keys(readManifest()).filter((id) => !readProg()[id]).length;
  const [count, setCount] = useState(compute);
  useEffect(() => subscribeMangaDownloads(() => setCount(compute())), []);
  return count;
}

function recOf(chapterId: string): MangaDownloadRec {
  const existing = runtime.get(chapterId);
  if (existing) return existing;
  if (!statusSnapshot) {
    statusSnapshot = { files: readManifest(), partial: readProg() };
    queueMicrotask(clearStatusSnapshot);
  }
  const files = statusSnapshot.files[chapterId];
  const partial = statusSnapshot.partial[chapterId];
  if (!partial && !files?.length) return IDLE_DOWNLOAD;
  const rec: MangaDownloadRec = partial
    ? {
        ...partial,
        status: "error",
        done: Math.min(partial.done, files?.length ?? 0),
        files: files ?? [],
      }
    : { status: "done", done: files.length, total: files.length, files };
  runtime.set(chapterId, rec);
  return rec;
}

export function mangaDownloadStatus(chapterId: string): MangaDownloadRec {
  return recOf(chapterId);
}

function batchRecOf(mangaId: string): MangaDownloadBatchRec {
  return batchRuntime.get(mangaId) ?? { status: "idle", done: 0, total: 0, failed: 0 };
}

function setBatchRec(mangaId: string, patch: Partial<MangaDownloadBatchRec>): void {
  batchRuntime.set(mangaId, { ...batchRecOf(mangaId), ...patch });
  notify(`batch:${mangaId}`);
}

export function mangaDownloadBatchStatus(mangaId: string): MangaDownloadBatchRec {
  return batchRecOf(mangaId);
}

function setChapterPaused(chapterId: string | undefined, paused: boolean): void {
  if (!chapterId) return;
  const rec = recOf(chapterId);
  if (paused && rec.status === "downloading") {
    runtime.set(chapterId, { ...rec, status: "paused" });
    notify(chapterId);
  } else if (!paused && rec.status === "paused") {
    runtime.set(chapterId, { ...rec, status: "downloading" });
    notify(chapterId);
  }
}

export function pauseMangaDownloadBatch(mangaId: string): void {
  const control = batchControls.get(mangaId);
  if (!control || batchRecOf(mangaId).status !== "downloading") return;
  control.paused = true;
  setChapterPaused(control.currentChapterId, true);
  setBatchRec(mangaId, { status: "paused" });
}

export function resumeMangaDownloadBatch(mangaId: string): void {
  const control = batchControls.get(mangaId);
  if (!control || batchRecOf(mangaId).status !== "paused") return;
  control.paused = false;
  setChapterPaused(control.currentChapterId, false);
  setBatchRec(mangaId, { status: "downloading" });
  for (const resolve of control.waiters) resolve();
  control.waiters.clear();
}

function waitForBatch(control?: BatchControl): Promise<void> {
  if (!control?.paused) return Promise.resolve();
  return new Promise((resolve) => control.waiters.add(resolve));
}

export function pauseChapterDownload(chapterId: string): void {
  const rec = recOf(chapterId);
  if (rec.status !== "downloading") return;
  chapterGate(chapterId).paused = true;
  runtime.set(chapterId, { ...rec, status: "paused" });
  notify(chapterId);
}

export function resumeChapterDownload(chapterId: string): void {
  const rec = recOf(chapterId);
  if (rec.status !== "paused") return;
  const gate = chapterGate(chapterId);
  gate.paused = false;
  runtime.set(chapterId, { ...rec, status: "downloading" });
  for (const resolve of gate.waiters) resolve();
  gate.waiters.clear();
  notify(chapterId);
}

export async function downloadedPages(chapterId: string): Promise<string[] | null> {
  const files = readManifest()[chapterId];
  if (!files?.length || readProg()[chapterId]) return null;
  const { convertFileSrc } = await import("@tauri-apps/api/core");
  const { readFile } = await import("@tauri-apps/plugin-fs");
  const meta = readMeta()[chapterId];
  const present: boolean[] = Array(files.length).fill(false);
  // Overlap native file reads and hashing with a small, bounded worker pool.
  // Legacy images can require expensive full decoding: keep those serialized.
  const concurrency = meta?.pageFingerprints?.length === files.length ? 3 : 1;
  let next = 0;
  const worker = async () => {
    while (next < files.length) {
      const i = next++;
      const bytes = await readFile(files[i]).catch(() => null);
      const fingerprint = meta?.pageFingerprints?.[i];
      present[i] = Boolean(
        bytes &&
        (fingerprint
          ? (await pageDigest(bytes)) === fingerprint.digest
          : await validateRaster(bytes)),
      );
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, files.length) }, worker));
  // Keep the manifest so a repair can reuse every surviving page without
  // exposing a shifted or incomplete list to the reader.
  if (!present.every(Boolean)) {
    // Do not resurrect a chapter deleted or changed during validation.
    if (
      chapterJobs.has(chapterId) ||
      JSON.stringify(readManifest()[chapterId]) !== JSON.stringify(files)
    )
      return null;
    await mutateProg((p) => {
      p[chapterId] = {
        mangaId: meta?.mangaId ?? chapterId,
        title: meta?.title,
        cover: meta?.cover,
        chapter: meta?.chapter,
        total: files.length,
        done: present.filter(Boolean).length,
        at: Date.now(),
      };
    });
    runtime.delete(chapterId);
    notify(chapterId);
    // Keep offline failures repairable; when online, repair in the background.
    if (meta?.mangaId && (typeof navigator === "undefined" || navigator.onLine))
      void downloadChapter(meta.mangaId, chapterId, meta);
    return null;
  }
  if (
    chapterJobs.has(chapterId) ||
    readProg()[chapterId] ||
    JSON.stringify(readManifest()[chapterId]) !== JSON.stringify(files)
  )
    return null;
  return files.map((f) => convertFileSrc(f));
}

function safeName(s: string): string {
  const cleaned = s
    .trim()
    .replace(/[^\p{L}\p{N}._-]+/gu, "_")
    .replace(/^[._-]+|[._-]+$/g, "");
  return cleaned.slice(0, 80) || "item";
}

/** Folder name for a manga: the sanitized title when meaningful, otherwise the id. */
function mangaDirName(title: string | undefined, mangaId: string): string {
  const slug = safeName(title ?? "");
  return slug === "item" ? safeName(mangaId) : slug;
}

function chapterDirName(info: MangaDownloadInfo | undefined, chapterId: string): string {
  const n = info?.chapter ? String(info.chapter).trim() : "";
  return n ? `Chapter ${safeName(n)}` : safeName(chapterId);
}

function extOf(url: string): string {
  const m = url.split("?")[0].match(/\.(jpe?g|png|webp|gif|avif)$/i);
  return m ? m[1].toLowerCase() : "jpg";
}

const IMG_HEADERS = {
  "User-Agent":
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36",
};

function downloadChapterWithControl(
  mangaId: string,
  chapterId: string,
  info?: MangaDownloadInfo,
  batchControl?: BatchControl,
): Promise<boolean> {
  const running = chapterJobs.get(chapterId);
  if (running) return running;
  if (recOf(chapterId).status === "done") return Promise.resolve(true);
  const controller = new AbortController();
  chapterControllers.set(chapterId, controller);
  const job = runChapterDownload(mangaId, chapterId, info, batchControl, controller)
    .finally(() => {
      if (chapterJobs.get(chapterId) === job) chapterJobs.delete(chapterId);
      if (chapterControllers.get(chapterId) === controller) {
        chapterControllers.delete(chapterId);
        chapterGates.delete(chapterId);
      }
    })
    .then(async (ok) => {
      const policy = getDownloadUpscalePolicy();
      if (ok && policy.enabled) {
        // Durably enqueue without awaiting inference or changing download success.
        await import("./manga/upscale/queue")
          .then(({ enqueueChapterUpscale }) => {
            if (recOf(chapterId).status === "done")
              enqueueChapterUpscale({
                mangaId,
                chapterId,
                title: info?.title,
                chapter: info?.chapter,
                quality: policy.quality,
                autoDownload: policy.autoDownload,
                offlineOnly: true,
              });
          })
          .catch((error) =>
            console.warn("[manga-download] could not queue pre-upscale", chapterId, error),
          );
      }
      return ok;
    });
  chapterJobs.set(chapterId, job);
  return job;
}

async function runChapterDownload(
  mangaId: string,
  chapterId: string,
  info: MangaDownloadInfo | undefined,
  batchControl: BatchControl | undefined,
  controller: AbortController,
): Promise<boolean> {
  const priorFiles = readManifest()[chapterId] ?? [];
  const priorProgress = readProg()[chapterId];
  const priorFingerprints = readMeta()[chapterId]?.pageFingerprints ?? [];
  const checkCancelled = () => {
    if (controller.signal.aborted) throw new DOMException("aborted", "AbortError");
  };

  const setRec = (patch: Partial<MangaDownloadRec>) => {
    runtime.set(chapterId, { ...recOf(chapterId), ...patch });
    notify(chapterId);
  };

  const groupInfo = {
    mangaId,
    title: info?.title,
    cover: info?.cover,
    chapter: info?.chapter ?? null,
    num: info?.chapter != null ? parseFloat(info.chapter) : NaN,
  };

  try {
    setRec({
      status: batchControl?.paused ? "paused" : "downloading",
      done: priorFiles.length,
      total: priorProgress?.total ?? 0,
      files: priorFiles,
      ...groupInfo,
    });
    await waitForResume(chapterId, batchControl);
    const urls = await chapterPages(chapterId, Boolean(priorFiles.length));
    checkCancelled();
    if (!urls.length || urls.some((url) => !/^https?:\/\//i.test(url))) {
      setRec({ status: "error", ...groupInfo });
      return false;
    }
    setRec({ total: urls.length, ...groupInfo });

    const { join } = await import("@tauri-apps/api/path");
    const { mkdir, writeFile, readFile } = await import("@tauri-apps/plugin-fs");
    const { fetch: tauriFetch } = await import("@tauri-apps/plugin-http");

    const base = getMangaDownloadDir() || (await defaultMangaDownloadDir());
    const manifest = readManifest();
    const parent = (file: string) => file.replace(/[\\/][^\\/]*$/, "");
    const priorDir = priorFiles.length ? parent(priorFiles[0]) : null;
    const shared =
      priorDir &&
      Object.entries(manifest).some(
        ([id, files]) =>
          id !== chapterId && Array.isArray(files) && files.some((f) => parent(f) === priorDir),
      );
    const canReuse = !!priorDir && !shared && priorFiles.every((f) => parent(f) === priorDir);
    const dir = canReuse
      ? priorDir!
      : await join(
          base,
          mangaDirName(info?.title, mangaId),
          chapterDirName(info, chapterId) + "_" + (await downloadIdentity(chapterId)),
        );
    await mkdir(dir, { recursive: true });
    checkCancelled();

    const fetchBytes = async (url: string): Promise<{ bytes: Uint8Array; ext: string }> => {
      const signal = controller.signal;
      const decode = async (r: Response) => {
        if (!r.ok) throw new Error(`Page fetch failed (${r.status})`);
        const bytes = new Uint8Array(await r.arrayBuffer());
        const ext = await validateRaster(bytes);
        if (!ext) throw new Error("Invalid manga image");
        return { bytes, ext };
      };
      if (signal.aborted) throw new DOMException("aborted", "AbortError");
      try {
        const r = await tauriFetch(url, {
          headers: { ...IMG_HEADERS, ...pageHeadersFor(url) },
          signal,
        });
        if (r.ok) return await decode(r);
      } catch (e) {
        if ((e as Error).name === "AbortError") throw e;
        /* direct fetch blocked (e.g. local Suwayomi server) - fall back to the in-app proxy */
      }
      const r = await fetch(`/manga-img?u=${encodeURIComponent(url)}`, { signal });
      return decode(r);
    };

    // Keep the old partial manifest until the progress marker is durable.
    // A crash before recording a new page cannot make a partial chapter readable.
    await mutateProg((p) => {
      p[chapterId] = { ...groupInfo, total: urls.length, done: 0, at: Date.now() };
    });
    await mutateManifest((m) => {
      m[chapterId] = canReuse ? priorFiles : [];
    });
    await mutateMeta((m) => {
      m[chapterId] = {
        mangaId,
        title: info?.title,
        cover: info?.cover,
        chapter: info?.chapter ?? null,
        at: Date.now(),
        pageFingerprints: canReuse ? priorFingerprints : [],
      };
    });

    const files: string[] = [];
    for (let i = 0; i < urls.length; i++) {
      await waitForResume(chapterId, batchControl);
      checkCancelled();
      const stem = String(i + 1).padStart(4, "0");
      const previous = canReuse ? priorFiles[i] : undefined;
      const source = await pageSourceKey(urls[i]);
      const previousFingerprint = priorFingerprints[i];
      let fingerprint: PageFingerprint | undefined;
      let path: string | undefined;
      if (
        previous &&
        previous
          .split(/[\\/]/)
          .at(-1)
          ?.startsWith(stem + ".")
      ) {
        const bytes = await readFile(previous).catch(() => null);
        // A valid image from a different source revision is not the requested page.
        if (
          bytes &&
          previousFingerprint?.source === source &&
          (await pageDigest(bytes)) === previousFingerprint.digest
        ) {
          path = previous;
          fingerprint = previousFingerprint;
        }
      }
      if (!path) {
        const result = await retryPage(
          () => fetchBytes(urls[i]),
          controller.signal,
          () => waitForResume(chapterId, batchControl),
        );
        await waitForResume(chapterId, batchControl);
        checkCancelled();
        path =
          previous && previous.split(/[\\/]/).at(-1)?.toLowerCase() === `${stem}.${result.ext}`
            ? previous
            : await join(dir, `${stem}.${result.ext}`);
        await writeFile(path, result.bytes);
        fingerprint = { source, digest: await pageDigest(result.bytes) };
      }
      checkCancelled();
      files.push(path);
      await mutateMeta((m) => {
        const rec = m[chapterId];
        if (!rec || !fingerprint) return;
        const fingerprints = [...(rec.pageFingerprints ?? [])];
        fingerprints[i] = fingerprint;
        m[chapterId] = { ...rec, pageFingerprints: fingerprints };
      });
      // Keep untouched suffix paths so a failed repair never forgets good later pages.
      await mutateManifest((m) => {
        m[chapterId] = [...files, ...(canReuse ? priorFiles.slice(files.length) : [])];
      });
      if (
        previous &&
        previous !== path &&
        !Object.values(readManifest()).some(
          (list) => Array.isArray(list) && list.includes(previous),
        )
      ) {
        // The new image and manifest are durable; remove only the superseded, unreferenced file.
        const { remove } = await import("@tauri-apps/plugin-fs");
        await remove(previous).catch(() => {});
      }
      await mutateProg((p) => {
        if (p[chapterId]) p[chapterId] = { ...p[chapterId], done: i + 1 };
      });
      setRec({ done: i + 1, files: [...files], ...groupInfo });
    }

    await mutateManifest((m) => {
      m[chapterId] = files;
    });
    await mutateMeta((m) => {
      if (m[chapterId]?.pageFingerprints)
        m[chapterId].pageFingerprints = m[chapterId].pageFingerprints!.slice(0, files.length);
    });
    await mutateProg((p) => {
      delete p[chapterId];
    });
    setRec({ status: "done", files, ...groupInfo });
    return true;
  } catch (e) {
    if (controller.signal.aborted || (e as Error).name === "AbortError") return false;
    console.error("[manga-download] chapter failed", chapterId, e);
    setRec({ status: "error", ...groupInfo });
    return false;
  }
}

export function downloadChapter(
  mangaId: string,
  chapterId: string,
  info?: MangaDownloadInfo,
): Promise<boolean> {
  return downloadChapterWithControl(mangaId, chapterId, info);
}

/**
 * Downloads a single manga page into the manga download directory. When the
 * chapter is already downloaded locally, the page is copied from its saved
 * file (the reader shows `asset.localhost` URLs for those, which cannot be
 * fetched). Otherwise the page is fetched through the same `harbor_fetch`
 * backend the reader uses to display pages (so source-required headers work),
 * falling back to the `/manga-img` proxy. Returns the saved file path, or null
 * on failure.
 */
export async function downloadMangaPage(
  mangaId: string,
  mangaTitle: string | undefined,
  chapterNumber: string | null | undefined,
  pageUrl: string,
  pageIndex: number,
  headers?: Record<string, string>,
  chapterId?: string,
  enhanced?: EnhancedPage,
  keepUpscaledOnly = getDownloadUpscalePolicy().keepUpscaledOnly !== false,
): Promise<string | null> {
  const localSrc = chapterId ? readManifest()[chapterId]?.[pageIndex] : undefined;
  if (!enhanced && !localSrc && !/^https?:/i.test(pageUrl)) return null;
  try {
    const { join } = await import("@tauri-apps/api/path");
    const { mkdir, writeFile } = await import("@tauri-apps/plugin-fs");

    const readOriginal = async (): Promise<Uint8Array> => {
      let bytes: Uint8Array | null = null;
      if (!bytes && localSrc) {
        const { readFile } = await import("@tauri-apps/plugin-fs");
        bytes = await readFile(localSrc).catch(() => null);
      }
      if (!bytes) {
        if (!/^https?:/i.test(pageUrl)) throw new Error("Original page is no longer available");
        const fetchHeaders = { ...IMG_HEADERS, ...headers };
        try {
          const { invoke } = await import("@tauri-apps/api/core");
          const resp = (await invoke("harbor_fetch", {
            args: {
              url: pageUrl,
              method: "GET",
              headers: fetchHeaders,
              responseType: "base64",
              timeoutMs: 30000,
              allowLocalNetwork: isSuwayomiServerUrl(pageUrl),
            },
          })) as {
            status: number;
            ok: boolean;
            body: string;
            ContentType?: string;
            headers?: Record<string, string>;
          };
          if (resp.ok && typeof resp.body === "string" && resp.body) {
            const bin = atob(resp.body.trim());
            bytes = new Uint8Array(bin.length);
            for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
          }
        } catch {
          /* harbor_fetch unavailable - fall through to proxy */
        }
      }

      if (!bytes) {
        const r = await fetch(`/manga-img?u=${encodeURIComponent(pageUrl)}`);
        if (!r.ok) throw new Error(`page fetch failed: ${r.status}`);
        bytes = new Uint8Array(await r.arrayBuffer());
      }

      return bytes;
    };
    const keepOnly = keepUpscaledOnly;
    const originalBytes = enhanced && !keepOnly ? await readOriginal() : undefined;
    const bytes = enhanced
      ? new Uint8Array(await enhanced.blob.arrayBuffer())
      : await readOriginal();
    let ext: string | undefined;
    const validated = await validateRaster(bytes);
    if (!validated) throw new Error("Invalid manga image");
    ext = validated;
    const base = getMangaDownloadDir() || (await defaultMangaDownloadDir());
    const mangaDir = mangaDirName(mangaTitle, mangaId);
    const dir = await join(base, mangaDir, "Individual Pages");
    await mkdir(dir, { recursive: true });
    const chapterLabel = safeName(
      chapterNumber != null && chapterNumber !== "" ? String(chapterNumber) : "unknown",
    );
    const fileName = `Chapter ${chapterLabel}_Page ${pageIndex + 1}${enhanced ? `_${enhanced.quality === "best" ? "Best" : "Fast"}` : ""}.${ext ?? extOf(pageUrl)}`;
    const path = await join(dir, fileName);
    await writeFile(path, bytes);
    if (enhanced && originalBytes) {
      const originalExt = await validateRaster(originalBytes);
      if (!originalExt) throw Error("Invalid original manga image");
      await writeFile(
        await join(dir, `Chapter ${chapterLabel}_Page ${pageIndex + 1}.${originalExt}`),
        originalBytes,
      );
    } else if (enhanced && keepOnly) {
      // Only remove an older original if its bytes match the source of this export.
      // A failed source fetch or unrelated filename collision must preserve it.
      try {
        const { readDir } = await import("@tauri-apps/plugin-fs");
        const { parseIndividualPageName, realEntry } = await import("./manga/individual-pages");
        const { individualPageStem, removeReplacedOriginal } =
          await import("./manga/individual-page-retention");
        const matches = (await readDir(dir)).filter(
          (e) =>
            e.isFile &&
            realEntry(e) &&
            parseIndividualPageName(e.name)?.quality === "original" &&
            individualPageStem(e.name) === individualPageStem(fileName),
        );
        if (matches.length) {
          const digest = await pageDigest(await readOriginal());
          for (const entry of matches)
            await removeReplacedOriginal({
              root: base,
              mangaFolder: mangaDir,
              originalName: entry.name,
              enhancedName: fileName,
              expectedDigest: digest,
              valid: () => getDownloadUpscalePolicy().keepUpscaledOnly !== false,
            });
        }
      } catch {
        /* enhanced export succeeded; keep any uncertain original */
      }
    }
    notifyIndividualPageDownloads();
    return path;
  } catch (e) {
    console.error("[manga-download] page failed", pageUrl, e);
    return null;
  }
}

export async function downloadAllChapters(
  mangaId: string,
  items: Array<{ chapterId: string; info?: MangaDownloadInfo }>,
): Promise<void> {
  const running = batchControls.get(mangaId);
  if (running?.promise) return running.promise;

  const pending = items.filter((item) => {
    const status = recOf(item.chapterId).status;
    return status !== "done" && status !== "downloading" && status !== "paused";
  });
  const control: BatchControl = { paused: false, waiters: new Set() };
  batchControls.set(mangaId, control);
  setBatchRec(mangaId, { status: "downloading", done: 0, total: pending.length, failed: 0 });

  const job = (async () => {
    let done = 0;
    let failed = 0;
    for (const item of pending) {
      await waitForBatch(control);
      control.currentChapterId = item.chapterId;
      const ok = await downloadChapterWithControl(mangaId, item.chapterId, item.info, control);
      if (ok) done += 1;
      else failed += 1;
      setBatchRec(mangaId, { done, failed });
    }
    setBatchRec(mangaId, { status: failed > 0 ? "error" : "done", done, failed });
  })().finally(() => {
    control.currentChapterId = undefined;
    control.promise = undefined;
  });

  control.promise = job;
  return job;
}

async function removeChapterDir(firstFile: string): Promise<void> {
  try {
    const dir = firstFile.replace(/[\\/][^\\/]*$/, "");
    const custom = getMangaDownloadDir();
    const inDefault = /manga-downloads[\\/]/.test(dir);
    const inCustom = !!custom && dir.startsWith(custom);
    if (!inDefault && !inCustom) return;
    const { remove } = await import("@tauri-apps/plugin-fs");
    await remove(dir, { recursive: true });
  } catch {
    return;
  }
}

export function cancelMangaDownload(chapterId: string): void {
  deleteMangaDownload(chapterId);
}

export function deleteMangaDownload(chapterId: string): void {
  const active = chapterJobs.get(chapterId);
  chapterControllers.get(chapterId)?.abort();
  void import("./manga/upscale/queue")
    .then(({ chapterUpscaleQueue: q }) => {
      for (const job of q.snapshot().jobs)
        if (
          !job.individualPage &&
          job.chapterId === chapterId &&
          job.offlineOnly &&
          job.status !== "done"
        )
          q.remove(job.id);
    })
    .catch(() => {});
  const cleanup = async () => {
    if (active) await active.catch(() => false);
    const files = readManifest()[chapterId] ?? recOf(chapterId).files;
    await mutateManifest((m) => {
      delete m[chapterId];
    });
    await mutateMeta((m) => {
      delete m[chapterId];
    });
    await mutateProg((p) => {
      delete p[chapterId];
    });
    const first = files[0];
    if (first) {
      const dir = first.replace(/[\\/][^\\/]*$/, "");
      const stillReferenced = Object.values(readManifest()).some((list) =>
        list.some((f) => f.replace(/[\\/][^\\/]*$/, "") === dir),
      );
      if (!stillReferenced) await removeChapterDir(first);
    }
    runtime.delete(chapterId);
    notify(chapterId);
  };
  const job = cleanup()
    .then(() => false)
    .catch(() => false)
    .finally(() => {
      if (chapterJobs.get(chapterId) === job) chapterJobs.delete(chapterId);
    });
  chapterJobs.set(chapterId, job);
}

export function useMangaDownload(chapterId: string): MangaDownloadRec {
  const [rec, setRec] = useState<MangaDownloadRec>(() => mangaDownloadStatus(chapterId));
  useEffect(() => {
    const sync = (changed?: string) => {
      if (!changed || changed === chapterId) setRec(mangaDownloadStatus(chapterId));
    };
    sync();
    return subscribeMangaDownloads(sync);
  }, [chapterId]);
  return rec;
}

const GROUP_STATUS_RANK: Record<MangaDownloadStatus, number> = {
  idle: 0,
  error: 1,
  paused: 2,
  downloading: 3,
  done: 4,
};

/* Group-aware download status: treats every chapter id that represents the
   same chapter (across providers) as one download, so the UI shows a single
   checkmark/progress for the whole group. The most advanced status wins. */
export function mangaDownloadGroupStatus(chapterIds: string[]): MangaDownloadRec {
  let best: MangaDownloadRec | null = null;
  let bestRank = -1;
  for (const id of chapterIds) {
    const rec = mangaDownloadStatus(id);
    const rank = GROUP_STATUS_RANK[rec.status];
    if (rank > bestRank) {
      bestRank = rank;
      best = rec;
    }
  }
  return best ?? IDLE_DOWNLOAD;
}

export function useMangaDownloadGroup(chapterIds: string[]): MangaDownloadRec {
  // A recycled chapter button can change groups without a download event.
  const snapshot = () => mangaDownloadGroupStatus(chapterIds);
  return useSyncExternalStore(subscribeMangaDownloads, snapshot, snapshot);
}

export function useMangaDownloadBatch(mangaId: string): MangaDownloadBatchRec {
  const [rec, setRec] = useState<MangaDownloadBatchRec>(() => mangaDownloadBatchStatus(mangaId));
  useEffect(() => {
    const sync = (changed?: string) => {
      if (!changed || changed === `batch:${mangaId}`) setRec(mangaDownloadBatchStatus(mangaId));
    };
    sync();
    return subscribeMangaDownloads(sync);
  }, [mangaId]);
  return rec;
}
