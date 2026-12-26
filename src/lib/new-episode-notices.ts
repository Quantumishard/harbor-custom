import { useSyncExternalStore } from "react";
import type { NewEpisode } from "./new-episodes";

const SEEN_KEY = "harbor.newEpisodes.seen.v1";
const SEEN_CAP = 300;
const EMPTY: readonly NewEpisode[] = [];

let episodes: readonly NewEpisode[] = EMPTY;
let version = 0;
const listeners = new Set<() => void>();
const emit = () => {
  version++;
  for (const listener of listeners) listener();
};

/** Home finds the new episodes; the notification bell shows the same list. */
export function publishNewEpisodes(next: readonly NewEpisode[]): void {
  if (next.length === 0 && episodes.length === 0) return;
  episodes = next.length ? next : EMPTY;
  emit();
}

function readSeen(): string[] {
  try {
    const raw = JSON.parse(localStorage.getItem(SEEN_KEY) ?? "[]") as unknown;
    return Array.isArray(raw) ? raw.filter((key): key is string => typeof key === "string") : [];
  } catch {
    return [];
  }
}

export function markNewEpisodesSeen(): void {
  const seen = new Set(readSeen());
  const before = seen.size;
  for (const { key } of episodes) seen.add(key);
  if (seen.size === before) return;
  try {
    localStorage.setItem(SEEN_KEY, JSON.stringify([...seen].slice(-SEEN_CAP)));
  } catch {
    /* They stay unread when storage is full. */
  }
  emit();
}

export type NewEpisodeNotice = { id: string; episode: NewEpisode; read: boolean };

let held: { version: number; notices: NewEpisodeNotice[] } = { version: -1, notices: [] };
export function newEpisodeNotices(): NewEpisodeNotice[] {
  if (held.version === version) return held.notices;
  const seen = new Set(readSeen());
  const notices = episodes.map((episode) => ({
    id: `episode:${episode.key}`,
    episode,
    read: seen.has(episode.key),
  }));
  held = { version, notices };
  return notices;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useNewEpisodeNotices(): NewEpisodeNotice[] {
  return useSyncExternalStore(subscribe, newEpisodeNotices, newEpisodeNotices);
}
