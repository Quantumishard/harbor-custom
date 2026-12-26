import { markStreamDead, PASSING_TTL_MS, STUB_TTL_MS } from "@/lib/dead-streams";
import type { PickerOptions, PlayEpisode, PlayerSrc } from "@/lib/view";

type OpenPicker = (meta: PlayerSrc["meta"], episode?: PlayEpisode, opts?: PickerOptions) => void;

/** A clear no from the provider. Asked too often or too slowly is none. */
const refused = (httpStatus: number) =>
  httpStatus >= 400 && httpStatus < 500 && httpStatus !== 408 && httpStatus !== 429;

/** Keeps autoplay away from a source that failed: for hours when the provider refused it. */
export function markSourceDead(src: PlayerSrc, httpStatus = 0): void {
  // Without a network every source fails.
  if (!src.streamRef || navigator.onLine === false) return;
  // The list knows a source without a torrent by its own address, not by the one that plays.
  const source = { ...src.streamRef, url: src.historyUrl ?? src.url };
  markStreamDead(source, "load-failed", refused(httpStatus) ? STUB_TTL_MS : PASSING_TTL_MS);
}

/** Leaves the player and lets the list pick the source after this one. */
export function openNextSource(
  src: PlayerSrc,
  exitPlayback: () => void,
  openPicker: OpenPicker,
  startPositionMs = src.startPositionMs,
): void {
  exitPlayback();
  openPicker(src.meta, src.episode, {
    autoPlay: true,
    attempt: (src.attempt ?? 0) + 1,
    resume: src.resume,
    queueItemId: src.queueItemId,
    startPositionMs,
  });
}
