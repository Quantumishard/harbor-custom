import { useEffect, useRef, type RefObject } from "react";
import type { PlayerSnapshot } from "@/lib/player/bridge";
import { getPlaybackPosition } from "@/lib/player/playback-clock";
import { hasPlaybackStartedForStallCheck, stallWaitMs } from "@/lib/player/stall-wait";
import type { PickerOptions, PlayEpisode, PlayerSrc } from "@/lib/view";
import { markSourceDead, openNextSource } from "../next-source";
import { MAX_AUTORETRY_ATTEMPTS } from "../player-utils";

/**
 * Opt-in: opens the next source when one that autoplay picked has not started within the chosen
 * time. A source that fails belongs to useAutoRetry, which tries to save it first.
 */
export function useNextSource(params: {
  src: PlayerSrc;
  snap: PlayerSnapshot;
  snapRef: RefObject<PlayerSnapshot>;
  inRoom: boolean;
  nextOnStall: boolean;
  stallWaitSec: number | undefined;
  exitPlayback: () => void;
  openPicker: (meta: PlayerSrc["meta"], episode?: PlayEpisode, opts?: PickerOptions) => void;
}) {
  const { src, snap, snapRef, inRoom, nextOnStall, stallWaitSec, exitPlayback, openPicker } =
    params;
  const startedRef = useRef(false);
  useEffect(() => {
    startedRef.current = false;
  }, [src.url]);
  const hasStarted = (s: PlayerSnapshot) =>
    hasPlaybackStartedForStallCheck({
      status: s.status,
      positionSec: getPlaybackPosition(),
      durationSec: s.durationSec,
      firstFrameReady: s.firstFrameReady,
    });
  if (hasStarted(snap)) startedRef.current = true;

  const srcRef = useRef(src);
  srcRef.current = src;
  useEffect(() => {
    if (!nextOnStall || !src.autoFired || src.isLive || inRoom) return;
    const timer = window.setTimeout(() => {
      if (startedRef.current || hasStarted(snapRef.current)) return;
      const s = srcRef.current;
      // The last one stays: useAutoRetry goes on with it and then says that nothing started.
      if ((s.attempt ?? 0) >= MAX_AUTORETRY_ATTEMPTS) return;
      markSourceDead(s);
      openNextSource(s, exitPlayback, openPicker);
    }, stallWaitMs(stallWaitSec));
    return () => window.clearTimeout(timer);
  }, [
    src.url,
    src.isLive,
    src.autoFired,
    nextOnStall,
    stallWaitSec,
    inRoom,
    exitPlayback,
    openPicker,
  ]);
}
