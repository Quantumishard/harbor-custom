import { markPlaybackTrace } from "@/lib/perf/playback-trace";
import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import type { PlayerBridge } from "@/lib/player/bridge";
import { cloudWriteId } from "@/lib/stremio";
import {
  getPlaybackPosition,
  getPlaybackStatus,
  subscribePlaybackClock,
} from "@/lib/player/playback-clock";
import { prefetchResumeStart, resolveStartMs } from "@/lib/player/resume-start";
import type { PlayerSrc } from "@/lib/view";
import { videoIdFor } from "./use-stremio-sync";
import { useSettings } from "@/lib/settings";
import { playbackStartupProfile } from "@/lib/player/startup-profile";
import { isLivePlaybackSrc } from "@/lib/player/live-src";
import { releaseStreamProxy, retainStreamProxy } from "@/lib/stream-proxy";
import { playerLoadIdentity } from "@/lib/player/load-identity";
import { isPlaybackActorCurrent } from "@/lib/playback-history";
import { initialTrackSelector } from "@/lib/player/track-preferences";
import { isAnimePlayback, watchedThreshold } from "@/lib/watched-threshold";

const RESUME_PROMPT_MIN_SEC = 30;

/** Where each opening was last seen: a place handed over is only where its first load starts. */
const lastPlace = new WeakMap<PlayerSrc, number>();

