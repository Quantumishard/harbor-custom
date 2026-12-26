import { selectionContextForMetaType } from "@/lib/streams/selection";
import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import type { PlayerBridge, PlayerSnapshot } from "@/lib/player/bridge";
import { getPlaybackPosition, usePlaybackFlag } from "@/lib/player/playback-clock";
import { isLivePlaybackSrc } from "@/lib/player/live-src";
import { isLocalUrl } from "@/lib/player/local-url";
import { pinPickerCache, unpinPickerCache } from "@/lib/picker-cache";
import { readResumeMs } from "@/lib/resume";
import { SHORT_PLAYBACK_SEC } from "@/lib/dead-streams";
import { savePlayback, type PlaybackEntry } from "@/lib/playback-history";
import { resolveStream } from "@/lib/streams/resolve";
import type { ScoredStream } from "@/lib/streams/types";
import { registerStreamProxy, unregisterStreamProxy } from "@/lib/stream-proxy";
import { playbackStartupProfile } from "@/lib/player/startup-profile";
import { resolvePlaybackRedirect } from "@/lib/streams/playback-redirect";
import { playbackFileHints } from "@/lib/subtitles/file-hints";
import type { PlayerSrc } from "@/lib/view";
import type { DebridStore } from "@/lib/debrid/types";

type ChosenSourceHandler = (
  meta: PlayerSrc["meta"],
  episode: PlayerSrc["episode"],
  entry: Omit<PlaybackEntry, "savedAt">,
) => void;

let checkShownThisSession = false;

