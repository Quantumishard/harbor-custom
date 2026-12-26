import {
  selectionContextForMetaType,
  type FileIdentity,
  type SelectionContext,
} from "@/lib/streams/selection";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type RefObject,
  type SetStateAction,
} from "react";
import type { PlayerBridge, PlayerSnapshot } from "@/lib/player/bridge";
import {
  getPlaybackBuffered,
  getPlaybackPosition,
  subscribePlaybackClock,
  usePlaybackFlag,
} from "@/lib/player/playback-clock";
import { isTruncatedEnd } from "@/lib/player/playback-end";
import { isLocalUrl } from "@/lib/player/local-url";
import { clearOnePickerCache } from "@/lib/picker-cache";
import { resolveViaDebrids } from "@/lib/streams/resolve";
import { registerStreamProxy } from "@/lib/stream-proxy";
import { buildTranscodedUrl, probeStremioServer } from "@/lib/stremio-server";
import type { DebridStore } from "@/lib/debrid/types";
import type { Meta } from "@/lib/cinemeta";
import type { PlayerSrc, PlayEpisode, PickerOptions } from "@/lib/view";
import { isPlaybackActorCurrent } from "@/lib/playback-history";
import { continuationAppliesToSource } from "@/lib/player/continue-playback";
import { playerLoadIdentity } from "@/lib/player/load-identity";
import { markSourceDead, openNextSource } from "../next-source";
import {
  BLACK_SCREEN_GRACE_MS,
  MAX_AUTORETRY_ATTEMPTS,
  NEVER_STARTED_CEILING_MS,
  ROOM_STALL_MS,
  SLOW_LOAD_MS,
  STUCK_AUTORETRY_MS,
} from "../player-utils";
import { GENUINE_FAILURE_WINDOW_MS, type EngineStats } from "@/lib/torrent/engine-stats";

type OpenPicker = (meta: Meta, episode?: PlayEpisode, opts?: PickerOptions) => void;

export type SourceError = {
  status: number;
  host: string;
  exhausted?: boolean;
  /** It had played already. */
  brokeOff?: boolean;
  /** A file on this computer: no provider to blame. */
  local?: boolean;
  /** It opened, but there was no video in it. */
  noVideo?: boolean;
};

function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return "";
  }
}

/**
 * The provider host the viewer picked. Playback may run through the local relay
 * (127.0.0.1), whose address says nothing to the viewer and cannot be checked.
 */
function sourceHost(src: { url: string; historyUrl?: string }): string {
  return hostOf(src.historyUrl ?? "") || hostOf(src.url);
}

/** A verified identity is only usable for the torrent that issued it. */
function verifiedIdentityForRetry(
  identity: FileIdentity | undefined,
  hash: string,
): FileIdentity | undefined {
  if (!identity) return undefined;
  const identityHash = identity.infoHash?.trim().toLowerCase();
  return identityHash === hash.trim().toLowerCase() ? identity : undefined;
}

