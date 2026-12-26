import { useSyncExternalStore } from "react";

const STORAGE_KEY = "harbor:title-posters";

type Store = Record<string, string>;

function read(): Store {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : null;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    return Object.fromEntries(
      Object.entries(parsed).filter(([, value]) => typeof value === "string" && value.length > 0),
    );
  } catch {
    return {};
  }
}

let cache: Store = read();
const listeners = new Set<() => void>();

function emit() {
  for (const listener of listeners) listener();
}

function commit(next: Store): boolean {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    return false;
  }
  cache = next;
  emit();
  return true;
}

function subscribe(callback: () => void): () => void {
  listeners.add(callback);
  return () => {
    listeners.delete(callback);
  };
}

export function getTitlePoster(metaId: string): string | undefined {
  return Object.hasOwn(cache, metaId) ? cache[metaId] : undefined;
}

export function setTitlePoster(metaId: string, url: string): boolean {
  return cache[metaId] === url || commit({ ...cache, [metaId]: url });
}
export function clearTitlePoster(metaId: string): boolean {
  if (!Object.hasOwn(cache, metaId)) return true;
  const next = { ...cache };
  delete next[metaId];
  return commit(next);
}

export function useTitlePoster(metaId: string | undefined): string | undefined {
  return useSyncExternalStore(
    subscribe,
    () => (metaId ? getTitlePoster(metaId) : undefined),
    () => undefined,
  );
}