export function useStreamSwitcher(params: {
  bridgeRef: RefObject<PlayerBridge | null>;
  src: PlayerSrc;
  snap: PlayerSnapshot;
  debrids: DebridStore[];
  /** Shared with recovery: a new load takes ownership of the bridge. */
  loadStateRef?: RefObject<{ token: number; switching: boolean; committed: boolean }>;
  /** Told the source of a switch once the player has taken it. */
  onSourceChosen?: ChosenSourceHandler;
}) {
  const { bridgeRef, src, snap, debrids, loadStateRef } = params;
  const snapRef = useRef(snap);
  snapRef.current = snap;
  const onSourceChosenRef = useRef(params.onSourceChosen);
  onSourceChosenRef.current = params.onSourceChosen;
  // An in-place episode change keeps this hook mounted, so a swap reads the current episode, not the first one.
  const srcRef = useRef(src);
  srcRef.current = src;

  const checkShownRef = useRef(false);
  const [streamCheckOpen, setStreamCheckOpen] = useState(false);
  // A file opened over HTTP still has a local identity. Neither files
  // nor pasted URLs have a catalog picker to offer another stream.
  const canCheckStream = !isLocalUrl(src.url) && !/^(?:iptv|local|url):/.test(src.meta.id);
  const startedEnough = usePlaybackFlag(() => getPlaybackPosition() >= 1.5);
  useEffect(() => {
    checkShownRef.current = false;
    setStreamCheckOpen(false);
  }, [src.url]);
  useEffect(() => {
    if (checkShownRef.current) return;
    if (checkShownThisSession) return;
    if (!canCheckStream) return;
    if (snap.status !== "playing" || !startedEnough) return;
    checkShownRef.current = true;
    checkShownThisSession = true;
    setStreamCheckOpen(true);
  }, [snap.status, startedEnough, src.url, canCheckStream]);
  useEffect(() => {
    if (!streamCheckOpen) return;
    const t = window.setTimeout(() => setStreamCheckOpen(false), 5500);
    return () => window.clearTimeout(t);
  }, [streamCheckOpen]);

  const [switcherOpen, setSwitcherOpen] = useState(false);
  const [swapResolvingKey, setSwapResolvingKey] = useState<string | null>(null);
  const [liveUrl, setLiveUrl] = useState(src.url);
  const [liveHistoryUrl, setLiveHistoryUrl] = useState(src.historyUrl ?? src.url);
  const [liveStreamRef, setLiveStreamRef] = useState(src.streamRef);
  const [liveNotWebReady, setLiveNotWebReady] = useState<boolean | undefined>(src.notWebReady);
  const [liveSubtitles, setLiveSubtitles] = useState<PlayerSrc["subtitles"]>(src.subtitles);
  const [liveTranscode, setLiveTranscode] = useState<string | null>(null);
  const swapAcRef = useRef<AbortController | null>(null);
  const swapRequestSeqRef = useRef(0);
  const pendingRequestsRef = useRef<Set<AbortController>>(new Set());
  const loadChainRef = useRef<Promise<void>>(Promise.resolve());
  const loadSequenceRef = useRef(0);
  useEffect(() => {
    setLiveUrl(src.url);
    setLiveHistoryUrl(src.historyUrl ?? src.url);
    setLiveStreamRef(src.streamRef);
    setLiveNotWebReady(src.notWebReady);
    setLiveSubtitles(src.subtitles);
    setLiveTranscode(null);
    // A new item/episode is a committed source of its own: cancel any swap that
    // belonged to the old one and mark the new source unswitched.
    swapRequestSeqRef.current += 1;
    for (const pending of pendingRequestsRef.current) pending.abort();
    pendingRequestsRef.current.clear();
    swapAcRef.current?.abort();
    swapAcRef.current = null;
    setSwapResolvingKey(null);
    if (loadStateRef) {
      loadStateRef.current.switching = false;
      loadStateRef.current.committed = false;
    }
  }, [
    src.meta.id,
    src.episode?.season,
    src.episode?.episode,
    src.continuation?.id,
    src.url,
    src.historyUrl,
    src.streamRef,
    src.notWebReady,
    loadStateRef,
  ]);
  useEffect(() => {
    const pending = pendingRequestsRef.current;
    return () => {
      // Unmount must not let a resolving switch reach load or savePlayback.
      swapRequestSeqRef.current += 1;
      for (const request of pending) request.abort();
      pending.clear();
      swapAcRef.current?.abort();
    };
  }, []);

  const switchProxySessionRef = useRef<string | null>(null);

  // Pin this item's streams in the picker cache for the whole playback session
  // so they survive the 30-min stale sweep. Without this, opening the switcher
  // after watching a while found a cold cache and fell back to the full picker.
  useEffect(() => {
    pinPickerCache(src.meta, src.episode);
    return () => unpinPickerCache(src.meta, src.episode);
  }, [src.meta, src.episode]);

  // Always open the in-place switcher overlay. NEVER navigate to the full
  // picker from here: that unmounts the player and stops the movie, which is
  // the "switching stream kicked me out of the movie" bug. The pinned cache
  // above keeps this item's streams available for the overlay.
  const pickAnother = useCallback(() => {
    setSwitcherOpen(true);
  }, []);

  const onSwitchStream = useCallback(
    async (stream: ScoredStream) => {
      const src = srcRef.current;
      const key = stream.infoHash ?? stream.url ?? `${stream.addonId}:${stream.title ?? ""}`;
      setSwapResolvingKey(key);
      const requestId = ++swapRequestSeqRef.current;
      const ac = new AbortController();
      // A newer request cancels older resolving requests, but never an owning load.
      for (const pending of pendingRequestsRef.current) pending.abort();
      pendingRequestsRef.current.clear();
      pendingRequestsRef.current.add(ac);
      // Resolution may be superseded by a newer request; a load already owning
      // the bridge is only cancelled when a newer switch is ready to load.
      const superseded = () => ac.signal.aborted || swapRequestSeqRef.current !== requestId;
      try {
        const hint = src.episode
          ? { season: src.episode.season ?? null, episode: src.episode.episode ?? null }
          : undefined;
        const selection = selectionContextForMetaType(src.meta.type, stream, hint);
        const r = await resolveStream(
          stream,
          debrids,
          ac.signal,
          true,
          false,
          hint,
          true,
          true,
          selection,
        );
        if (superseded()) {
          if (swapRequestSeqRef.current === requestId) setSwapResolvingKey(null);
          return;
        }
        if (!r.ok) {
          console.warn(`[player] stream swap failed: ${r.code}`);
          if (swapRequestSeqRef.current === requestId) setSwapResolvingKey(null);
          return;
        }
        let playUrl = r.data.url;
        if (r.via === "direct") {
          playUrl = await resolvePlaybackRedirect({
            url: playUrl,
            headers: r.data.headers,
            signal: ac.signal,
          });
          if (superseded()) {
            if (swapRequestSeqRef.current === requestId) setSwapResolvingKey(null);
            return;
          }
        }
        let nextProxySessionId: string | null = null;
        const hasProxyHeaders = !!r.data.headers && Object.keys(r.data.headers).length > 0;
        if (hasProxyHeaders) {
          try {
            const proxied = await registerStreamProxy(r.data.url, r.data.headers);
            playUrl = proxied.url;
            nextProxySessionId = proxied.sessionId;
          } catch {
            if (swapRequestSeqRef.current === requestId) setSwapResolvingKey(null);
            return;
          }
        }
        // A newer request may have superseded this one while the proxy was created.
        if (superseded()) {
          if (nextProxySessionId) void unregisterStreamProxy(nextProxySessionId).catch(() => {});
          if (swapRequestSeqRef.current === requestId) setSwapResolvingKey(null);
          return;
        }
        const b = bridgeRef.current;
        if (!b) {
          if (nextProxySessionId) void unregisterStreamProxy(nextProxySessionId).catch(() => {});
          if (swapRequestSeqRef.current === requestId) setSwapResolvingKey(null);
          return;
        }
        // Take ownership only when this switch is ready to load. Until then a
        // source already loading keeps its chance to commit if this one fails.
        const previousAc = swapAcRef.current;
        swapAcRef.current = ac;
        pendingRequestsRef.current.delete(ac);
        if (previousAc && previousAc !== ac) previousAc.abort();
        // This load owns the bridge from here: an in-flight recovery of the
        // previous source must not write over it or claim its errors.
        const loadToken = loadStateRef ? (loadStateRef.current.token += 1) : 0;
        if (loadStateRef) loadStateRef.current.switching = true;
        const ownsLoad = () =>
          !ac.signal.aborted &&
          swapAcRef.current === ac &&
          (!loadStateRef || loadStateRef.current.token === loadToken);
        const releaseLoad = () => {
          if (nextProxySessionId) void unregisterStreamProxy(nextProxySessionId).catch(() => {});
          if (loadStateRef && loadStateRef.current.token === loadToken)
            loadStateRef.current.switching = false;
          if (swapRequestSeqRef.current === requestId) setSwapResolvingKey(null);
        };
        const sequence = ++loadSequenceRef.current;
        const runLoad = async (): Promise<boolean> => {
          // A newer switch may have queued in front of this load; never touch the
          // bridge for a superseded load.
          if (sequence !== loadSequenceRef.current || !ownsLoad()) return false;
          try {
            const current = getPlaybackPosition();
            const savedSec =
              readResumeMs(src.meta.id, src.episode?.season, src.episode?.episode) / 1000;
            const curDur = snapRef.current.durationSec;
            const currentIsStub = curDur > 0 && curDur < SHORT_PLAYBACK_SEC;
            const resumeAt = !currentIsStub && current > 5 ? current : savedSec;
            await b.load({
              url: playUrl,
              subtitles: r.data.subtitles,
              notWebReady: r.data.notWebReady,
              // The bridge no longer infers liveness from notWebReady, so the swap has
              // to classify the stream it is about to load the same way the picker does.
              isLive: isLivePlaybackSrc({ meta: src.meta, streamRef: { addonId: stream.addonId } }),
              startAtSec: resumeAt > 5 ? resumeAt : undefined,
              startupProfile: playbackStartupProfile(stream),
            });
            // The newer switch owns the bridge if it started during the load.
            if (!ownsLoad()) return false;
            await b.play({ reason: "stream-switch" }).catch(() => {});
            return true;
          } catch (e) {
            console.warn("[player] stream swap failed", e);
            return false;
          }
        };
        // Serialize native loads: an older switch must not issue loadfile after a
        // newer one. A superseded queued load is skipped before touching the bridge.
        const queued = loadChainRef.current.catch(() => {}).then(runLoad);
        loadChainRef.current = queued.then(() => {});
        if (!(await queued) || !ownsLoad()) {
          releaseLoad();
          return;
        }
        const previousProxySessionId = switchProxySessionRef.current;
        switchProxySessionRef.current = nextProxySessionId;
        if (previousProxySessionId) {
          void unregisterStreamProxy(previousProxySessionId).catch(() => {});
        }
        setLiveUrl(playUrl);
        setLiveHistoryUrl(r.data.url);
        setLiveNotWebReady(r.data.notWebReady ?? src.notWebReady);
        setLiveSubtitles(r.data.subtitles);
        setLiveTranscode(null);
        if (loadStateRef && loadStateRef.current.token === loadToken) {
          loadStateRef.current.switching = false;
          loadStateRef.current.committed = true;
        }
        setLiveStreamRef({
          selection,
          fileIdentity: r.data.fileIdentity,
          resolvedFilename:
            r.data.filename ??
            stream.behaviorHints?.filename ??
            stream.behaviorHints?.fileName ??
            null,
          infoHash: stream.infoHash ?? null,
          fileIdx: r.data.fileIdx ?? stream.fileIdx ?? null,
          addonId: stream.addonId ?? null,
          name: stream.name ?? null,
          addonName: stream.addonName ?? null,
          title: stream.title ?? null,
          parsedTitle: stream.parsedTitle ?? null,
          resolution: stream.resolution ?? null,
          releaseGroup: stream.releaseGroupNormalized ?? null,
          source: stream.source ?? null,
          audioLanguages: stream.audioLanguages ?? null,
          size: stream.size ?? null,
          ...playbackFileHints(stream, r.data),
          bingeGroup: stream.behaviorHints?.bingeGroup ?? null,
          cachedSlugs: Object.entries(stream.cached ?? {})
            .filter(([, v]) => v === true)
            .map(([k]) => k),
        });
        if (src.meta.id && !src.meta.id.startsWith("iptv:")) {
          const entry = {
            infoHash: stream.infoHash ?? null,
            fileIdx: r.data.fileIdx ?? stream.fileIdx ?? null,
            addonId: stream.addonId ?? null,
            url: r.data.url,
            title: src.meta.name,
            parsedTitle: stream.parsedTitle ?? null,
            resolution: stream.resolution ?? null,
            releaseGroup: stream.releaseGroupNormalized ?? null,
            source: stream.source ?? null,
            audioLanguages: stream.audioLanguages ?? null,
            size: stream.size ?? null,
            bingeGroup: stream.behaviorHints?.bingeGroup ?? null,
            cachedSlugs: Object.entries(stream.cached ?? {})
              .filter(([, v]) => v === true)
              .map(([k]) => k),
          };
          savePlayback(src.meta.id, entry, src.episode?.season, src.episode?.episode);
          onSourceChosenRef.current?.(src.meta, src.episode, entry);
        }
        if (swapRequestSeqRef.current === requestId) {
          setSwapResolvingKey(null);
          setSwitcherOpen(false);
          checkShownRef.current = false;
          setStreamCheckOpen(false);
        }
      } catch (e) {
        // A rejected resolve/redirect must not leave the switcher spinning.
        console.warn("[player] stream swap failed", e);
        if (swapRequestSeqRef.current === requestId) setSwapResolvingKey(null);
      } finally {
        pendingRequestsRef.current.delete(ac);
      }
    },
    [debrids],
  );

  useEffect(
    () => () => {
      swapAcRef.current?.abort();
      if (switchProxySessionRef.current) {
        void unregisterStreamProxy(switchProxySessionRef.current).catch(() => {});
      }
    },
    [],
  );

  return {
    streamCheckOpen,
    setStreamCheckOpen,
    switcherOpen,
    setSwitcherOpen,
    swapResolvingKey,
    liveUrl,
    liveHistoryUrl,
    liveStreamRef,
    liveNotWebReady,
    liveSubtitles,
    liveTranscode,
    setLiveTranscode,
    pickAnother,
    onSwitchStream,
  };
}