export function useAutoRetry(params: {
  bridgeRef: RefObject<PlayerBridge | null>;
  src: PlayerSrc;
  snap: PlayerSnapshot;
  stremioServerTranscode: boolean;
  instantPlay: boolean;
  inRoom: boolean;
  debrids: DebridStore[];
  selfFrameReadyRef: RefObject<boolean>;
  exitPlayback: () => void;
  openPicker: OpenPicker;
  engineFailure: boolean;
  isP2pEngine: boolean;
  engineStats: EngineStats | null;
  activeUrlRef?: RefObject<string | null>;
  /** The source actually playing after an in-place stream switch. */
  activeSrcRef?: RefObject<PlayerSrc | null>;
  /** Shared with the switcher: a new load owns the bridge from its token on. */
  loadStateRef?: RefObject<{ token: number; switching: boolean; committed: boolean }>;
  /** Records a switched source's transcode URL so reload/cast/wake follow it. */
  onSwitchedTranscode?: (url: string) => void;
  /** Committed base URL of the active source, before any rescue transcode. */
  activeBaseUrl?: string;
  /** Where the first load was asked to start, until playback got there. */
  pendingStartRef?: RefObject<number | null>;
}) {
  const {
    bridgeRef,
    src,
    snap,
    stremioServerTranscode,
    instantPlay,
    inRoom,
    debrids,
    selfFrameReadyRef,
    exitPlayback,
    openPicker,
    engineFailure,
    isP2pEngine,
    engineStats,
    activeUrlRef,
    activeSrcRef,
    loadStateRef,
    onSwitchedTranscode,
    activeBaseUrl,
    pendingStartRef,
  } = params;
  // Recovery must target what is playing now: a manual switch updates the live
  // source, while `src` stays the originally opened one.
  const activeSrc = () => activeSrcRef?.current ?? src;
  // The source this render belongs to, and the load generation that produced it.
  const active = activeSrc();
  const renderLoadToken = loadStateRef?.current.token ?? 0;
  const openingKey = JSON.stringify([
    playerLoadIdentity(src, src.url, src.episode?.season, src.episode?.episode),
    src.continuation?.id,
  ]);
  // The committed transport URL stays stable while a switched rescue replaces
  // the active URL with its transcode, so that change does not reset budgets.
  const baseUrl = activeBaseUrl ?? active.url;
  // One rescue attempt per committed load generation (and per opening).
  const rescueScope =
    loadStateRef?.current.committed === true ? `switch:${renderLoadToken}` : `open:${openingKey}`;
  // Recovery-only budgets and timers belong to one load: a switched source must
  // not inherit the first source's countdowns or first-frame guards.
  const recoveryKey = JSON.stringify([
    playerLoadIdentity(
      { ...active, url: baseUrl },
      baseUrl,
      active.episode?.season,
      active.episode?.episode,
    ),
    baseUrl,
    renderLoadToken,
  ]);
  // mpv only starts where a load tells it to: a retry that leaves this out loses the resume position.
  const pendingStart = () => pendingStartRef?.current ?? undefined;
  const reloadTarget = () => {
    const src = activeSrc();
    const url = activeUrlRef?.current ?? src.url;
    return {
      url,
      headers: url === src.url ? src.headers : undefined,
      startAtSec: pendingStart(),
    };
  };
  const isLocal = isLocalUrl(active.url);
  const isLive = src.meta.id.startsWith("iptv:");
  const ENGINE_FIRST_FRAME_GRACE_MS = 20_000;
  /**
   * The engine now fails a stream request after ~12 s without a byte from the
   * swarm. Treat a load error after that window as a real source failure instead
   * of a slow start, so the picker moves on instead of waiting for the 20 s
   * first-frame grace.
   */
  const ENGINE_LOAD_ERROR_GRACE_MS = 10_000;
  const ENGINE_HARD_CEILING_MS = 75_000;
  // About ten engine timeouts: a slow swarm we measured needed ~15 s for its first piece.
  const ENGINE_REOPEN_BUDGET_MS = 120_000;
  const ENGINE_COMPLETE_RELOAD_MS = 8_000;
  const ENGINE_COMPLETE_FAILURE_MS = 20_000;
  const urlAtRef = useRef(0);
  const currentOpeningRef = useRef<string | null>(null);
  if (currentOpeningRef.current !== openingKey) {
    currentOpeningRef.current = openingKey;
    urlAtRef.current = Date.now();
  }
  // Another opening, or another source that was chosen in the player.
  const loadKey = `${openingKey}|${renderLoadToken}`;
  const loadKeyRef = useRef<string | null>(null);
  const lastSnapRef = useRef<typeof snap | null>(null);
  if (loadKeyRef.current !== loadKey) {
    if (loadKeyRef.current !== null) lastSnapRef.current = snap;
    loadKeyRef.current = loadKey;
  }
  // Until the new source is loaded, the player still tells of the last one.
  const ofLastSource = lastSnapRef.current === snap;
  // The provider's own answer: the tries that follow go through Harbor and say something else.
  const refusedWithRef = useRef<{ key: string; status: number } | null>(null);
  const noVideoRef = useRef<string | null>(null);
  if (snap.firstFrameReady && snap.status === "playing")
    refusedWithRef.current = noVideoRef.current = null;
  if (snap.errorNoVideo && !isP2pEngine && !ofLastSource) noVideoRef.current = loadKey;
  if (
    snap.errorHttpStatus &&
    !isP2pEngine &&
    !ofLastSource &&
    refusedWithRef.current?.key !== loadKey
  )
    refusedWithRef.current = { key: loadKey, status: snap.errorHttpStatus };
  const refusedWith = () =>
    refusedWithRef.current?.key === loadKey ? refusedWithRef.current.status : 0;
  const snapRef = useRef(snap);
  snapRef.current = snap;
  const engineStatsRef = useRef(engineStats);
  engineStatsRef.current = engineStats;
  const dlRef = useRef({ bytes: 0, at: 0 });

  const hasProgress = usePlaybackFlag(
    () => getPlaybackPosition() > 0.5 || getPlaybackBuffered() > 0.5,
  );
  const startedPlaying = usePlaybackFlag(() => getPlaybackPosition() > 0.5);
  const [slowLoad, setSlowLoad] = useState(false);
  useEffect(() => {
    setSlowLoad(false);
    if (isLocal) return;
    const hasMeaningful = hasProgress || snap.firstFrameReady;
    if (hasMeaningful) return;
    const t = window.setTimeout(() => setSlowLoad(true), SLOW_LOAD_MS);
    return () => window.clearTimeout(t);
  }, [src.url, snap.firstFrameReady, hasProgress, isLocal, recoveryKey]);

  const autoRetriedRef = useRef(false);
  const transcodedTriedRef = useRef(false);
  // The error that asked for the transcode shows until its load begins. It says nothing about it.
  const transcodeOpeningRef = useRef(false);
  const rescueScopeRef = useRef<string | null>(null);
  const sameUrlRetriedRef = useRef(false);
  const proxyRetriedRef = useRef(false);
  const transcodeRescueRef = useRef(false);
  const debridFailoverTriedRef = useRef(false);
  const p2pCompleteReloadedRef = useRef(false);
  const p2pCompleteReloadedAtRef = useRef(0);
  const p2pReopenedAtRef = useRef(0);
  const p2pReopenedProgressRef = useRef(0);
  const liveRetryCountRef = useRef(0);
  const livePlayedRef = useRef(false);
  const truncatedReloadedRef = useRef(false);
  const resumedAfterTruncatedRef = useRef(false);
  const [transcodedUrl, setTranscodedUrl] = useState<string | null>(null);
  const [sourceFailure, setSourceFailure] = useState<{
    openingKey: string;
    error: SourceError;
  } | null>(null);
  const sourceError = sourceFailure?.openingKey === openingKey ? sourceFailure.error : null;
  const setSourceError = useCallback(
    (update: SetStateAction<SourceError | null>) => {
      if (currentOpeningRef.current !== openingKey) return;
      setSourceFailure((previous) => {
        if (currentOpeningRef.current !== openingKey) return previous;
        const current = previous?.openingKey === openingKey ? previous.error : null;
        const error = typeof update === "function" ? update(current) : update;
        return error ? { openingKey, error } : null;
      });
    },
    [openingKey],
  );
  const directContinuationFor = (source: PlayerSrc) =>
    !!source.continuation &&
    !source.homeServer &&
    !source.proxySessionId &&
    !source.streamRef?.infoHash &&
    !isLocalUrl(source.url) &&
    !source.meta.id.startsWith("iptv:") &&
    !isP2pEngine &&
    !inRoom &&
    /^https?:\/\//i.test(source.url);
  const directContinuation = directContinuationFor(src);
  const continuationDecodedRef = useRef(false);
  useEffect(() => {
    continuationDecodedRef.current = false;
  }, [openingKey]);
  useEffect(() => {
    if (snap.firstFrameReady) continuationDecodedRef.current = true;
  }, [snap.firstFrameReady, snap.status]);
  // Another episode opens in the same player: until its own load begins, the clock is still the
  // old file's.
  const oldFileRef = useRef(false);
  useEffect(() => {
    oldFileRef.current = snapRef.current.firstFrameReady;
  }, [openingKey]);
  useEffect(() => {
    if (!snap.firstFrameReady) oldFileRef.current = false;
  }, [snap.firstFrameReady]);
  // Latch "this source actually played" instead of reading the live clock in
  // the error handler: mpv resets time-pos while tearing a failed file down, so
  // the clock can already read zero when the error arrives and the old guard
  // would retry a stream the viewer had been watching for minutes.
  const playedPastStartRef = useRef(false);
  useEffect(() => {
    playedPastStartRef.current = false;
  }, [openingKey]);
  useEffect(() => {
    if (oldFileRef.current) return;
    if (snap.positionSec > 5 || getPlaybackPosition() > 5) playedPastStartRef.current = true;
  }, [snap.positionSec, snap.status]);
  // The last place that was really seen, for the same reason: every way on starts there.
  const placeRef = useRef(0);
  // The same for the source that plays now: another one goes on at the place, but has not played yet.
  const seenRef = useRef(0);
  useEffect(() => {
    placeRef.current = seenRef.current = 0;
    return subscribePlaybackClock(() => {
      const position = getPlaybackPosition();
      if (!(position > 0) || !snapRef.current.firstFrameReady || oldFileRef.current) return;
      placeRef.current = position;
      // While another source is on its way, the clock is still that of the one before.
      if (!loadStateRef?.current.switching) seenRef.current = position;
    });
  }, [openingKey]);
  const placeMs = () =>
    placeRef.current > 0 ? Math.round(placeRef.current * 1000) : src.startPositionMs;
  const stopped = () => snapRef.current.status === "error" || snapRef.current.status === "ended";
  const brokeOff = () => stopped() && (playedPastStartRef.current || seenRef.current > 5);
  const failure = (exhausted = false): SourceError => ({
    status: refusedWith(),
    host: sourceHost(activeSrc()),
    ...(isLocal && { local: true }),
    ...(noVideoRef.current === loadKey && { noVideo: true }),
    ...(brokeOff() ? { brokeOff: true } : exhausted && { exhausted }),
  });
  useEffect(() => {
    setSourceError(null);
    autoRetriedRef.current = false;
    transcodedTriedRef.current = false;
    transcodeOpeningRef.current = false;
    sameUrlRetriedRef.current = false;
    proxyRetriedRef.current = false;
    transcodeRescueRef.current = false;
    debridFailoverTriedRef.current = false;
    p2pCompleteReloadedRef.current = false;
    p2pCompleteReloadedAtRef.current = 0;
    p2pReopenedAtRef.current = 0;
    p2pReopenedProgressRef.current = 0;
    liveRetryCountRef.current = 0;
    livePlayedRef.current = false;
    truncatedReloadedRef.current = false;
    resumedAfterTruncatedRef.current = false;
    dlRef.current = { bytes: 0, at: Date.now() };
    setTranscodedUrl(null);
  }, [openingKey, setSourceError]);

  useEffect(() => {
    if (isLive && hasProgress) livePlayedRef.current = true;
  }, [isLive, hasProgress]);

  useEffect(() => {
    if (!isLive) return;
    if (snap.errorCode == null) return;
    const src = activeSrc();
    const maxAttempts = livePlayedRef.current ? 2 : 1;
    if (liveRetryCountRef.current >= maxAttempts) return;
    const b = bridgeRef.current;
    if (!b) return;
    const attempt = liveRetryCountRef.current + 1;
    const timer = window.setTimeout(
      () => {
        liveRetryCountRef.current = attempt;
        console.warn(`[player] live auto-reconnect attempt ${attempt}/${maxAttempts}`);
        void b.load({
          url: src.url,
          subtitles: src.subtitles,
          notWebReady: src.notWebReady,
          isLive: true,
          headers: src.headers,
        });
      },
      livePlayedRef.current ? 4000 : 1500,
    );
    return () => window.clearTimeout(timer);
  }, [isLive, snap.errorCode, src.url, src.subtitles, src.notWebReady, bridgeRef]);

  /** After "Switch stream" it is the source that plays now, not the one this player was opened with. */
  const markFailed = () => {
    const source = activeSrc();
    const playing = activeUrlRef?.current ?? source.url;
    if (playing === source.url || playing === transcodedUrl) markSourceDead(source, refusedWith());
  };

  const triggerAutoRetry = useCallback(
    (reason: string, terminalFailure = false) => {
      // A switch is loading a new source; errors from the old load are not its.
      if (loadStateRef?.current.switching) return;
      if (autoRetriedRef.current) return;
      const src = activeSrc();
      const directContinuation = directContinuationFor(src);
      const continuation = src.continuation;
      if (
        continuation &&
        (!isPlaybackActorCurrent(continuation.actor) ||
          !continuationAppliesToSource(src, continuation))
      )
        return;
      // An exact-file source never silently changes scope to another candidate.
      if (src.streamRef?.selection?.scope === "file") {
        autoRetriedRef.current = true;
        console.warn(`[player] exact-file source failed: ${reason}; not switching source`);
        setSourceError((prev) => prev ?? failure(true));
        return;
      }
      if (
        directContinuation &&
        continuation &&
        !continuationDecodedRef.current &&
        (snap.errorCode != null || terminalFailure)
      ) {
        autoRetriedRef.current = true;
        clearOnePickerCache(src.meta, src.episode);
        bridgeRef.current?.destroy();
        bridgeRef.current = null;
        openPicker(src.meta, src.episode, {
          autoPlay: false,
          resume: true,
          continuation,
          queueItemId: src.queueItemId,
        });
        return;
      }
      if (isLocalUrl(src.url) && (!stopped() || brokeOff() || (!instantPlay && !inRoom))) {
        console.warn(`[player] local file: skipping auto-retry (${reason})`);
        if (stopped()) setSourceError((prev) => prev ?? failure());
        return;
      }
      if (isLive) {
        console.warn(`[player] live channel: skipping auto-retry (${reason})`);
        return;
      }
      // An explicitly selected source must not be killed by a short startup
      // timer. Signed playback URLs often reject browser probes (CORS) even
      // though mpv can read them, which previously produced a false
      // "No response" error. Keep mpv alive and let the longer startup ceiling
      // or a genuine mpv error own the visible failure state.
      if (!instantPlay && !inRoom) {
        console.warn(`[player] manual source failed (${reason})`);
        // A slow start is no proof against a source somebody chose.
        if (snap.errorCode != null || truncatedReloadedRef.current) markFailed();
        setSourceError((prev) => prev ?? failure());
        return;
      }
      if (!inRoom) markFailed();
      const currentAttempt = src.attempt ?? 0;
      if (currentAttempt >= MAX_AUTORETRY_ATTEMPTS) {
        console.warn(`[player] giving up after ${currentAttempt} attempts (${reason})`);
        if (stopped() || (!isP2pEngine && getPlaybackPosition() < 0.5))
          setSourceError((prev) => prev ?? failure(true));
        return;
      }
      autoRetriedRef.current = true;
      const nextAttempt = currentAttempt + 1;
      console.warn(`[player] ${reason} — retrying with candidate #${nextAttempt}`);
      if (bridgeRef.current) {
        bridgeRef.current.destroy();
        bridgeRef.current = null;
      }
      if (nextAttempt >= 2) {
        clearOnePickerCache(src.meta, src.episode);
      }
      if (inRoom)
        openPicker(src.meta, src.episode, {
          autoPlay: true,
          attempt: nextAttempt,
          startPositionMs: placeMs(),
        });
      else openNextSource(src, exitPlayback, openPicker, placeMs());
    },
    [
      src.attempt,
      src.meta,
      src.episode,
      exitPlayback,
      openPicker,
      transcodedUrl,
      instantPlay,
      isLive,
      inRoom,
      isP2pEngine,
      src.url,
      src.subtitles,
      src.notWebReady,
      src.continuation,
      src.queueItemId,
      directContinuation,
      snap.errorCode,
      setSourceError,
      bridgeRef,
      src.streamRef?.selection?.scope,
      loadStateRef,
      loadKey,
    ],
  );

  useEffect(() => {
    if (!sourceError) return;
    const src = activeSrc();
    if (directContinuationFor(src) && !continuationDecodedRef.current)
      triggerAutoRetry("saved source could not reopen", true);
  }, [sourceError, directContinuation, triggerAutoRetry]);

  useEffect(() => {
    if (snap.errorCode == null) {
      transcodeOpeningRef.current = false;
      return;
    }
    if (transcodeOpeningRef.current) return;
    if (snap.status === "ended") return;
    // A switch owns the bridge while it loads; its predecessor's errors are stale.
    if (loadStateRef?.current.switching) return;
    if (loadStateRef && loadStateRef.current.token !== renderLoadToken) return;
    // Recovery belongs to the source actually playing, not the originally opened one.
    const src = activeSrc();
    const directContinuation = directContinuationFor(src);
    const isLocal = isLocalUrl(src.url);
    if (isLive) {
      console.warn(`[player] live channel: ignoring "${snap.errorCode}", mpv handles reconnection`);
      return;
    }
    if (
      src.continuation &&
      (!isPlaybackActorCurrent(src.continuation.actor) ||
        !continuationAppliesToSource(src, src.continuation))
    )
      return;
    if (directContinuation && !continuationDecodedRef.current) {
      triggerAutoRetry("saved source failed before playback");
      return;
    }
    if (playedPastStartRef.current || seenRef.current > 5 || getPlaybackPosition() > 5) {
      if (truncatedReloadedRef.current)
        triggerAutoRetry("the stream that broke off could not be opened again");
      else {
        console.warn(`[player] error "${snap.errorCode}" in the middle of playback`);
        if (refusedWith()) markFailed();
        setSourceError((prev) => prev ?? failure());
      }
      return;
    }
    if (isP2pEngine && !engineFailure && Date.now() - urlAtRef.current < ENGINE_LOAD_ERROR_GRACE_MS)
      return;
    const recoveryBridge = bridgeRef.current;
    if (!recoveryBridge) return;
    const ac = new AbortController();
    // A recovery belongs to the failed load, never to a later source or bridge.
    const recoverySrc = src;
    const recoveryToken = loadStateRef?.current.token ?? renderLoadToken;
    const sameRecoverySource = (a: PlayerSrc, b: PlayerSrc) =>
      a.url === b.url &&
      (a.historyUrl ?? null) === (b.historyUrl ?? null) &&
      (a.streamRef?.infoHash ?? null) === (b.streamRef?.infoHash ?? null) &&
      (a.streamRef?.fileIdx ?? null) === (b.streamRef?.fileIdx ?? null);
    const current = () =>
      !ac.signal.aborted &&
      bridgeRef.current === recoveryBridge &&
      (!loadStateRef || loadStateRef.current.token === recoveryToken) &&
      sameRecoverySource(activeSrc(), recoverySrc) &&
      (!src.continuation || isPlaybackActorCurrent(src.continuation.actor));
    const retry = () => {
      if (current()) triggerAutoRetry(`playback error "${snap.errorCode}"`);
    };
    const cancel = () => ac.abort();
    // The engine fails a request after 12 s without a first byte so autoplay can move on, but a
    // torrent the viewer picked may only be slow: reopen it while the picked file keeps growing,
    // like a download manager would, within a fixed budget. A torrent busy with other files, or
    // missing the piece, ends on the usual path. An error sooner than the engine's timeout after
    // the last open is not that timeout, so it falls through too.
    const reopenSlowSwarm = () => {
      const now = Date.now();
      const fileProgress = engineStatsRef.current?.streamProgress ?? 0;
      if (!current() || !isP2pEngine || engineFailure || instantPlay || inRoom) return false;
      if (now - urlAtRef.current >= ENGINE_REOPEN_BUDGET_MS) return false;
      if (now - Math.max(urlAtRef.current, p2pReopenedAtRef.current) < ENGINE_LOAD_ERROR_GRACE_MS)
        return false;
      if (fileProgress <= p2pReopenedProgressRef.current) return false;
      console.warn(
        `[player] error "${snap.errorCode}" while the picked file is still loading — reopening`,
      );
      p2pReopenedAtRef.current = now;
      p2pReopenedProgressRef.current = fileProgress;
      void recoveryBridge.load({
        ...reloadTarget(),
        subtitles: src.subtitles,
        notWebReady: src.notWebReady,
      });
      return true;
    };
    const failoverHash = src.streamRef?.infoHash;
    if (failoverHash && debrids.length > 0 && !debridFailoverTriedRef.current) {
      debridFailoverTriedRef.current = true;
      const cached = Object.fromEntries((src.streamRef?.cachedSlugs ?? []).map((s) => [s, true]));
      const hint = src.episode
        ? { season: src.episode.season ?? null, episode: src.episode.episode ?? null }
        : undefined;
      // Keep the context that chose this source; only fall back for sources
      // restored before the contract existed. The original index origin is
      // unknown then, so the fallback must not claim `addon-index`.
      const fallbackSelection: SelectionContext | undefined = selectionContextForMetaType(
        src.meta.type,
        {
          infoHash: failoverHash,
          fileIdx: src.streamRef?.fileIdx ?? undefined,
          behaviorHints: { filename: src.streamRef?.resolvedFilename ?? undefined },
          size: null,
        } as import("@/lib/streams/types").ParsedStream,
        hint,
        { provenance: "fallback" },
      );
      const baseSelection = src.streamRef?.selection ?? fallbackSelection;
      // The provider identity is one unit: never mix it with the declared row,
      // and never keep it for another torrent.
      const verifiedIdentity = verifiedIdentityForRetry(src.streamRef?.fileIdentity, failoverHash);
      const selection = baseSelection
        ? { ...baseSelection, file: verifiedIdentity ?? baseSelection.file }
        : undefined;
      const exactFileRetry = selection?.scope === "file";
      // An exact-file retry asks providers for that file, not the episode's file.
      const retryFileName = exactFileRetry
        ? (selection?.file?.torrentPath ?? selection?.file?.name ?? undefined)
        : (src.streamRef?.resolvedFilename ?? undefined);
      const surfaceExactFileFailure = () => {
        if (!current()) return;
        setSourceError((prev) => prev ?? failure(true));
      };
      void resolveViaDebrids(
        failoverHash,
        src.streamRef?.fileIdx ?? undefined,
        cached,
        debrids,
        ac.signal,
        false,
        {},
        hint,
        true, // The original debrid link failed to open; force fresh resolution.
        retryFileName,
        selection,
      )
        .then(async (r) => {
          if (!current()) return;
          if (r.ok) {
            let url = r.data.url;
            if (r.data.headers && Object.keys(r.data.headers).length > 0) {
              try {
                url = (await registerStreamProxy(r.data.url, r.data.headers)).url;
              } catch {
                /* fall back to the raw debrid url */
              }
            }
            if (!current()) return;
            console.warn(`[player] debrid failover via ${r.via}`);
            void recoveryBridge.load({
              url,
              subtitles: src.subtitles,
              notWebReady: r.data.notWebReady ?? src.notWebReady,
              startAtSec: pendingStart(),
            });
          } else if (!reopenSlowSwarm()) {
            if (exactFileRetry) surfaceExactFileFailure();
            else retry();
          }
        })
        .catch(() => {
          if (!reopenSlowSwarm()) {
            if (exactFileRetry) surfaceExactFileFailure();
            else retry();
          }
        });
      return cancel;
    }
    const answer = refusedWith();
    if (answer === 404 || answer === 410) {
      triggerAutoRetry(`the provider answered ${answer}`);
      return;
    }
    if (reopenSlowSwarm()) return;
    if (!sameUrlRetriedRef.current) {
      sameUrlRetriedRef.current = true;
      const b = bridgeRef.current;
      if (b) {
        console.warn(`[player] error "${snap.errorCode}" before playback — reloading same URL`);
        void b.load({
          ...reloadTarget(),
          subtitles: src.subtitles,
          notWebReady: src.notWebReady,
          isLive,
        });
        return;
      }
    }
    if (
      !proxyRetriedRef.current &&
      !isLocal &&
      !isP2pEngine &&
      /^https?:\/\//i.test(src.url) &&
      !src.url.includes("127.0.0.1")
    ) {
      proxyRetriedRef.current = true;
      const b = bridgeRef.current;
      if (b) {
        console.warn(`[player] error "${snap.errorCode}" — retrying via local stream proxy`);
        void registerStreamProxy(src.url, src.headers)
          .then((p) => {
            if (current())
              void recoveryBridge.load({
                url: p.url,
                subtitles: src.subtitles,
                notWebReady: src.notWebReady,
                startAtSec: pendingStart(),
              });
          })
          .catch(retry);
        return cancel;
      }
    }
    if (
      !transcodeRescueRef.current &&
      !isLocal &&
      !isP2pEngine &&
      /^https?:\/\//i.test(src.url) &&
      !src.url.includes("127.0.0.1")
    ) {
      transcodeRescueRef.current = true;
      const b = bridgeRef.current;
      if (b) {
        console.warn(`[player] error "${snap.errorCode}" — remuxing via ffmpeg`);
        void registerStreamProxy(src.url, src.headers, { transcode: true })
          .then((p) => {
            if (current())
              void recoveryBridge.load({
                url: p.url,
                subtitles: src.subtitles,
                notWebReady: true,
                startAtSec: pendingStart(),
              });
          })
          .catch(retry);
        return cancel;
      }
    }
    const switched = loadStateRef?.current.committed === true;
    const alreadyTranscoded =
      src.url.includes("/hlsv2/") ||
      (switched
        ? rescueScopeRef.current === rescueScope
        : transcodedTriedRef.current || transcodedUrl != null);
    if (
      stremioServerTranscode &&
      (!isP2pEngine || engineFailure) &&
      !alreadyTranscoded &&
      snap.errorCode === "decode"
    ) {
      if (switched) rescueScopeRef.current = rescueScope;
      else transcodedTriedRef.current = true;
      void probeStremioServer()
        .then((ok) => {
          if (!current()) return;
          if (ok) {
            console.warn("[player] decode error - retrying via p2p transcoding");
            if (switched) {
              // A switched source has no useBridgeLoad entry for this URL; keep
              // its transcode on the recovery load path with its own metadata and
              // resume position, and record the URL for reload/cast/wake. Build
              // it from the committed base so a retry cannot transcode output.
              const transcoded = buildTranscodedUrl(baseUrl);
              const positionSec = getPlaybackPosition();
              void recoveryBridge.load({
                url: transcoded,
                subtitles: src.subtitles,
                notWebReady: true,
                headers: src.headers,
                startAtSec: positionSec > 1 ? positionSec : undefined,
              });
              onSwitchedTranscode?.(transcoded);
            } else {
              // useBridgeLoad reloads this bridge once transcodedUrl changes; nothing would replace a destroyed one.
              transcodeOpeningRef.current = true;
              setTranscodedUrl(buildTranscodedUrl(src.url));
            }
          } else {
            retry();
          }
        })
        .catch(retry);
      return cancel;
    }
    triggerAutoRetry(`playback error "${snap.errorCode}"`);
  }, [
    snap.errorCode,
    snap.status,
    triggerAutoRetry,
    stremioServerTranscode,
    transcodedUrl,
    src.url,
    src.subtitles,
    src.notWebReady,
    src.continuation,
    directContinuation,
    bridgeRef,
    isP2pEngine,
    engineFailure,
    instantPlay,
    inRoom,
    loadStateRef,
    renderLoadToken,
    onSwitchedTranscode,
    rescueScope,
    baseUrl,
  ]);

  // Distinguishes a genuine re-truncation after reload from the same EOF re-emitted:
  // any departure from "ended" (loading/playing) after the reload marks the next
  // ended as a real second death, even if it never managed to play.
  useEffect(() => {
    if (snap.status !== "ended") resumedAfterTruncatedRef.current = true;
  }, [snap.status]);

  // Premature EOF: reload the same URL once (sidecar re-registers a fresh session),
  // and only escalate to candidate retry if the reloaded stream also dies.
  useEffect(() => {
    if (snap.status !== "ended") return;
    if (isLive) return;
    const pos = snap.positionSec > 0 ? snap.positionSec : getPlaybackPosition();
    const againAndNoLength = truncatedReloadedRef.current && !(snap.durationSec > 0);
    if (!isTruncatedEnd(snap, pos) && !againAndNoLength) return;
    if (isLocal) {
      triggerAutoRetry("the file ended prematurely");
      return;
    }
    const src = activeSrc();
    const b = bridgeRef.current;
    if (!b) return;
    if (!truncatedReloadedRef.current) {
      truncatedReloadedRef.current = true;
      resumedAfterTruncatedRef.current = false;
      console.warn(
        `[player] stream ended prematurely at ${pos.toFixed(1)}s of ${snap.durationSec.toFixed(1)}s — reloading same URL for a fresh session`,
      );
      void b.load({
        ...reloadTarget(),
        subtitles: src.subtitles,
        notWebReady: src.notWebReady,
        isLive,
        // A premature EOF is a truncated stream, not a new play. Re-open the
        // same URL at the position it died; otherwise the fresh session starts
        // at zero and the viewer loses their place.
        startAtSec: pos > 1 ? pos : undefined,
      });
      return;
    }
    if (!resumedAfterTruncatedRef.current) return;
    triggerAutoRetry("stream ended prematurely again after reload");
  }, [
    snap.status,
    snap.durationSec,
    snap.positionSec,
    triggerAutoRetry,
    isLocal,
    isLive,
    src.url,
    src.subtitles,
    src.notWebReady,
    src.headers,
    bridgeRef,
    recoveryKey,
  ]);

  // The ceiling for a first start has passed long ago by then.
  useEffect(() => {
    if (!truncatedReloadedRef.current || snap.status !== "loading") return;
    const t = window.setTimeout(
      () => triggerAutoRetry("the stream that broke off does not come back"),
      NEVER_STARTED_CEILING_MS,
    );
    return () => window.clearTimeout(t);
  }, [snap.status, triggerAutoRetry]);

  const lastPosRef = useRef({ pos: 0, at: 0, started: false, urlAt: 0 });
  useEffect(() => {
    lastPosRef.current = { pos: 0, at: 0, started: false, urlAt: Date.now() };
  }, [recoveryKey]);
  useEffect(() => {
    if (snap.status !== "playing") {
      lastPosRef.current.at = Date.now();
      lastPosRef.current.pos = getPlaybackPosition();
      lastPosRef.current.started = false;
      return;
    }
    const id = window.setInterval(() => {
      const now = Date.now();
      const ref = lastPosRef.current;
      const pos = getPlaybackPosition();
      if (!ref.started) {
        ref.started = true;
        ref.at = now;
        ref.pos = pos;
        return;
      }
      if (pos > ref.pos + 0.3) {
        ref.pos = pos;
        ref.at = now;
        return;
      }
      if (ref.pos > 5) return;
      const neverStarted = ref.pos < 0.5;
      const graceMs = neverStarted ? 75_000 : 18_000;
      if (now - ref.urlAt < graceMs) return;
      if ((!isP2pEngine || engineFailure) && now - ref.at > graceMs && pos < 5) {
        triggerAutoRetry(
          neverStarted ? "source did not start after 75s" : "position frozen for 18s",
        );
      }
    }, 1000);
    return () => window.clearInterval(id);
  }, [snap.status, triggerAutoRetry, src.url, isP2pEngine, engineFailure, recoveryKey]);

  const noVideoSinceRef = useRef<number | null>(null);
  const videoSeenRef = useRef(false);
  useEffect(() => {
    videoSeenRef.current = false;
    noVideoSinceRef.current = null;
  }, [recoveryKey]);
  // A switched source is a new load: its own retry budget, timers and first-frame
  // guards start fresh without resetting the normal open state.
  useEffect(() => {
    urlAtRef.current = Date.now();
    autoRetriedRef.current = false;
    sameUrlRetriedRef.current = false;
    proxyRetriedRef.current = false;
    transcodeRescueRef.current = false;
    transcodedTriedRef.current = false;
    debridFailoverTriedRef.current = false;
    p2pCompleteReloadedRef.current = false;
    p2pCompleteReloadedAtRef.current = 0;
    p2pReopenedAtRef.current = 0;
    p2pReopenedProgressRef.current = 0;
    truncatedReloadedRef.current = false;
    resumedAfterTruncatedRef.current = false;
    playedPastStartRef.current = false;
    seenRef.current = 0;
    noVideoSinceRef.current = null;
    videoSeenRef.current = false;
    lastPosRef.current = { pos: 0, at: 0, started: false, urlAt: Date.now() };
    setSourceError(null);
  }, [recoveryKey, setSourceError]);
  useEffect(() => {
    const hasVideo = snap.videoWidth > 0 && snap.videoHeight > 0;
    if (hasVideo) {
      videoSeenRef.current = true;
      noVideoSinceRef.current = null;
      return;
    }
    if (snap.status !== "playing") {
      noVideoSinceRef.current = null;
      return;
    }
    // A missing frame before first-frame readiness is a slow start, not a
    // black screen; mpv can already report a playing clock while it decodes.
    if (!snap.firstFrameReady) {
      noVideoSinceRef.current = null;
      return;
    }
    if (videoSeenRef.current) return;
    if (noVideoSinceRef.current == null) {
      noVideoSinceRef.current = Date.now();
      return;
    }
    const graceMs = isP2pEngine
      ? Math.max(BLACK_SCREEN_GRACE_MS, ENGINE_FIRST_FRAME_GRACE_MS)
      : BLACK_SCREEN_GRACE_MS;
    if (Date.now() - noVideoSinceRef.current > graceMs) {
      if (!isP2pEngine || engineFailure) {
        triggerAutoRetry("audio plays but no video frames (black screen)");
      }
    }
  }, [
    snap.status,
    snap.firstFrameReady,
    snap.videoWidth,
    snap.videoHeight,
    triggerAutoRetry,
    src.url,
    isP2pEngine,
    engineFailure,
    recoveryKey,
  ]);

  useEffect(() => {
    if (snap.status === "ended") return;
    if (isP2pEngine && !engineFailure) return;
    if (!instantPlay && !inRoom) return;
    if (snap.durationSec > 0 || getPlaybackPosition() > 1) return;
    const t = window.setTimeout(() => {
      if (snap.durationSec === 0 && getPlaybackPosition() === 0) {
        triggerAutoRetry("stuck on load");
      }
    }, STUCK_AUTORETRY_MS);
    return () => window.clearTimeout(t);
  }, [
    recoveryKey,
    snap.durationSec,
    snap.status,
    triggerAutoRetry,
    isP2pEngine,
    engineFailure,
    instantPlay,
    inRoom,
  ]);

  useEffect(() => {
    if (isLive || isLocal || inRoom || isP2pEngine) return;
    const remaining = NEVER_STARTED_CEILING_MS - (Date.now() - urlAtRef.current);
    const t = window.setTimeout(
      () => {
        const src = activeSrc();
        const directContinuation = directContinuationFor(src);
        const s = snapRef.current;
        if (s.status === "ended") return;
        if (directContinuation) {
          if (continuationDecodedRef.current || s.firstFrameReady) return;
        } else if (s.status === "playing" || s.durationSec > 0 || getPlaybackPosition() > 0) {
          return;
        }
        console.warn(`[player] source never started within ${NEVER_STARTED_CEILING_MS}ms`);
        setSourceError((prev) => prev ?? failure());
      },
      Math.max(0, remaining),
    );
    return () => window.clearTimeout(t);
  }, [recoveryKey, directContinuation, isLive, isLocal, inRoom, isP2pEngine, setSourceError]);

  useEffect(() => {
    if (!sourceError) return;
    // Startup heuristics can fire while the stream is already coming up (mpv
    // reports a live clock before the first frame). Never leave that card on
    // top of playback that is actually running. After a break the last picture and place are
    // still there: only a new load takes that card away.
    const running = sourceError.brokeOff
      ? snap.status === "loading"
      : !stopped() && (snap.firstFrameReady || startedPlaying);
    if (running) setSourceError(null);
  }, [sourceError, snap.status, snap.firstFrameReady, startedPlaying]);

  useEffect(() => {
    if (!inRoom || isLocal || isLive) return;
    if (selfFrameReadyRef.current) return;
    if (snap.status === "ended") return;
    if (snap.videoWidth > 0 && snap.videoHeight > 0) return;
    const t = window.setTimeout(() => {
      if (!selfFrameReadyRef.current && (snap.videoWidth <= 0 || snap.videoHeight <= 0)) {
        if (!isP2pEngine || engineFailure) {
          triggerAutoRetry("room stream produced no video");
        }
      }
    }, ROOM_STALL_MS);
    return () => window.clearTimeout(t);
  }, [
    inRoom,
    isLocal,
    isLive,
    snap.status,
    snap.videoWidth,
    snap.videoHeight,
    triggerAutoRetry,
    src.url,
    selfFrameReadyRef,
    isP2pEngine,
    engineFailure,
    recoveryKey,
  ]);

  useEffect(() => {
    if (!isP2pEngine || snap.status === "ended") return;
    const id = window.setInterval(() => {
      const src = activeSrc();
      if (getPlaybackPosition() > 5) return;
      if ((src.attempt ?? 0) >= MAX_AUTORETRY_ATTEMPTS) return;
      const age = Date.now() - urlAtRef.current;
      if (engineFailure && !debridFailoverTriedRef.current && age >= ENGINE_FIRST_FRAME_GRACE_MS) {
        triggerAutoRetry("engine reports no peers and no download progress");
        return;
      }
      const st = engineStatsRef.current;
      const selectedFileComplete =
        !!st && st.streamLen != null && st.streamLen > 0 && st.streamProgress >= st.streamLen;
      if (
        selectedFileComplete &&
        !snapRef.current.firstFrameReady &&
        snapRef.current.videoWidth <= 0 &&
        getPlaybackPosition() < 0.5
      ) {
        const now = Date.now();
        if (!p2pCompleteReloadedRef.current && age >= ENGINE_COMPLETE_RELOAD_MS) {
          const bridge = bridgeRef.current;
          if (bridge) {
            p2pCompleteReloadedRef.current = true;
            p2pCompleteReloadedAtRef.current = now;
            console.warn("[player] completed P2P file produced no frame — reloading local stream");
            void bridge.load({
              ...reloadTarget(),
              subtitles: src.subtitles,
              notWebReady: src.notWebReady,
            });
            return;
          }
        }
        if (
          p2pCompleteReloadedAtRef.current > 0 &&
          now - p2pCompleteReloadedAtRef.current >= ENGINE_COMPLETE_FAILURE_MS
        ) {
          triggerAutoRetry("completed P2P file produced no video frame");
          return;
        }
      }
      if (st && st.downloaded > dlRef.current.bytes + 65536) {
        dlRef.current = { bytes: st.downloaded, at: Date.now() };
      }
      const progressing =
        !!st &&
        (st.downloadSpeed > 0 ||
          st.unchoked > 0 ||
          (dlRef.current.at > 0 && Date.now() - dlRef.current.at < GENUINE_FAILURE_WINDOW_MS));
      if (
        !progressing &&
        snapRef.current.status !== "paused" &&
        snapRef.current.videoWidth <= 0 &&
        getPlaybackPosition() < 0.5 &&
        age > ENGINE_HARD_CEILING_MS
      ) {
        triggerAutoRetry("engine produced no video within ceiling");
      }
    }, 1000);
    return () => window.clearInterval(id);
  }, [
    isP2pEngine,
    snap.status,
    engineFailure,
    triggerAutoRetry,
    bridgeRef,
    src.url,
    src.subtitles,
    src.notWebReady,
    src.headers,
    recoveryKey,
  ]);

  return {
    slowLoad,
    transcodedUrl,
    sourceError,
    placeMs: placeMs(),
    clearSourceError: () => setSourceError(null),
  };
}
