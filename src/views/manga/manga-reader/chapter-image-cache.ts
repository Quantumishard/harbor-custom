import { invoke } from "@tauri-apps/api/core";
import { isSuwayomiServerUrl } from "@/lib/manga/sources/suwayomi/auth-registry";
import { readImageResponse } from "@/lib/context-image-policy";
import {
  createChapterImageCache,
  ReaderImageError,
  type ImagePriority,
} from "./chapter-image-cache-core";
import { resolveReaderImageHeaders } from "./image-request-headers";

type NativeImage = {
  ok: boolean;
  status: number;
  body: string;
  contentType?: string | null;
  headers?: Record<string, string>;
};

function decodeBase64(body: string): Uint8Array {
  const binary = atob(body.trim());
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function retryAfter(headers?: Record<string, string>): number | undefined {
  const raw = Object.entries(headers ?? {}).find(
    ([key]) => key.toLowerCase() === "retry-after",
  )?.[1];
  if (!raw) return undefined;
  const seconds = Number(raw);
  const ms = Number.isFinite(seconds) ? seconds * 1000 : Date.parse(raw) - Date.now();
  return Number.isFinite(ms) ? Math.max(0, ms) : undefined;
}

const cache = createChapterImageCache(
  async (url, headers, timeoutMs) => {
    const browserLocation = typeof location !== "undefined" ? location : undefined;
    const parsed = new URL(url, browserLocation?.href);
    if (
      parsed.protocol === "blob:" ||
      parsed.protocol === "asset:" ||
      parsed.hostname === "asset.localhost" ||
      parsed.origin === browserLocation?.origin
    ) {
      const abort = new AbortController();
      const timer = window.setTimeout(() => abort.abort(), timeoutMs);
      try {
        return (await readImageResponse(await fetch(url, { signal: abort.signal }))).blob;
      } finally {
        window.clearTimeout(timer);
      }
    }
    let response: NativeImage;
    const started = Date.now();
    try {
      response = await invoke<NativeImage>("harbor_fetch", {
        args: {
          url,
          method: "GET",
          headers,
          responseType: "base64",
          timeoutMs,
          maxResponseBytes: 32 * 1024 * 1024,
          allowLocalNetwork: isSuwayomiServerUrl(url),
          allowImageChallenge: true,
        },
      });
    } catch (error) {
      const timedOut =
        Date.now() - started >= timeoutMs - 250 || /timed?\s*out|timeout/i.test(String(error));
      throw new ReaderImageError(timedOut ? "timeout" : "network");
    }
    if (!response.ok) {
      // Suwayomi often returns an upstream socket timeout as HTTP 500.
      // Classify only known messages; never surface arbitrary server text.
      if (isSuwayomiServerUrl(url) && response.status === 500 && response.body.length < 4096) {
        try {
          if (/\btimeout\b|timed out/i.test(atob(response.body)))
            throw new ReaderImageError("timeout", 500);
        } catch (error) {
          if (error instanceof ReaderImageError) throw error;
        }
      }
      throw new ReaderImageError("http", response.status, retryAfter(response.headers));
    }
    const type = response.headers?.["content-type"] || response.contentType || "";
    try {
      const image = await readImageResponse(
        new Response(decodeBase64(response.body), {
          status: response.status,
          headers: type ? { "content-type": type } : {},
        }),
      );
      return image.blob;
    } catch {
      throw new ReaderImageError("invalid");
    }
  },
  {
    sourceGroup: (url) => (isSuwayomiServerUrl(url) ? new URL(url).origin : undefined),
    groupConcurrency: 2,
    adaptiveGroups: true,
  },
);

export function chapterImageBlob(
  url: string,
  suppliedHeaders?: Record<string, string>,
  options: {
    priority?: ImagePriority;
    timeoutMs?: number;
    refresh?: boolean;
    valid?: () => boolean;
  } = {},
): Promise<Blob> {
  return cache.fetch(url, resolveReaderImageHeaders(url, suppliedHeaders), options);
}

export const chapterImageStatistics = cache.statistics;

export function cachedChapterImage(
  url: string,
  suppliedHeaders?: Record<string, string>,
): Blob | undefined {
  return cache.peek(url, resolveReaderImageHeaders(url, suppliedHeaders));
}
