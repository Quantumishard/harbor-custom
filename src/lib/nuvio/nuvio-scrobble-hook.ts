import { useEffect, useMemo, useRef } from "react";
import { getNuvioAccountId, loadNuvioState } from "./nuvio-client";
import { isNuvioProviderActive, markWatchedInNuvio, pushWatchProgressToNuvio } from "./nuvio-sync";
import {
  getPlaybackPosition,
  subscribePlaybackClock,
  subscribePlaybackCompletion,
} from "@/lib/player/playback-clock";
import { hasSeenSome } from "@/lib/player/just-came";
import { isEndPromptCompletion, PLAYBACK_FINISH_RATIO } from "@/lib/player/playback-end";
import { playerLoadIdentity } from "@/lib/player/load-identity";
import type { PlayerSrc } from "@/lib/view";
import { useSettings } from "@/lib/settings";
import {
  configuredWatchedThreshold,
  isAnimePlayback,
  watchedThreshold,
} from "@/lib/watched-threshold";

const MIN_POSITION_SEC = 6;
const MIN_DURATION_SEC = 150;
const TICK_MS = 30_000;
type Snap = { status: string; positionSec: number; durationSec: number };
type Viewing = {
  src: PlayerSrc;
  identity: string;
  /** Where this one went on with what somebody else was watching, until some of it is seen. */
  cameAt: number | null;
  account: string | null;
  slot: number;
  ready: boolean;
  position: number;
  duration: number;
  lastPushed: number;
  lastAt: number;
  watched: boolean;
  threshold: number;
  configured: number | null;
};

export function useNuvioScrobble({
  src,
  snap,
  season,
  episode,
}: {
  src: PlayerSrc;
  snap: Snap;
  season?: number;
  episode?: number;
}): void {
  const { settings } = useSettings();
  const effSeason = season ?? src.episode?.season;
  const effEpisode = episode ?? src.episode?.episode;
  const identity = playerLoadIdentity(src, src.url, effSeason, effEpisode);
  const account = isNuvioProviderActive() ? getNuvioAccountId() : null;
  const slot = account ? Math.max(1, Math.min(6, loadNuvioState().activeProfileIndex || 1)) : 1;
  const threshold = watchedThreshold(settings, isAnimePlayback(src), 90) / 100;
  const configured = configuredWatchedThreshold(settings, isAnimePlayback(src));
  const previousViewing = useRef<Viewing | null>(null);
  const viewing = useMemo<Viewing>(() => {
    const previous = previousViewing.current;
    const handoff = previous?.identity === identity && previous.ready;
    return {
      src,
      identity,
      cameAt: handoff ? getPlaybackPosition() : null,
      account,
      slot,
      ready: Boolean(handoff),
      position: 0,
      duration: handoff ? previous.duration : 0,
      lastPushed: -1,
      lastAt: 0,
      watched: false,
      threshold,
      configured,
    };
  }, [identity, account, slot]);
  useEffect(() => {
    previousViewing.current = viewing;
  }, [viewing]);
  const owned = () =>
    !!viewing.account && isNuvioProviderActive() && getNuvioAccountId() === viewing.account;
  const push = (force = false, explicit = false) => {
    if (
      !owned() ||
      !viewing.ready ||
      viewing.cameAt != null ||
      viewing.duration < MIN_DURATION_SEC ||
      viewing.position < MIN_POSITION_SEC
    )
      return;
    const reached = explicit || viewing.position / viewing.duration >= viewing.threshold;
    const newlyWatched = reached && !viewing.watched;
    if (
      !newlyWatched &&
      (force
        ? viewing.position === viewing.lastPushed
        : Date.now() - viewing.lastAt < TICK_MS ||
          Math.abs(viewing.position - viewing.lastPushed) < 2)
    )
      return;
    const meta = viewing.src.meta;
    if (newlyWatched) {
      viewing.watched = true;
      // The sync service records these mutations synchronously and serializes its own writes.
      // Never delay the outgoing payload behind a promise that can observe the next source.
      void markWatchedInNuvio(viewing.slot, meta.id, effSeason, effEpisode, meta.name).catch(() => {
        viewing.watched = false;
      });
    }
    viewing.lastAt = Date.now();
    viewing.lastPushed = viewing.position;
    void pushWatchProgressToNuvio(
      viewing.slot,
      meta.id,
      viewing.position,
      viewing.duration,
      effSeason,
      effEpisode,
      { title: meta.name, name: meta.name, poster: meta.poster, background: meta.background },
    ).catch(() => {
      viewing.lastPushed = -1;
    });
  };
  useEffect(() => {
    if (
      snap.status === "loading" ||
      snap.status === "idle" ||
      (snap.positionSec === 0 && snap.durationSec === 0)
    ) {
      viewing.ready = true;
      return;
    }
    if (!viewing.ready) return;
    viewing.src = src;
    viewing.threshold = threshold;
    viewing.configured = configured;
    if (snap.durationSec > 0) viewing.duration = snap.durationSec;
    const position = getPlaybackPosition();
    if (viewing.cameAt == null && position >= MIN_POSITION_SEC) viewing.position = position;
    if (snap.status === "paused" || snap.status === "ended") push(true);
  });
  useEffect(
    () =>
      subscribePlaybackClock(() => {
        if (!viewing.ready) return;
        const position = getPlaybackPosition();
        // The clock stands at 0 while it loads, and begins at the place of the one before.
        if (viewing.cameAt === 0) viewing.cameAt = position;
        if (position < MIN_POSITION_SEC) return;
        const { cameAt, duration, configured } = viewing;
        // Where this PC counts it as watched, which is before Nuvio does.
        const end = duration * (configured == null ? PLAYBACK_FINISH_RATIO : configured / 100);
        if (cameAt != null && !hasSeenSome(cameAt, position, end)) return;
        viewing.cameAt = null;
        viewing.position = position;
      }, true),
    [viewing],
  );
  useEffect(
    () =>
      subscribePlaybackCompletion(({ positionSec, durationSec }) => {
        if (!viewing.ready || !isEndPromptCompletion(positionSec, durationSec, viewing.configured))
          return;
        if (viewing.cameAt != null) return;
        viewing.position = positionSec;
        viewing.duration = durationSec;
        push(true, true);
      }),
    [viewing],
  );
  useEffect(() => {
    if (!viewing.account || snap.status !== "playing") return;
    const id = window.setInterval(() => push(), 1000);
    return () => window.clearInterval(id);
  }, [viewing, snap.status]);
  useEffect(() => {
    if (!viewing.account) return;
    const unload = () => push(true);
    window.addEventListener("pagehide", unload);
    window.addEventListener("beforeunload", unload);
    return () => {
      window.removeEventListener("pagehide", unload);
      window.removeEventListener("beforeunload", unload);
      push(true);
      window.dispatchEvent(new CustomEvent("harbor:playback-session-ended"));
    };
  }, [viewing]);
}
