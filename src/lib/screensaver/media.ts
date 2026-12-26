import { convertFileSrc } from "@tauri-apps/api/core";
import type { ScreensaverMedia, ScreensaverMediaKind } from "@/lib/settings/types";

export const SCREENSAVER_VIDEO_EXT = ["mp4", "m4v", "webm", "mov"];
export const SCREENSAVER_GIF_EXT = ["gif"];
export const SCREENSAVER_IMAGE_EXT = ["png", "jpg", "jpeg", "webp", "avif", "bmp"];
export const SCREENSAVER_EXT = [
  ...SCREENSAVER_VIDEO_EXT,
  ...SCREENSAVER_GIF_EXT,
  ...SCREENSAVER_IMAGE_EXT,
];

const PREVIEW_EVENT = "harbor:screensaver-preview";

function isTauri(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

export function screensaverFileName(path: string): string {
  return path.replace(/^.*[\\/]/, "");
}

export function screensaverKind(path: string): ScreensaverMediaKind | null {
  const ext = screensaverFileName(path).split(".").pop()?.toLowerCase() ?? "";
  if (SCREENSAVER_VIDEO_EXT.includes(ext)) return "video";
  if (SCREENSAVER_GIF_EXT.includes(ext)) return "gif";
  if (SCREENSAVER_IMAGE_EXT.includes(ext)) return "image";
  return null;
}

function isLocalPath(path: string): boolean {
  if (/[\t\r\n]/.test(path)) return false;
  return /^([a-z]:[\\/]|\/(?![\\/]))/i.test(path) || (isTauri() && /^content:\/\//i.test(path));
}

function backdropUrl(path: string): URL | null {
  try {
    const url = new URL(path);
    if (
      url.origin !== "https://image.tmdb.org" ||
      url.username ||
      url.password ||
      !url.pathname.startsWith("/t/p/") ||
      screensaverKind(url.pathname) !== "image"
    )
      return null;
    return url;
  } catch {
    return null;
  }
}

function mediaSrc(path: string, kind: ScreensaverMediaKind, size: string): string | null {
  if (isLocalPath(path)) {
    if (!isTauri()) return path;
    try {
      return convertFileSrc(path);
    } catch {
      return null;
    }
  }
  const url = kind === "image" ? backdropUrl(path) : null;
  if (!url) return null;
  url.pathname = url.pathname.replace(/^\/t\/p\/w780\//, "/t/p/" + size + "/");
  return url.href;
}

export function screensaverMediaSrc(
  path: string,
  kind: ScreensaverMediaKind = "image",
  compact = false,
) {
  return mediaSrc(path, kind, compact ? "w1280" : "original");
}

export function screensaverThumbnailSrc(path: string, kind: ScreensaverMediaKind = "image") {
  return mediaSrc(path, kind, "w300");
}

function createMedia(path: string, kind: ScreensaverMediaKind, name: string): ScreensaverMedia {
  const id =
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  return { id, path, kind, name };
}

export function newScreensaverBackdrop(path: string, name: string): ScreensaverMedia | null {
  return backdropUrl(path) ? createMedia(path, "image", name) : null;
}

export function sanitizeScreensaverMedia(value: unknown): ScreensaverMedia[] {
  if (!Array.isArray(value)) return [];
  const out: ScreensaverMedia[] = [];
  const seen = new Set<string>();
  for (const raw of value) {
    if (!raw || typeof raw !== "object") continue;
    const m = raw as Partial<ScreensaverMedia>;
    if (typeof m.id !== "string" || !m.id || seen.has(m.id)) continue;
    if (typeof m.path !== "string" || !m.path) continue;
    const kind =
      m.kind === "video" || m.kind === "gif" || m.kind === "image"
        ? m.kind
        : screensaverKind(m.path);
    if (!kind || (!isLocalPath(m.path) && (kind !== "image" || !backdropUrl(m.path)))) continue;
    seen.add(m.id);
    out.push({
      id: m.id,
      path: m.path,
      kind,
      name: typeof m.name === "string" && m.name ? m.name : screensaverFileName(m.path),
    });
  }
  return out;
}

export function activeScreensaverMedia(
  list: ScreensaverMedia[],
  selectedId: string | null,
): ScreensaverMedia | null {
  if (list.length === 0) return null;
  return list.find((m) => m.id === selectedId) ?? list[0];
}

export function newScreensaverMedia(path: string): ScreensaverMedia | null {
  const kind = screensaverKind(path);
  return kind && isLocalPath(path) ? createMedia(path, kind, screensaverFileName(path)) : null;
}

export async function pickScreensaverFiles(): Promise<string[]> {
  if (!isTauri()) return [];
  const { open } = await import("@tauri-apps/plugin-dialog");
  const picked = await open({
    multiple: true,
    filters: [{ name: "Video, GIF, or image", extensions: SCREENSAVER_EXT }],
  });
  if (!picked) return [];
  const list = Array.isArray(picked) ? picked : [picked];
  return list.filter((p): p is string => typeof p === "string" && p.length > 0);
}

export function previewScreensaver(): void {
  window.dispatchEvent(new CustomEvent(PREVIEW_EVENT));
}

export function onScreensaverPreview(handler: () => void): () => void {
  const listener = () => handler();
  window.addEventListener(PREVIEW_EVENT, listener);
  return () => window.removeEventListener(PREVIEW_EVENT, listener);
}
