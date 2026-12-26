import { useSyncExternalStore } from "react";
import { readMusicPreference, writeMusicPreference } from "./preferences";
import type { MusicPlaybackOrigin } from "./playback-origin";
import type { MusicTrack } from "./types";
import { queueTrackKey } from "./queue-order";
export const PLAYLIST_AUTOPLAY_BATCH_SIZE = 50;
const KEY = "harbor.music.playlist-autoplay.v1";
const listeners = new Set<() => void>();
export const playlistAutoplayEnabled = () => readMusicPreference(KEY) !== "0";
export function setPlaylistAutoplayEnabled(enabled: boolean) {
  writeMusicPreference(KEY, enabled ? "1" : "0");
  for (const listener of listeners) listener();
}
export function subscribePlaylistAutoplay(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
export function usePlaylistAutoplay() {
  return useSyncExternalStore(subscribePlaylistAutoplay, playlistAutoplayEnabled, () => true);
}
export function isPlaylistOrigin(origin: MusicPlaybackOrigin): boolean {
  return (
    origin?.kind === "playlist" ||
    (origin?.kind === "spotify" && origin.collection === "playlist") ||
    (origin?.kind === "catalog" && origin.item.kind === "playlist")
  );
}
export function playlistSeeds(queue: readonly MusicTrack[]): MusicTrack[] {
  const tracks = queue.filter((t) => t.mediaKind !== "video");
  const seen = new Set<string>();
  return tracks.filter((t) => {
    const k = queueTrackKey(t);
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

/** Preview may be prepared even before all paginated playlist tracks are loaded.
 * Actual continuation still waits for the real end of the playlist. */
export function playlistAutoplayPreviewEligible(
  origin: MusicPlaybackOrigin,
  repeat: string,
  enabled: boolean,
): boolean {
  return enabled && repeat === "off" && isPlaylistOrigin(origin);
}

export function playlistAutoplayEligible(
  origin: MusicPlaybackOrigin,
  repeat: string,
  enabled: boolean,
): boolean {
  return (
    playlistAutoplayPreviewEligible(origin, repeat, enabled) &&
    !(origin?.kind === "spotify" && origin.nextOffset !== null)
  );
}

/** Move within the prepared batch only; stale drag targets are ignored. */
export function reorderPlaylistRecommendations(
  tracks: MusicTrack[],
  fromKey: string,
  toKey: string,
): MusicTrack[] {
  const from = tracks.findIndex((track) => queueTrackKey(track) === fromKey);
  const to = tracks.findIndex((track) => queueTrackKey(track) === toKey);
  if (from < 0 || to < 0 || from === to) return tracks;
  const next = [...tracks];
  const [track] = next.splice(from, 1);
  next.splice(to, 0, track);
  return next;
}

export type PlaylistAutoplayPreview = {
  status: "idle" | "loading" | "ready" | "unavailable";
  tracks: MusicTrack[];
};
const emptyPreview: PlaylistAutoplayPreview = { status: "idle", tracks: [] };
let preview = emptyPreview;
const previewListeners = new Set<() => void>();
export function publishPlaylistAutoplayPreview(next: PlaylistAutoplayPreview = emptyPreview): void {
  if (next === preview || (next.status === "idle" && preview.status === "idle")) return;
  preview = next;
  for (const listener of previewListeners) listener();
}
export const getPlaylistAutoplayPreview = () => preview;
export function usePlaylistAutoplayPreview() {
  return useSyncExternalStore(
    (listener) => {
      previewListeners.add(listener);
      return () => {
        previewListeners.delete(listener);
      };
    },
    getPlaylistAutoplayPreview,
    () => emptyPreview,
  );
}
