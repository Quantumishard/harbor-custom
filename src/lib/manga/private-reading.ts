import { useSyncExternalStore } from "react";
import { clearMangaReading } from "@/lib/manga-reading-state";

export const MANGA_READER_PREFS_KEY = "harbor.manga.reader.v1";

const listeners = new Set<() => void>();
const volatile = new Map<string, boolean>();

export function getPrivateReading(key = MANGA_READER_PREFS_KEY): boolean {
  if (volatile.has(key)) return volatile.get(key)!;
  try {
    return JSON.parse(localStorage.getItem(key) || "{}")?.privateReading === true;
  } catch {
    return false;
  }
}

export function setPrivateReading(enabled: boolean, key = MANGA_READER_PREFS_KEY): void {
  try {
    const raw = JSON.parse(localStorage.getItem(key) || "{}");
    const prefs = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
    localStorage.setItem(key, JSON.stringify({ ...prefs, privateReading: enabled }));
    volatile.delete(key);
  } catch {
    // A storage failure must not silently disable privacy during this session.
    volatile.set(key, enabled);
  }
  if (enabled) clearMangaReading();
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  if (typeof window !== "undefined") window.addEventListener("storage", listener);
  return () => {
    listeners.delete(listener);
    if (typeof window !== "undefined") window.removeEventListener("storage", listener);
  };
}

export function usePrivateReading(key = MANGA_READER_PREFS_KEY): boolean {
  return useSyncExternalStore(
    subscribe,
    () => getPrivateReading(key),
    () => false,
  );
}
