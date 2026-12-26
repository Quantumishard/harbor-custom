import type { RemoteMangaStripSegment } from "@/lib/remote/protocol";

export type LiveStripSegment = Omit<RemoteMangaStripSegment, "page" | "url"> & {
  pageKey: string;
  key: string;
  blob: Blob;
};

const entries = new Map<string, LiveStripSegment>();
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((listener) => listener());
export function registerLiveStripSegment(entry: LiveStripSegment) {
  entries.set(entry.key, entry);
  notify();
  return () => {
    if (entries.get(entry.key) !== entry) return;
    entries.delete(entry.key);
    notify();
  };
}
export function liveStripSegments() {
  return [...entries.values()];
}
export function subscribeLiveStripSegments(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
