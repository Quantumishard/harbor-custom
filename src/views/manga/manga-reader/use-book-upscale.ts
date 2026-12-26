import { useEffect, useRef, useState } from "react";
import { cachedMangaPage } from "@/lib/manga/upscale";
import { cachedBestPage } from "@/lib/manga/upscale/best";
import { gpuJobs } from "@/lib/manga/upscale/gpu-scheduler";
import { MANGA_PAGE_CACHED_EVENT, type MangaPageCachedDetail } from "@/lib/manga/upscale/events";
import { prefetchBestMangaPage, prefetchMangaPage } from "./manga-upscale";
import { bookUpscaleWindow } from "./book-upscale-window";

type Options = {
  enabled: boolean;
  quality: "fast" | "best";
  mangaId: string;
  chapterId: string;
  pages: { url: string; headers?: Record<string, string> }[];
  visiblePages: readonly number[];
  autoDownload: boolean;
};

/** Preserve the live images across turns and prepare two spreads ahead, one
 * behind. Priorities and cancellation follow the current spread without
 * destroying object URLs or restarting in-flight inference on every turn. */
export function useBookUpscale({
  enabled,
  quality,
  mangaId,
  chapterId,
  pages,
  visiblePages,
  autoDownload,
}: Options): (string | null)[] | undefined {
  const scope = JSON.stringify([mangaId, chapterId, quality]);
  const visible = JSON.stringify(visiblePages);
  const position = useRef<readonly number[]>(visiblePages);
  position.current = visiblePages;
  const refreshRef = useRef<() => void>(() => {});
  const [result, setResult] = useState<{
    scope: string;
    pages: Options["pages"];
    urls: (string | null)[];
  } | null>(null);
  useEffect(() => {
    if (!enabled || !pages.length) {
      setResult(null);
      return;
    }
    let cancelled = false,
      running = false,
      dirty = false;
    const entries = new Map<number, { url: string; quality: "fast" | "best" }>();
    const attempted = new Map<number, boolean>();
    const pending = new Set<number>();
    const range = () => bookUpscaleWindow(position.current, pages.length);
    const key = (i: number) => `${mangaId}:${chapterId}:${i}`;
    const emit = () => {
      if (!cancelled)
        setResult({ scope, pages, urls: pages.map((_, i) => entries.get(i)?.url ?? null) });
    };
    const release = (url: string) => URL.revokeObjectURL(url);
    const schedule = () => {
      dirty = true;
      if (!running && !cancelled) void refresh();
    };
    const warm = (i: number) => {
      const foreground = position.current.includes(i);
      if (pending.has(i) || (attempted.has(i) && (!foreground || attempted.get(i)))) return;
      attempted.set(i, foreground);
      pending.add(i);
      const p = pages[i],
        valid = () => !cancelled && range().includes(i);
      const background = () => !position.current.includes(i);
      const job =
        quality === "best"
          ? prefetchBestMangaPage(p.url, p.headers, key(i), autoDownload, true, background, valid)
          : prefetchMangaPage(p.url, p.headers, key(i), background, valid);
      void job
        .catch(() => {})
        .finally(() => {
          pending.delete(i);
          if (!valid()) attempted.delete(i);
          schedule();
        });
    };
    async function refresh() {
      if (running || cancelled) return;
      running = true;
      dirty = false;
      try {
        const indices = range(),
          keep = new Set(indices);
        let changed = false;
        for (const i of attempted.keys()) if (!keep.has(i) && !pending.has(i)) attempted.delete(i);
        for (const [i, entry] of entries)
          if (!keep.has(i)) {
            entries.delete(i);
            release(entry.url);
            changed = true;
          }
        if (changed) emit();
        // Probe all cached neighbors first; warmed pages can then be decoded
        // immediately, even while the current spread's inference is pending.
        for (const i of indices) {
          if (cancelled || !range().includes(i)) continue;
          const old = entries.get(i);
          if (old?.quality === quality) continue;
          const best = quality === "best" ? await cachedBestPage(key(i)) : null;
          const actual = best ? "best" : "fast";
          const blob = best ?? (await cachedMangaPage(key(i)));
          if (cancelled || !range().includes(i)) continue;
          if (blob && old?.quality !== actual) {
            entries.set(i, { url: URL.createObjectURL(blob), quality: actual });
            emit();
            if (old) release(old.url);
          }
          if (quality === "best" ? !best : !blob) warm(i);
        }
      } catch {
        /* A missing cache must not stop the original book from rendering. */
      } finally {
        running = false;
        if (dirty && !cancelled) void refresh();
      }
    }
    const onCached = (event: Event) => {
      if (range().some((i) => key(i) === (event as CustomEvent<MangaPageCachedDetail>).detail?.key))
        schedule();
    };
    window.addEventListener(MANGA_PAGE_CACHED_EVENT, onCached);
    refreshRef.current = () => {
      gpuJobs.wake();
      schedule();
    };
    emit();
    schedule();
    return () => {
      cancelled = true;
      refreshRef.current = () => {};
      window.removeEventListener(MANGA_PAGE_CACHED_EVENT, onCached);
      gpuJobs.wake();
      for (const entry of entries.values()) release(entry.url);
    };
  }, [enabled, scope, pages, quality, mangaId, chapterId, autoDownload]);
  useEffect(() => {
    refreshRef.current();
  }, [visible]);
  return enabled && result?.scope === scope && result.pages === pages ? result.urls : undefined;
}