export function useBridgeLoad(params: {
  bridgeRef: RefObject<PlayerBridge | null>;
  inRoomRef: RefObject<boolean>;
  isHostRef: RefObject<boolean>;
  bridgeReady: boolean;
  bridgeKey: string;
  src: PlayerSrc;
  androidSrc?: PlayerSrc;
  transcodedUrl: string | null;
  season: number | undefined;
  episode: number | undefined;
  authKey: string | null;
}): {
  pendingResumeSec: number | null;
  acknowledgeResume: (action: "resume" | "start-over") => void;
  pendingSeekSec: number | null;
  initialSeek: boolean;
  startPaused: boolean;
  clearPendingSeek: () => void;
  sourceKey: string;
  resumeReady: boolean;
} {
  const {
    bridgeRef,
    inRoomRef,
    isHostRef,
    bridgeReady,
    bridgeKey,
    src,
    transcodedUrl,
    season,
    episode,
    authKey,
  } = params;

  const { settings } = useSettings();
  const restartThresholdRatio = watchedThreshold(settings, isAnimePlayback(src), 85) / 100;
  const resumePromptRef = useRef(settings.resumePrompt);
  resumePromptRef.current = settings.resumePrompt;
  const resumePlaybackRef = useRef(settings.resumePlayback);
  resumePlaybackRef.current = settings.resumePlayback;

  const lastLoadedUrlRef = useRef<string | null>(null);
  const firstLoadRef = useRef(true);
  const [pendingResumeSec, setPendingResumeSec] = useState<number | null>(null);
  const [pendingSeekSec, setPendingSeekSec] = useState<number | null>(null);
  const [initialSeek, setInitialSeek] = useState(false);
  const [readyLoadKey, setReadyLoadKey] = useState<string | null>(null);
  const ackRef = useRef<((action: "resume" | "start-over") => void) | null>(null);
  const srcRef = useRef(src);
  srcRef.current = src;
  const sourceIdentity = playerLoadIdentity(src, transcodedUrl ?? src.url, season, episode);
  const sourceKey = `${bridgeKey}|${sourceIdentity}`;

  const restart = useRef<{ identity: string; seconds: number; paused: boolean } | null>(null);
  const [startPaused, setStartPaused] = useState(src.startPaused === true);
  const android = !!params.androidSrc;
  // Read the old clock before usePlayerBridge's passive cleanup resets it.
  useLayoutEffect(() => {
    if (!android) return;
    return () => {
      if (lastLoadedUrlRef.current !== sourceKey) return;
      const status = getPlaybackStatus();
      if (status !== "paused" && status !== "playing") return;
      restart.current = {
        identity: sourceIdentity,
        seconds: getPlaybackPosition(),
        paused: status === "paused",
      };
      lastLoadedUrlRef.current = null;
    };
  }, [android, sourceKey, sourceIdentity]);

  const sourceKeyRef = useRef(sourceKey);
  sourceKeyRef.current = sourceKey;
  useEffect(
    () =>
      subscribePlaybackClock(() => {
        const sec = getPlaybackPosition();
        if (sec > 0 && lastLoadedUrlRef.current === sourceKeyRef.current)
          lastPlace.set(srcRef.current, sec * 1000);
      }),
    [],
  );

  useEffect(() => {
    const sessionId = src.proxySessionId;
    if (!sessionId) return;
    retainStreamProxy(sessionId);
    return () => {
      releaseStreamProxy(sessionId);
    };
  }, [src.proxySessionId]);

  // Start the account lookup while the native player is being prepared. The
  // resolver shares this request and still chooses the position before load.
  useEffect(() => {
    if (
      isLivePlaybackSrc(src) ||
      src.startFromZero ||
      src.startPositionMs != null ||
      (!settings.resumePlayback && !settings.resumePrompt)
    ) {
      return;
    }
    prefetchResumeStart({
      metaId: src.meta.id,
      authKey,
      imdbId: src.imdbId ?? null,
      imdbVerified: src.imdbIdVerified === true,
    });
  }, [
    sourceIdentity,
    authKey,
    src.meta.id,
    src.imdbId,
    src.imdbIdVerified,
    src.startFromZero,
    src.startPositionMs,
    settings.resumePlayback,
    settings.resumePrompt,
  ]);

  useEffect(() => {
    if (!bridgeReady) return;
    const bridge = bridgeRef.current;
    if (!bridge) return;
    const loadKey = sourceKey;
    if (lastLoadedUrlRef.current === loadKey) return;
    setPendingResumeSec(null);
    setPendingSeekSec(null);
    setInitialSeek(false);
    ackRef.current = null;
    const isFirstLoad = firstLoadRef.current;
    const isAutoRetry = (src.attempt ?? 0) > 0;
    const isLive = isLivePlaybackSrc(src);
    const resume = !isLive && restart.current?.identity === sourceIdentity ? restart.current : null;
    const media = resume && params.androidSrc ? params.androidSrc : src;
    const playUrl = media === src ? (transcodedUrl ?? src.url) : media.url;
    const paused = resume?.paused ?? src.startPaused === true;
    let cancelled = false;
    const isCurrent = () =>
      !cancelled && (!media.continuation || isPlaybackActorCurrent(media.continuation.actor));
    (async () => {
      const openingVid = videoIdFor(
        src,
        cloudWriteId(src.meta.id, src.imdbId ?? null, src.imdbIdVerified === true),
      );
      const resumeIdentity = {
        metaId: src.meta.id,
        authKey,
        imdbId: src.imdbId ?? null,
        imdbVerified: src.imdbIdVerified === true,
      };
      const shouldResolveResume =
        !resume &&
        !isLive &&
        !src.startFromZero &&
        src.startPositionMs == null &&
        (resumePlaybackRef.current || resumePromptRef.current);
      if (shouldResolveResume) markPlaybackTrace(src.playbackTraceId, "resume-start");
      const resumePromise = !shouldResolveResume
        ? Promise.resolve({ ms: 0, fromRemote: false, finished: false })
        : resolveStartMs({
            ...resumeIdentity,
            season,
            episode,
            openingVid,
            finishRatio: restartThresholdRatio,
          });
      let resolved: Awaited<typeof resumePromise>;
      try {
        resolved = await resumePromise;
        if (shouldResolveResume) markPlaybackTrace(src.playbackTraceId, "resume-ready");
      } catch (e) {
        if (isCurrent()) console.warn("[player] resume lookup failed", e);
        return;
      }
      if (!isCurrent()) return;
      const startMs =
        src.startPositionMs == null ? resolved.ms : (lastPlace.get(src) ?? src.startPositionMs);
      const runtimeMin = src.episode?.runtime ?? null;
      const durationMs = runtimeMin && runtimeMin > 0 ? runtimeMin * 60_000 : 0;
      const finishedNearEnd =
        resolved.finished || (durationMs > 0 && startMs / durationMs >= restartThresholdRatio);
      // A source replacement (for example a home-server quality switch) carries
      // an explicit position and must preserve it regardless of the user's
      // automatic resume preference. That preference only governs stored resume
      // progress when opening an item normally.
      const hasExplicitStart = !!resume || src.startPositionMs != null;
      const startSec =
        resume?.seconds ??
        (isLive || src.startFromZero
          ? 0
          : (hasExplicitStart
              ? startMs
              : !resumePlaybackRef.current || finishedNearEnd
                ? 0
                : startMs) / 1000);
      const guestInRoom = inRoomRef.current && !isHostRef.current;
      const eligibleForPrompt =
        isFirstLoad &&
        !isAutoRetry &&
        !isLive &&
        resumePromptRef.current &&
        startSec > RESUME_PROMPT_MIN_SEC &&
        !guestInRoom;
      if (eligibleForPrompt || (!guestInRoom && (hasExplicitStart ? startSec > 0 : startSec > 5))) {
        markPlaybackTrace(src.playbackTraceId, "resume.position-pending");
      }
      try {
        await bridge.load({
          url: playUrl,
          selectInitialTracks: initialTrackSelector(media, settings),
          traceId: src.playbackTraceId,
          startupProfile: playbackStartupProfile(media.streamRef),
          subtitles: media.subtitles,
          notWebReady: media.notWebReady,
          isLive,
          headers: media.headers,
          title: [src.title, src.subtitle].filter(Boolean).join(" - "),
          startPaused: eligibleForPrompt || paused || guestInRoom,
          // Supply resume to the initial load so mpv/HTML5 never start at zero
          // while a later seek races automatic intro skipping.
          startAtSec:
            !guestInRoom && !eligibleForPrompt && (hasExplicitStart ? startSec > 0 : startSec > 5)
              ? startSec
              : undefined,
        });
      } catch (e) {
        if (isCurrent()) console.warn("[player] load failed", e);
        return;
      }
      if (!isCurrent()) return;
      restart.current = null;
      setStartPaused(paused);
      lastLoadedUrlRef.current = loadKey;
      firstLoadRef.current = false;
      setReadyLoadKey(loadKey);
      if (eligibleForPrompt) {
        bridge.pause("resume-prompt");
        setPendingResumeSec(startSec);
        ackRef.current = (action) => {
          ackRef.current = null;
          setInitialSeek(false);
          setPendingResumeSec(null);
          if (!isCurrent()) return;
          if (action === "resume") {
            setPendingSeekSec(startSec);
          } else {
            setPendingSeekSec(0);
          }
        };
        return;
      }
      if (!guestInRoom && (hasExplicitStart ? startSec > 0 : startSec > 5)) {
        // Observe the initial seek before enabling auto-skip; do not issue it twice.
        const caps = bridge.capabilities();
        setInitialSeek(caps.engine === "mpv" && !caps.external);
        setPendingSeekSec(startSec);
        return;
      }
      if (!inRoomRef.current && !paused) {
        bridge.play({ reason: "load" }).catch(() => {});
      } else if (paused) {
        bridge.pause("start-paused");
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    bridgeReady,
    bridgeKey,
    sourceIdentity,
    src.url,
    src.notWebReady,
    src.playbackTraceId,
    src.meta.id,
    src.subtitles,
    src.startPositionMs,
    src.startPaused,
    season,
    episode,
    transcodedUrl,
    authKey,
    restartThresholdRatio,
  ]);

  const acknowledgeResume = (action: "resume" | "start-over") => {
    ackRef.current?.(action);
  };

  const clearPendingSeek = () => {
    // Called only after the bridge reports the requested playback position.
    markPlaybackTrace(src.playbackTraceId, "resume.position-confirmed");
    setPendingSeekSec(null);
  };

  return {
    pendingResumeSec: readyLoadKey === sourceKey ? pendingResumeSec : null,
    acknowledgeResume,
    pendingSeekSec: readyLoadKey === sourceKey ? pendingSeekSec : null,
    clearPendingSeek,
    initialSeek,
    startPaused,
    sourceKey,
    resumeReady:
      bridgeReady &&
      readyLoadKey === sourceKey &&
      pendingResumeSec == null &&
      pendingSeekSec == null,
  };
}
