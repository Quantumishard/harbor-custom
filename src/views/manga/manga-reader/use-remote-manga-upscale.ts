import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { gpuJobs } from "@/lib/manga/upscale/gpu-scheduler";
import { cachedMangaPage } from "@/lib/manga/upscale";
import { cachedBestPage } from "@/lib/manga/upscale/best";
import { MANGA_PAGE_CACHED_EVENT, type MangaPageCachedDetail } from "@/lib/manga/upscale/events";
import { prefetchBestMangaPage, prefetchMangaPage } from "./manga-upscale";
import { useRemoteStripPublication } from "./use-remote-strip-publication";

type Page = { url: string; headers?: Record<string, string> };
type Entry = { url: string; quality: "fast" | "best" };
type Options = {
  mangaId: string;
  chapterId: string;
  pages: Page[];
  page: number;
  enabled: boolean;
  quality: "fast" | "best";
  autoDownload: boolean;
};

const EMPTY: (string | null)[] = [];
const isTauri = typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
const release = (urls: string[]) => {
  if (urls.length) void invoke("remote_manga_release_pages", { urls }).catch(() => {});
};

/** Upload only a small window of completed GPU results, not entire chapters or
 * PNG data embedded in frequent WebSocket snapshots. The persistent WebView
 * CacheStorage remains authoritative for both quality modes. */
