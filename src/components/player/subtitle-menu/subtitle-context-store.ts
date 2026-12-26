import { useSyncExternalStore } from "react";

export type SubtitleContentContext = {
  candidateIds: string[];
  stremioId: string | null;
  /** The playing file's real name; null when only stream labels are known. */
  filename: string | null;
  /** Release text for ranking and match labels: the file name, else the stream labels. */
  release?: string | null;
  /** The playing file's OpenSubtitles hash and byte size, sent to subtitle addons. */
  videoHash?: string | null;
  videoSize?: number | null;
  /**
   * Anime-aware search coordinates for the playing episode: seasonal anime
   * carry season + within-season episode, long-running anime only the
   * absolute episode number.
   */
  searchSeason?: number;
  searchEpisode?: number;
};

let current: SubtitleContentContext | null = null;
const listeners = new Set<() => void>();

function same(a: SubtitleContentContext | null, b: SubtitleContentContext | null): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return (
    a.stremioId === b.stremioId &&
    a.filename === b.filename &&
    a.release === b.release &&
    a.videoHash === b.videoHash &&
    a.videoSize === b.videoSize &&
    a.candidateIds.join("|") === b.candidateIds.join("|") &&
    a.searchSeason === b.searchSeason &&
    a.searchEpisode === b.searchEpisode
  );
}

/** The playing file's ids and details a manual subtitle search sends. */
export function playingSubtitleQuery(ctx: SubtitleContentContext | null) {
  if (!ctx) return {};
  return {
    candidateIds: ctx.candidateIds,
    stremioId: ctx.stremioId ?? undefined,
    filename: ctx.filename ?? undefined,
    videoHash: ctx.videoHash ?? undefined,
    videoSize: ctx.videoSize ?? undefined,
  };
}

export function publishSubtitleContext(ctx: SubtitleContentContext | null): void {
  if (same(current, ctx)) return;
  current = ctx;
  listeners.forEach((l) => l());
}

export function useSubtitleContext(): SubtitleContentContext | null {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => current,
    () => null,
  );
}
