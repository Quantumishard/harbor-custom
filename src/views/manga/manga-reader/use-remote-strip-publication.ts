import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import type { RemoteMangaStripSegment } from "@/lib/remote/protocol";
import { liveStripSegments, subscribeLiveStripSegments } from "./live-strip-segments";

const EMPTY: RemoteMangaStripSegment[] = [];
const release = (urls: string[]) => {
  if (urls.length) void invoke("remote_manga_release_pages", { urls }).catch(() => {});
};

export function useRemoteStripPublication(scope: string, prefix: string, enabled: boolean) {
  const [published, setPublished] = useState<{
    scope: string;
    segments: RemoteMangaStripSegment[];
  }>();
  useEffect(() => {
    if (!enabled) {
      setPublished(undefined);
      return;
    }
    const entries = new Map<string, RemoteMangaStripSegment>();
    let disposed = false,
      running = false,
      dirty = false,
      timer = 0;
    const wanted = () =>
      liveStripSegments()
        .filter((entry) => entry.pageKey.startsWith(prefix))
        .map((entry) => ({ entry, page: Number(entry.pageKey.slice(prefix.length)) }))
        .filter(({ page }) => Number.isInteger(page) && page >= 0)
        .slice(0, 12);
    const schedule = () => {
      if (disposed) return;
      dirty = true;
      if (!running && !timer)
        timer = window.setTimeout(() => {
          timer = 0;
          void sync();
        }, 25);
    };
    const emit = () => {
      if (!disposed) setPublished({ scope, segments: [...entries.values()] });
    };
    async function sync() {
      if (disposed || running) return;
      running = true;
      dirty = false;
      try {
        const target = wanted();
        const keep = new Set(target.map(({ entry }) => entry.key));
        const expired: string[] = [];
        for (const [key, segment] of entries) {
          if (!keep.has(key)) {
            entries.delete(key);
            expired.push(segment.url);
          }
        }
        if (expired.length) {
          emit();
          release(expired);
        }
        for (const { entry, page } of target) {
          if (disposed || entries.has(entry.key)) continue;
          const url = await invoke<string>(
            "remote_manga_publish_page",
            await entry.blob.arrayBuffer(),
          ).catch(() => null);
          if (!url) continue;
          if (disposed || !wanted().some((value) => value.entry === entry)) {
            release([url]);
            continue;
          }
          const { width, height, top, size, from, inputHeight } = entry;
          entries.set(entry.key, { page, width, height, top, size, from, inputHeight, url });
          emit();
        }
      } finally {
        running = false;
        if (dirty) schedule();
      }
    }
    const unsubscribe = subscribeLiveStripSegments(schedule);
    schedule();
    return () => {
      disposed = true;
      window.clearTimeout(timer);
      unsubscribe();
      release([...entries.values()].map((segment) => segment.url));
    };
  }, [scope, prefix, enabled]);
  return enabled && published?.scope === scope ? published.segments : EMPTY;
}
