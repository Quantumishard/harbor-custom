import {
  addMangaBookmark,
  listMangaBookmarks,
  removeMangaBookmark,
  type MangaBookmark,
} from "@/lib/manga-bookmarks";
import { RemoteReadingDevices, readingScope, isChapterScopedCommand } from "./manga-devices";
import type { RemoteCommand, RemoteMangaChapter, RemoteMangaState } from "./protocol";

export { subscribeMangaBookmarks } from "@/lib/manga-bookmarks";

export type RemoteMangaBinding = {
  mangaId: string;
  title: string;
  cover: string | null;
  pid: string;
  chapterId: string;
  chapterIndex: number;
  chapterLabel: string;
  chapters: RemoteMangaChapter[];
  pageIndex: number;
  readingPosition?: RemoteMangaState["readingPosition"];
  display?: RemoteMangaState["display"];
  setDisplay?: (patch: Partial<NonNullable<RemoteMangaState["display"]>>) => void;
  isPrivate?: () => boolean;
  pageCount: number;
  spread: number[];
  doubleSpreads?: number[][];
  bookWidePages?: number[];
  pageUrls: string[];
  upscaledPageUrls?: (string | null)[];
  upscaledStripSegments?: RemoteMangaState["upscaledStripSegments"];
  upscaleMode?: RemoteMangaState["upscaleMode"];
  upscaleModels?: RemoteMangaState["upscaleModels"];
  autoScroll?: RemoteMangaState["autoScroll"];
  setAutoScroll?: (patch: { running?: boolean; speed?: number; interval?: number }) => void;
  setUpscaleMode?: (mode: NonNullable<RemoteMangaState["upscaleMode"]>) => void;
  zoom: number;
  canZoom: boolean;
  rtl: boolean;
  fit: RemoteMangaState["fit"];
  bg: RemoteMangaState["bg"];
  mode: RemoteMangaState["mode"];
  hasPrev: boolean;
  hasNext: boolean;
  nextChapterIndex?: number;
  prevChapterIndex?: number;
  turnPage: (dir: "next" | "prev") => void;
  setPage: (page: number, scroll?: number, vel?: number) => void;
  jumpChapter: (index: number) => void;
  zoomBy: (delta: number) => void;
  setZoom: (zoom: number) => void;
  pan: (dx: number, dy: number) => void;
  flipProgress: (p: number) => void;
  flipEnd: (commit: boolean, dir: "next" | "prev") => void;
  setRtl: (rtl: boolean) => void;
  setMode: (mode: RemoteMangaState["mode"]) => void;
  setPagesHidden: (hidden: boolean) => void;
  setFit: (fit: RemoteMangaState["fit"]) => void;
  setBg: (bg: RemoteMangaState["bg"]) => void;
  downloadPage?: (
    page: number,
    destination?: "pc" | "phone",
    quality?: "off" | "fast" | "best",
  ) => Promise<boolean | { url: string; quality: "fast" | "best"; originalUrl?: string }>;
  bookmarkCurrent: () => Omit<MangaBookmark, "id" | "name" | "createdAt">;
  jumpBookmark: (bm: MangaBookmark) => void;
  close: () => void;
  exitLocalReader: number;
};

type Listener = () => void;

const ZOOM_MIN = 0.5;
const ZOOM_MAX = 3;
const ZOOM_STEP = 0.1;
const clampZoom = (z: number) => Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, Math.round(z * 100) / 100));

let binding: RemoteMangaBinding | null = null;
let stateSeq = 0;
let activeScope: string | undefined;
const devices = new RemoteReadingDevices();
const listeners = new Set<Listener>();
const pageDownloadResults: NonNullable<RemoteMangaState["pageDownloadResults"]> = [];
const pendingPageDownloads = new Set<string>();

function notify(): void {
  for (const l of listeners) l();
}

export function subscribeRemoteManga(cb: Listener): () => void {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}

