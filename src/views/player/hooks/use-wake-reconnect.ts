import { useEffect, useRef, type RefObject } from "react";
import type { PlayerBridge, PlayerSnapshot } from "@/lib/player/bridge";
import { getPlaybackPosition } from "@/lib/player/playback-clock";
import { isLocalUrl } from "@/lib/player/local-url";
import { isLivePlaybackSrc } from "@/lib/player/live-src";
import type { PlayerSrc } from "@/lib/view";

const WAKE_GAP_MS = 30_000;
const TICK_MS = 2_000;
// The first positions after the gap arrive with the player's next events.
const SETTLE_MS = 1_500;

/**
 * Timers also stop while the app is in the background or its thread is busy. The player went on
 * during those, where a sleeping computer held it still.
 */
export function playedThroughGap(gapMs: number, beforeSec: number, afterSec: number, rate = 1) {
  return afterSec - beforeSec >= (gapMs / 1000) * rate * 0.5;
}

export function useWakeReconnect(params: {
  bridgeRef: RefObject<PlayerBridge | null>;
  src: PlayerSrc;
  snap: PlayerSnapshot;
  activeUrlRef?: RefObject<string | null>;
  loadStateRef?: RefObject<{ token: number; switching: boolean }>;
}) {
  const { bridgeRef, src, snap, activeUrlRef, loadStateRef } = params;
  const srcRef = useRef(src);
  srcRef.current = src;
  const snapRef = useRef(snap);
  snapRef.current = snap;

  useEffect(() => {
    let last = Date.now();
    let lastPos = getPlaybackPosition();
    let settle: number | undefined;
    const playing = () =>
      `${loadStateRef?.current.token}:${activeUrlRef?.current ?? srcRef.current.url}`;
    const reconnect = (gap: number, before: number, held: string) => {
      const s = srcRef.current;
      // Another source was picked since waking; it opens its own connection.
      if (loadStateRef?.current.switching || playing() !== held) return;
      if (isLocalUrl(s.url)) return;
      const snap = snapRef.current;
      if (snap.status === "ended" || snap.status === "idle") return;
      if (snap.durationSec <= 0 && getPlaybackPosition() <= 0) return;
      const b = bridgeRef.current;
      if (!b) return;

      const pos = getPlaybackPosition();
      if (playedThroughGap(gap, before, pos, snap.rate)) return;
      const live = isLivePlaybackSrc(s);
      console.warn(
        `[player] system resumed after ${Math.round(gap / 1000)}s asleep — reconnecting stream`,
      );
      // Reconnect what is playing now; a manual swap carries its headers in its proxy URL, so src headers stay with src.url.
      const url = activeUrlRef?.current ?? s.url;
      void b.load({
        url,
        reconnect: true,
        subtitles: s.subtitles,
        notWebReady: s.notWebReady,
        isLive: live,
        headers: url === s.url ? s.headers : undefined,
        startAtSec: !live && pos > 1 ? pos : undefined,
        startPaused: snap.status === "paused",
      });
    };
    const id = window.setInterval(() => {
      const now = Date.now();
      const gap = now - last;
      const before = lastPos;
      last = now;
      lastPos = getPlaybackPosition();
      if (gap < WAKE_GAP_MS) return;
      window.clearTimeout(settle);
      const held = playing();
      settle = window.setTimeout(() => reconnect(gap, before, held), SETTLE_MS);
    }, TICK_MS);
    return () => {
      window.clearInterval(id);
      window.clearTimeout(settle);
    };
  }, [bridgeRef, activeUrlRef, loadStateRef]);
}
