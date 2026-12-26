import { useEffect, useMemo, useState } from "react";
import type { PlayerSnapshot } from "@/lib/player/bridge";
import {
  durationSettlesIn,
  newDurationGuard,
  progressDuration,
} from "@/lib/player/growing-duration";
import { playerLoadIdentity } from "@/lib/player/load-identity";
import type { PlayerSrc } from "@/lib/view";
import { runtimeMs } from "@/lib/voyage/progress";

/** The playback state that watched marks, resume points and trackers should measure against. */
export function useProgressSnapshot(
  src: PlayerSrc,
  snap: PlayerSnapshot,
  season: number | undefined,
  episode: number | undefined,
): PlayerSnapshot {
  const identity = playerLoadIdentity(src, src.url, season, episode);
  const guard = useMemo(newDurationGuard, [identity]);
  const [, settle] = useState(0);
  const runtimeSec = src.episode?.runtime ? src.episode.runtime * 60 : runtimeMs(src.meta) / 1000;
  const durationSec = progressDuration(
    guard,
    snap.durationSec,
    runtimeSec,
    snap.status === "ended",
    Date.now(),
  );
  useEffect(() => {
    const wait = durationSettlesIn(guard, Date.now());
    if (wait === null) return;
    const timer = window.setTimeout(() => settle((n) => n + 1), wait + 50);
    return () => window.clearTimeout(timer);
  }, [guard, snap.durationSec]);
  return useMemo(
    () => (durationSec === snap.durationSec ? snap : { ...snap, durationSec }),
    [snap, durationSec],
  );
}