export function registerRemoteManga(next: RemoteMangaBinding | null): void {
  if (!next) activeScope = undefined;
  else if (
    !binding ||
    next.mangaId !== binding.mangaId ||
    next.chapterId !== binding.chapterId ||
    next.pid !== binding.pid
  )
    activeScope = readingScope(next.mangaId, next.chapterId, crypto.randomUUID());
  if (
    !next ||
    next.mangaId !== binding?.mangaId ||
    next.exitLocalReader !== binding?.exitLocalReader
  ) {
    devices.clear();
    if (next && binding && next.exitLocalReader === binding.exitLocalReader)
      next.setPagesHidden(false);
  }
  binding = next;
  if (next) stateSeq += 1;
  notify();
}

export function isMangaCommand(action: string): boolean {
  return action.startsWith("manga");
}

export function buildRemoteMangaState(): RemoteMangaState | null {
  const b = binding;
  if (!b) return null;
  const bookmarks = (b.isPrivate?.() || b.display?.privateReading ? [] : listMangaBookmarks(b.pid))
    .filter((x) => x.mangaId === b.mangaId)
    .map((bm) => ({
      id: bm.id,
      chapterId: bm.chapterId,
      chapterLabel: bm.chapterLabel,
      page: bm.page,
      totalPages: bm.totalPages,
      name: bm.name,
      createdAt: bm.createdAt,
    }));
  return {
    open: true,
    seq: stateSeq,
    scope: activeScope,
    mangaId: b.mangaId,
    title: b.title,
    cover: b.cover,
    chapterId: b.chapterId,
    chapterIndex: b.chapterIndex,
    chapterLabel: b.chapterLabel,
    chapters: b.chapters,
    pageIndex: b.pageIndex,
    readingPosition: b.readingPosition,
    display: b.display,
    pageCount: b.pageCount,
    spread: b.spread,
    doubleSpreads: b.doubleSpreads,
    bookWidePages: b.bookWidePages,
    pageUrls: b.pageUrls,
    canDownloadPageToPC: !!b.downloadPage,
    pageDownloadResults: [...pageDownloadResults],
    upscaledPageUrls: b.upscaledPageUrls,
    upscaledStripSegments: b.upscaledStripSegments,
    upscaleMode: b.upscaleMode,
    upscaleModels: b.upscaleModels,
    autoScroll: b.autoScroll,
    zoom: b.zoom,
    canZoom: b.canZoom,
    rtl: b.rtl,
    fit: b.fit,
    bg: b.bg,
    mode: b.mode,
    hasPrev: b.hasPrev,
    hasNext: b.hasNext,
    nextChapterIndex: b.nextChapterIndex,
    prevChapterIndex: b.prevChapterIndex,
    bookmarks,
    exitLocalReader: b.exitLocalReader,
  };
}

export function releaseMangaDevice(clientId: number) {
  if (devices.release(clientId)) binding?.setPagesHidden(devices.hidden);
}

export function resetMangaDevices() {
  devices.clear();
  binding?.setPagesHidden(false);
}