export function useRemoteMangaUpscale(options: Options) {
  const { mangaId, chapterId, pages, page, enabled, quality, autoDownload } = options;
  const [connected, setConnected] = useState(false);
  const [serverGeneration, setServerGeneration] = useState(0);
  const scope = JSON.stringify([mangaId, chapterId, quality, enabled, serverGeneration]);
  const segments = useRemoteStripPublication(
    scope,
    mangaId + ":" + chapterId + ":",
    enabled && connected,
  );
  const [published, setPublished] = useState<{ scope: string; urls: (string | null)[] } | null>(
    null,
  );
  const position = useRef(page);
  position.current = page;
  const wake = useRef<() => void>(() => {});

  useEffect(() => {
    if (!enabled || !isTauri) {
      setConnected(false);
      return;
    }
    let cancelled = false;
    let unlisten: (() => void) | undefined;
    let request = 0;
    const check = async () => {
      const id = ++request;
      const [generation, count] = await invoke<[number, number]>("remote_manga_server_state").catch(
        () => [0, 0],
      );
      if (!cancelled && id === request) {
        setServerGeneration(generation);
        setConnected(count > 0);
      }
    };
    void check();
    void listen<{ authed?: boolean }>("remote://client", (event) => {
      if (event.payload.authed) void check();
    })
      .then((stop) => {
        if (cancelled) stop();
        else unlisten = stop;
      })
      .catch(() => {});
    const timer = window.setInterval(check, 2000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      unlisten?.();
    };
  }, [enabled]);

  useEffect(() => {
    if (!enabled || !connected || !pages.length) {
      setPublished(null);
      return;
    }
    let cancelled = false;
    let running = false;
    let dirty = false;
    let timer = 0;
    let warming = false;
    const retries = new Map<number, { count: number; at: number }>();
    const publicationRetries = new Map<number, { count: number; at: number }>();
    let retryTimer = 0;
    const eligible = (map: typeof retries, index: number) => {
      const retry = map.get(index);
      return !retry || (retry.count < 3 && retry.at <= Date.now());
    };
    const defer = (map: typeof retries, index: number) => {
      const count = (map.get(index)?.count ?? 0) + 1;
      map.set(index, { count, at: Date.now() + 500 * 2 ** (count - 1) });
    };
    const entries = new Map<number, Entry>();
    const keyFor = (index: number) => `${mangaId}:${chapterId}:${index}`;
    const emit = () => {
      if (!cancelled)
        setPublished({ scope, urls: pages.map((_, i) => entries.get(i)?.url ?? null) });
    };
    const range = () => {
      const center = Math.min(pages.length - 1, Math.max(0, position.current));
      return [center, center + 1, center + 2, center - 1, center + 3, center - 2].filter(
        (i) => i >= 0 && i < pages.length,
      );
    };
    const schedule = () => {
      if (cancelled) return;
      dirty = true;
      if (!running && !timer)
        timer = window.setTimeout(() => {
          timer = 0;
          void pump();
        }, 25);
    };
    const warm = (index: number) => {
      if (warming || !eligible(retries, index)) return;
      const p = pages[index];
      if (!p?.url) return;
      warming = true;
      const valid = () => !cancelled && range().includes(index);
      const background = () => index !== position.current;
      const job =
        quality === "best"
          ? prefetchBestMangaPage(
              p.url,
              p.headers,
              keyFor(index),
              autoDownload,
              true,
              background,
              valid,
            )
          : prefetchMangaPage(p.url, p.headers, keyFor(index), background, valid);
      void job.finally(() => {
        warming = false;
        // A cancelled speculative request does not consume the retry budget.
        if (!cancelled && range().includes(index)) defer(retries, index);
        schedule();
      });
    };
    async function pump() {
      if (running || cancelled) return;
      running = true;
      dirty = false;
      try {
        const nearby = range();
        const keep = new Set(nearby);
        const expired: string[] = [];
        for (const index of retries.keys()) if (!keep.has(index)) retries.delete(index);
        for (const index of publicationRetries.keys())
          if (!keep.has(index)) publicationRetries.delete(index);
        for (const [i, entry] of entries) {
          if (!keep.has(i)) {
            entries.delete(i);
            expired.push(entry.url);
          }
        }
        if (expired.length) {
          emit();
          await invoke("remote_manga_release_pages", { urls: expired }).catch(() => {});
        }
        let missing: number | undefined;
        for (const index of nearby) {
          if (cancelled || !range().includes(index)) continue;
          const previous = entries.get(index);
          if (previous?.quality === quality) {
            retries.delete(index);
            publicationRetries.delete(index);
            continue;
          }
          const key = keyFor(index);
          const best = quality === "best" ? await cachedBestPage(key) : null;
          const actual = best ? "best" : "fast";
          const blob = best ?? (previous ? null : await cachedMangaPage(key));
          if (cancelled || !range().includes(index)) continue;
          if (best || (quality === "fast" && blob)) retries.delete(index);
          if (
            blob &&
            (!previous || previous.quality !== actual) &&
            eligible(publicationRetries, index)
          ) {
            const url = await invoke<string>(
              "remote_manga_publish_page",
              await blob.arrayBuffer(),
            ).catch(() => null);
            if (url) {
              if (cancelled || !range().includes(index)) {
                release([url]);
                continue;
              }
              publicationRetries.delete(index);
              entries.set(index, { url, quality: actual });
              emit();
              if (previous) release([previous.url]);
            } else {
              defer(publicationRetries, index);
            }
          } else if (!blob && !previous && eligible(retries, index) && missing === undefined) {
            missing = index;
          }
          if (quality === "best" && !best && eligible(retries, index) && missing === undefined)
            missing = index;
        }
        if (!cancelled && missing !== undefined) warm(missing);
        window.clearTimeout(retryTimer);
        const due = [...retries.values(), ...publicationRetries.values()]
          .filter((retry) => retry.count < 3 && retry.at > Date.now())
          .map((retry) => retry.at);
        if (!cancelled && due.length)
          retryTimer = window.setTimeout(schedule, Math.max(1, Math.min(...due) - Date.now()));
      } finally {
        running = false;
        if (dirty && !cancelled) schedule();
      }
    }
    const onCached = (event: Event) => {
      const key = (event as CustomEvent<MangaPageCachedDetail>).detail?.key;
      if (key && range().some((i) => keyFor(i) === key)) schedule();
    };
    window.addEventListener(MANGA_PAGE_CACHED_EVENT, onCached);
    wake.current = schedule;
    emit();
    schedule();
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      window.clearTimeout(retryTimer);
      window.removeEventListener(MANGA_PAGE_CACHED_EVENT, onCached);
      wake.current = () => {};
      release([...entries.values()].map((e) => e.url));
    };
  }, [scope, mangaId, chapterId, pages, enabled, quality, autoDownload, connected]);

  useEffect(() => {
    gpuJobs.wake();
    wake.current();
  }, [page]);
  return {
    urls: enabled && connected && published?.scope === scope ? published.urls : EMPTY,
    segments,
  };
}
