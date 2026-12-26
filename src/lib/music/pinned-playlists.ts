import { useSyncExternalStore } from "react";
import { readLocalJson, writeLocalJson } from "./local-store";
import { inOwnName } from "./whose-library";

export type MusicPinnedPlaylist = {
  id: string;
  name: string;
  artwork: string[];
  /** Spotify playlists open in the Spotify library instead of a Harbor playlist page. */
  spotify?: boolean;
  at: number;
};

const STORE = "pinned-playlists";
const LIMIT = 12;
const NONE: MusicPinnedPlaylist[] = [];

let list: MusicPinnedPlaylist[] = [];
/** The name of the list that is open. */
let opened: string | null = null;
const listeners = new Set<() => void>();

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function notify(): void {
  for (const listener of listeners) listener();
}

export async function hydratePinnedMusicPlaylists(): Promise<void> {
  const name = inOwnName(STORE);
  if (opened === name) return;
  opened = name;
  list = [];
  const saved = await readLocalJson<MusicPinnedPlaylist[]>(name);
  if (opened !== name) return;
  if (Array.isArray(saved)) {
    list = saved
      .filter((entry) => entry && entry.id && entry.name)
      .slice(0, LIMIT)
      .map((entry) => ({ ...entry, artwork: entry.artwork ?? [] }));
  }
  notify();
}

export function getPinnedMusicPlaylists(): MusicPinnedPlaylist[] {
  return opened === null || opened === inOwnName(STORE) ? list : NONE;
}

export function isMusicPlaylistPinned(id: string): boolean {
  return getPinnedMusicPlaylists().some((entry) => entry.id === id);
}

export function pinMusicPlaylist(entry: Omit<MusicPinnedPlaylist, "at">): void {
  const id = entry.id?.trim();
  const name = entry.name?.trim();
  if (!id || !name) return;
  void hydratePinnedMusicPlaylists();
  list = [
    { ...entry, id, name, artwork: entry.artwork.filter(Boolean).slice(0, 4), at: Date.now() },
    ...list.filter((current) => current.id !== id),
  ].slice(0, LIMIT);
  writeLocalJson(opened ?? inOwnName(STORE), list);
  notify();
}

export function unpinMusicPlaylist(id: string): void {
  if (!isMusicPlaylistPinned(id)) return;
  list = list.filter((entry) => entry.id !== id);
  writeLocalJson(opened ?? inOwnName(STORE), list);
  notify();
}

/** Keeps the row order; a rename must not reshuffle the shelf. */
export function renamePinnedMusicPlaylist(id: string, name: string): void {
  const trimmed = name.trim();
  if (!trimmed || !isMusicPlaylistPinned(id)) return;
  list = list.map((entry) => (entry.id === id ? { ...entry, name: trimmed } : entry));
  writeLocalJson(opened ?? inOwnName(STORE), list);
  notify();
}

export function usePinnedMusicPlaylists(): MusicPinnedPlaylist[] {
  return useSyncExternalStore(subscribe, getPinnedMusicPlaylists, getPinnedMusicPlaylists);
}

export function useMusicPlaylistPinned(id: string): boolean {
  return useSyncExternalStore(
    subscribe,
    () => isMusicPlaylistPinned(id),
    () => false,
  );
}
