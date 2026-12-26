import { pageHeadersFor } from "@/lib/manga/plugins/adapter";
import { isSuwayomiServerUrl } from "@/lib/manga/sources/suwayomi/auth-registry";
import { cachedChapterImage, chapterImageBlob } from "./chapter-image-cache";
import { isBatcaveImageUrl, IMAGE_FALLBACK_HEADERS } from "./image-request-headers";
import type { ImagePriority } from "./chapter-image-cache-core";
export { IMAGE_FALLBACK_HEADERS, resolveReaderImageHeaders } from "./image-request-headers";

const isTauri = typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
const MEASURE_TIMEOUT_MS = 8000;
const ASPECT_LIMIT = 512;
const ASPECT_TTL = 15 * 60_000;
const knownAspects = new Map<string, { value: number; expires: number }>();
const aspectKey = (url: string) => JSON.stringify([url, pageHeadersFor(url) ?? {}]);

export function knownPageAspect(url: string): number {
  const key = aspectKey(url);
  const hit = knownAspects.get(key);
  if (!hit || hit.expires <= Date.now()) {
    knownAspects.delete(key);
    return 0;
  }
  return hit.value;
}

export function rememberPageAspect(url: string, value: number): void {
  if (!url || !Number.isFinite(value) || value <= 0) return;
  const key = aspectKey(url);
  knownAspects.delete(key);
  knownAspects.set(key, { value, expires: Date.now() + ASPECT_TTL });
  while (knownAspects.size > ASPECT_LIMIT) knownAspects.delete(knownAspects.keys().next().value!);
}

export async function fetchImageObjectUrl(
  url: string,
  headers: Record<string, string>,
  timeoutMs = 30000,
  options: { priority?: ImagePriority; refresh?: boolean; valid?: () => boolean } = {},
): Promise<string> {
  const blob = await chapterImageBlob(url, headers, { timeoutMs, ...options });
  return URL.createObjectURL(blob);
}

function aspectOf(src: string): Promise<number | null> {
  return new Promise((resolve) => {
    const img = new Image();
    const finish = (aspect: number | null) => {
      window.clearTimeout(timer);
      img.onload = null;
      img.onerror = null;
      resolve(aspect);
    };
    const timer = window.setTimeout(() => finish(null), MEASURE_TIMEOUT_MS);
    img.referrerPolicy = "no-referrer";
    img.onload = () =>
      finish(img.naturalWidth && img.naturalHeight ? img.naturalHeight / img.naturalWidth : null);
    img.onerror = () => finish(null);
    img.src = src;
  });
}

/** Decode original bytes, not cropped or upscaled render geometry. */
async function aspectOfBlob(blob: Blob): Promise<number | null> {
  try {
    const bitmap = await createImageBitmap(blob);
    try {
      return bitmap.width && bitmap.height ? bitmap.height / bitmap.width : null;
    } finally {
      bitmap.close();
    }
  } catch {
    const objectUrl = URL.createObjectURL(blob);
    try {
      return await aspectOf(objectUrl);
    } finally {
      URL.revokeObjectURL(objectUrl);
    }
  }
}

async function measureKnownAspect(src: string, valid?: () => boolean): Promise<number> {
  const known = knownPageAspect(src);
  if (known) return known;
  const supplied = pageHeadersFor(src);
  const headers = supplied ?? IMAGE_FALLBACK_HEADERS;
  let aspect: number | null = null;
  const cached = cachedChapterImage(src, headers);
  if (cached) aspect = await aspectOfBlob(cached);
  // Suwayomi and authenticated sources use the same compressed-byte request
  // as the visible page. Avoid a second unauthenticated browser request.
  const native = isTauri && (isSuwayomiServerUrl(src) || isBatcaveImageUrl(src) || !!supplied);
  if (!aspect && !native) aspect = await aspectOf(src);
  if (!aspect && isTauri) {
    try {
      const blob = await chapterImageBlob(src, headers, {
        priority: "near",
        timeoutMs: 15_000,
        valid,
      });
      aspect = await aspectOfBlob(blob);
    } catch {
      // Failure stays unknown, and a later successful visible image can repair it.
    }
  }
  if (aspect) rememberPageAspect(src, aspect);
  return aspect || 0;
}

export async function measureAspect(src?: string): Promise<number> {
  return src ? (await measureKnownAspect(src)) || 1.4 : 1.4;
}

/** Publish dimensions as they arrive instead of blocking on the entire chapter. */
export async function measureSpreadAspects(
  urls: string[],
  valid = () => true,
  onAspect?: (index: number, aspect: number) => void,
  initial: readonly number[] = [],
): Promise<number[]> {
  let next = 0;
  const aspects = urls.map((url, i) => initial[i] || knownPageAspect(url));
  const worker = async () => {
    while (valid() && next < urls.length) {
      const i = next++;
      if (aspects[i]) continue;
      const aspect = await measureKnownAspect(urls[i]!, valid).catch(() => 0);
      if (!valid()) return;
      aspects[i] = aspect;
      if (aspect > 0) onAspect?.(i, aspect);
    }
  };
  await Promise.all(Array.from({ length: Math.min(3, urls.length) }, worker));
  return aspects;
}

export async function detectWebtoon(urls: string[]): Promise<boolean> {
  if (!urls.length) return false;
  // The first page is already useful for reading. Never wait for an unrelated
  // midpoint fetch when it proves the chapter is a webtoon.
  if ((await measureAspect(urls[0])) >= 2.2) return true;
  const middle = urls[Math.floor(urls.length / 2)];
  return middle !== urls[0] && (await measureAspect(middle)) >= 2.2;
}