export async function dispatchMangaCommand(command: RemoteCommand, clientId = 0): Promise<void> {
  const b = binding;
  if (!b) return;
  if (isChapterScopedCommand(command) && (!activeScope || command.scope !== activeScope)) return;
  switch (command.action) {
    case "mangaTurnPage":
      b.turnPage(command.dir);
      return;
    case "mangaSetPage":
      if (!Number.isInteger(command.page) || command.page < 0 || command.page >= b.pageCount)
        return;
      b.setPage(command.page, command.scroll, command.vel);
      return;
    case "mangaJumpChapter":
      if (b.chapters.some((c) => c.index === command.index)) b.jumpChapter(command.index);
      return;
    case "mangaZoomIn":
      b.zoomBy(ZOOM_STEP);
      return;
    case "mangaZoomOut":
      b.zoomBy(-ZOOM_STEP);
      return;
    case "mangaSetZoom":
      b.setZoom(clampZoom(command.zoom));
      return;
    case "mangaPan":
      b.pan(command.dx, command.dy);
      return;
    case "mangaFlipProgress":
      b.flipProgress(command.p);
      return;
    case "mangaFlipEnd":
      b.flipEnd(command.commit, command.dir);
      return;
    case "mangaSetRtl":
      b.setRtl(command.rtl);
      return;
    case "mangaSetMode":
      b.setMode(command.mode);
      return;
    case "mangaSetDisplay": {
      const v = command.display;
      if (!v || typeof v !== "object") return;
      const patch: Partial<NonNullable<RemoteMangaState["display"]>> = {};
      for (const key of [
        "fullscreen",
        "focusMode",
        "smartSpreads",
        "singleCover",
        "cropBorders",
        "privateReading",
      ] as const) {
        if (typeof v[key] === "boolean") patch[key] = v[key];
      }
      if (typeof v.doubleGap === "number" && Number.isFinite(v.doubleGap)) {
        patch.doubleGap = Math.min(48, Math.max(0, Math.round(v.doubleGap / 2) * 2));
      }
      if (Object.keys(patch).length) b.setDisplay?.(patch);
      return;
    }
    case "mangaSetPagesHidden":
      if (devices.setHidden(clientId, command.hidden)) b.setPagesHidden(devices.hidden);
      return;
    case "mangaSetAutoScroll":
      b.setAutoScroll?.({
        running: command.running,
        speed: command.speed,
        interval: command.interval,
      });
      return;
    case "mangaSetUpscale":
      if (command.mode === "off" || command.mode === "fast" || command.mode === "best")
        b.setUpscaleMode?.(command.mode);
      return;
    case "mangaSetFit":
      b.setFit(command.fit);
      return;
    case "mangaSetBg":
      b.setBg(command.bg);
      return;
    case "mangaDownloadPage": {
      const { page, requestId } = command;
      if (typeof requestId !== "string" || !/^[a-f0-9]{32}$/.test(requestId)) return;
      if (
        pendingPageDownloads.has(requestId) ||
        pageDownloadResults.some((r) => r.requestId === requestId)
      )
        return;
      // Bound concurrent filesystem work. Never accept paths or URLs from the phone.
      if (pendingPageDownloads.size >= 4) return;
      pendingPageDownloads.add(requestId);
      let result: Awaited<ReturnType<NonNullable<RemoteMangaBinding["downloadPage"]>>> = false;
      try {
        const destination = command.destination ?? "pc";
        const quality = command.quality ?? b.upscaleMode ?? "off";
        if (
          (destination === "pc" || destination === "phone") &&
          (quality === "off" || quality === "fast" || quality === "best") &&
          Number.isInteger(page) &&
          page >= 1 &&
          page <= b.pageCount &&
          b.downloadPage
        )
          result = await b.downloadPage(page - 1, destination, quality);
      } catch {
        /* report a failed save, not a filesystem path */
      } finally {
        pendingPageDownloads.delete(requestId);
        pageDownloadResults.push(
          typeof result === "object"
            ? { requestId, ok: true, ...result }
            : { requestId, ok: result },
        );
        if (pageDownloadResults.length > 16) pageDownloadResults.shift();
        stateSeq += 1;
        notify();
      }
      return;
    }
    case "mangaBookmark": {
      if (b.isPrivate?.() || b.display?.privateReading) return;
      if (
        command.page !== undefined &&
        (!Number.isInteger(command.page) || command.page < 1 || command.page > b.pageCount)
      )
        return;
      const base = b.bookmarkCurrent();
      addMangaBookmark(b.pid, command.page != null ? { ...base, page: command.page } : base);
      return;
    }
    case "mangaJumpBookmark": {
      if (b.isPrivate?.() || b.display?.privateReading) return;
      const bm = listMangaBookmarks(b.pid).find((x) => x.id === command.id);
      if (bm) b.jumpBookmark(bm);
      return;
    }
    case "mangaBookmarkRemove":
      if (b.isPrivate?.() || b.display?.privateReading) return;
      removeMangaBookmark(b.pid, command.id);
      return;
    case "mangaCloseReader":
      b.close();
      return;
    default:
      console.warn(`[manga/remote] unhandled command ${(command as { action: string }).action}`);
      return;
  }
}
