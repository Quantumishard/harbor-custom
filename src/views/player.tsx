import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { writePlayerPrefs } from "@/lib/player-prefs";
import { nextAudioTrack, stepSubFontSize, trackDisplayName } from "@/lib/player/track-cycle";
import { SportsDockControls } from "./sports/dock-controls";
import { useDockDrag, type DockSpot } from "./sports/use-dock-drag";
import { readEmbedRect } from "@/lib/player/embed-rect";
import { EmbeddedBroadcastPlayer } from "./sports/embedded-broadcast-player";
import { resolveChromeTheme } from "@/lib/theme";
import { consumeBack } from "@/lib/back-intercept";
import { useLocalBackCapability } from "@/lib/use-local-back-capability";
import { playerLoadIdentity } from "@/lib/player/load-identity";
import { useBigPicture } from "@/lib/big-picture";
import { useActiveKid } from "@/lib/profiles";
import { type PlayerBridge } from "@/lib/player/bridge";
import { useDebridClients } from "@/lib/debrid/registry";
import { useSettings } from "@/lib/settings";
import { writePlayerVolume } from "@/lib/player-volume";
import { nameColor } from "@/lib/together/colors";
import { useTogether } from "@/lib/together/provider";
import { buildPlayInvite } from "@/lib/together/build-invite";
import { useView, type PlayerSrc, type PlayEpisode } from "@/lib/view";
import { useQueue, useSleepAtEnd, queueItemAfter, setQueuePlaying } from "@/lib/queue";
import { useSkipSegments, useAdSegments } from "@/lib/skip-intro";
import { withinAdWindow } from "@/lib/ad-report/window";
import { isLocalUrl } from "@/lib/player/local-url";
import { isLivePlaybackSrc } from "@/lib/player/live-src";
import { useAuth } from "@/lib/auth";
import { embedFlags } from "./player/player-utils";
import { useFullscreen } from "./player/hooks/use-fullscreen";
import { useSvpGuard } from "./player/hooks/use-svp-guard";
import { usePlayerCast } from "./player/hooks/use-player-cast";
import { useCastReturnPublish } from "./player/hooks/use-cast-return-publish";
import { useChromeConfig } from "./player/hooks/use-chrome-config";
import { useEverPlayed } from "./player/hooks/use-ever-played";
import { useDrawMode } from "./player/hooks/use-draw-mode";
import { useChromeVisibility } from "./player/hooks/use-chrome-visibility";
import { useAutoRetry } from "./player/hooks/use-auto-retry";
import { useWakeReconnect } from "./player/hooks/use-wake-reconnect";
import { useEngineStats } from "./player/hooks/use-engine-stats";
import { useContentAdvisory } from "./player/hooks/use-content-advisory";
import {
  getPlaybackPosition,
  getPlaybackBuffered,
  subscribePlaybackClock,
  resolvePlaybackDownloadedFraction,
  setPlaybackDownloaded,
  setPlaybackDownloadedFromP2p,
} from "@/lib/player/playback-clock";
import {
  awaitCastServerReady,
  isBundledEngineUrl,
  isLocalEngineUrl,
  restartCastServer,
} from "@/lib/stremio-server";
import { playbackStartupProfile } from "@/lib/player/startup-profile";
import { isWeb, isAndroid, isMobilePhoneLayout, isTvBuild } from "@/lib/platform";
import { usePauseOnInactive } from "./player/hooks/use-pause-on-inactive";
import { spoilerMaskFor } from "@/lib/spoilers";
import { usePlayerWatched } from "./player/hooks/use-player-watched";
import { useHoldSpeed } from "./player/hooks/use-hold-speed";
import { EXTERNAL_PLAYER_CLOSED_EVENT } from "@/lib/player/external-mpv";
import { resetExternalAudio } from "@/lib/player/external-audio";
import { useRoomSync } from "./player/hooks/use-room-sync";
import { setHostMove } from "@/lib/together/host-move";
import { playbackKey } from "@/lib/together/client";
import { useRoomActivityNotice } from "./player/hooks/use-room-activity-notice";
import { useFloatingReactions } from "./player/hooks/use-floating-reactions";
import { createReactionLimiter } from "@/lib/together/reactions";
import { RELAY_SOCIAL_VERSION, type ReactionEmoji } from "@/lib/together/protocol";
import { useHostSource } from "./player/hooks/use-host-source";
import { useLobbyGate } from "./player/hooks/use-lobby-gate";
import type { RoomSyncPillNotice } from "./player/room-sync-pill";
import { hostSourceMatchesMedia } from "@/lib/together/room-derive";
import { useSelfIdentity } from "@/lib/together/use-self-identity";
import { useLiveChannelOverlay } from "./player/hooks/use-live-channel-overlay";
import { useStreamSwitcher } from "./player/hooks/use-stream-switcher";
import { useMpvEmbed } from "./player/hooks/use-mpv-embed";
import { usePlayerBridge } from "./player/hooks/use-player-bridge";
import { useTextSync } from "./player/hooks/use-text-sync";
import { useT } from "@/lib/i18n";
import { useEpisodeNavigation } from "./player/hooks/use-episode-navigation";
import { useAbLoop } from "./player/hooks/use-ab-loop";
import { useAutoNextEpisode } from "./player/hooks/use-auto-next-episode";
import { NextEpisodePrefetch } from "./player/next-episode-prefetch";
import { useStillWatching } from "./player/hooks/use-still-watching";
import { useStartedNearEnd } from "./player/hooks/use-started-near-end";
import { useFrameGrab } from "./player/hooks/use-frame-grab";
import { useClipRecorder } from "./player/hooks/use-clip-recorder";
import { sanitizeClipLength } from "@/lib/seek-step";
import { DEFAULT } from "@/lib/settings/defaults";
import { useGifRecorder } from "./player/hooks/use-gif-recorder";
import { HomeServerQualityControl } from "./player/home-server-quality-control";
import { useSleepTimer } from "./player/hooks/use-sleep-timer";
import { useAutoEndExit } from "./player/hooks/use-auto-end-exit";
import { useQueueAdvance } from "./player/hooks/use-queue-advance";
import { useQueueNav } from "./player/hooks/use-queue-nav";
import { useQueuePlayback } from "./player/hooks/use-queue-playback";
import { queueSessionIndex } from "@/lib/queue-session";
import { usePipMode } from "./player/hooks/use-pip-mode";
import { usePlaybackControls } from "./player/hooks/use-playback-controls";
import { returnToActivePlayback, type PlayerReturnOptions } from "@/lib/player/return-to-playback";
import {
  capturePlaybackActor,
  isPlaybackActorCurrent,
  playbackSourceKey,
} from "@/lib/playback-history";
import { useRemotePlaybackBinding } from "@/lib/remote/use-remote-playback-binding";
import { usePlaybackPresence } from "./player/hooks/use-playback-presence";
import { useNextSource } from "./player/hooks/use-next-source";
import { usePlayerExit } from "./player/hooks/use-player-exit";
import { usePendingSeekApply } from "./player/hooks/use-pending-seek-apply";
import { usePlayerHotkeys } from "./player/hooks/use-player-hotkeys";
import type { PlayerExtras } from "@/components/player/transport/player-extras";
import { usePlayerOsd } from "./player/hooks/use-player-osd";
import type { ActionFeedback } from "@/components/player/action-indicator";
import { clearMediaControls, updateMediaControls } from "@/lib/media-session";
import { usePlayerMedia } from "./player/hooks/use-player-media";
import { useTrickplay } from "./player/hooks/use-trickplay";
import { useSeekr } from "./player/hooks/use-seekr";
import { useStreamPill } from "./player/hooks/use-stream-pill";
import { useStubDetection } from "./player/hooks/use-stub-detection";
import { useBridgeLoad } from "./player/hooks/use-bridge-load";
import { useSportsDockSurface } from "./player/hooks/use-sports-dock-surface";
import { useVideoFill } from "./player/hooks/use-video-fill";
import { useLivePictureEq } from "./player/hooks/use-live-picture-eq";
import { smartPictureOn, useAnime4k } from "./player/hooks/use-anime4k";
import { useSmartPicture } from "./player/hooks/use-smart-picture";
import { useSdrBoostGate } from "./player/hooks/use-sdr-boost-gate";
import { PlayerOverlayLayers, type PlayerOverlayLayersProps } from "./player/player-overlay-layers";
import { StillWatchingPrompt } from "./player/still-watching-prompt";
import { SourceErrorCard } from "./player/source-error-card";
import { EndScreen } from "./player/end-screen";
import { useEndScreen } from "./player/hooks/use-end-screen";
import { LeaveConfirmModal } from "@/components/player/leave-confirm-modal";
import { setSkipSegmentsView } from "@/lib/skip-intro/segment-store";
import { saveChosenSeasonSource } from "@/lib/season-lock";
import type { VolumeIndicatorState } from "@/components/player/volume-indicator";
import type { SpeedIndicatorState } from "@/components/player/speed-indicator";
import type { ToastInfo } from "@/views/addons/addons-types";
import { SFX } from "@/lib/sfx";
import { useKeyboardNavigation } from "@/lib/keyboard-navigation";
import { clearOverlayDismiss, dismissedJustNow } from "@/lib/player/overlay-dismiss";
import { subtitleStreamKey } from "@/lib/subtitles/subtitle-memory";
import { SUBTITLE_FPS_TRANSITION_FAILED_EVENT } from "@/lib/player/subtitle-fps";
import { hasOwnWindow } from "@/lib/player/small-window";
import { PlayerInteractionLockControls } from "@/components/player/player-interaction-lock";
import { usePlayerInteractionLock } from "./player/hooks/use-player-interaction-lock";
import { isNextAired } from "@/lib/cw-resurface";
import { exitAnyFullscreen } from "@/lib/fullscreen-state";
import { dismissChatHistory } from "@/lib/together/chat-history-dismiss";

const InPlayerLayoutEditor = lazy(() => import("./settings/player-layout-panel/in-player-editor"));

export function PlayerView({ src }: { src: PlayerSrc }) {
  return src.officialBroadcast ? (
    <EmbeddedBroadcastPlayer src={src} stream={src.officialBroadcast} />
  ) : (
    <NativePlayerView src={src} />
  );
}

function NativePlayerView({ src }: { src: PlayerSrc }) {
  const {
    setChromeHidden: setAppChromeHidden,
    topPath,
    openPicker,
    openMeta,
    exitPlayback,
    replacePlayerSrc,
    setPipDocked,
    picker,
  } = useView();
  const docked = !!src.sportsDocked;
  const [dockMinimized, setDockMinimized] = useState(false);
  const setChromeHidden = useCallback(
    (hidden: boolean) => setAppChromeHidden(docked || src.pipDocked ? false : hidden),
    [docked, src.pipDocked, setAppChromeHidden],
  );
  useEffect(() => {
    setAppChromeHidden(false);
    window.dispatchEvent(new Event("resize"));
    window.dispatchEvent(new Event("harbor:mpv-refresh-geom"));
  }, [docked, src.pipDocked, setAppChromeHidden]);
  const { settings, update } = useSettings();
  const bigPictureActive = useBigPicture().active;
  const isKid = useActiveKid() != null;
  const t = useT();
  const chromeTheme = resolveChromeTheme(settings.theme, settings.playerChromeTheme);
  const [layoutEditorOpen, setLayoutEditorOpen] = useState(false);
  useEffect(() => {
    const root = document.documentElement;
    if (!settings.playerMenuBlack) {
      delete root.dataset.playerBlack;
      return;
    }
    root.dataset.playerBlack = "on";
    return () => {
      delete root.dataset.playerBlack;
    };
  }, [settings.playerMenuBlack]);
  const {
    avatarsCorner,
    chatCorner,
    episodesCorner,
    avatarsHidden,
    chatHidden,
    episodesHidden,
    jumpDigitsShown,
  } = useChromeConfig(chromeTheme);
  const { authKey } = useAuth();
  const debrids = useDebridClients();
  const {
    snapshot: roomSnapshot,
    publishState,
    sendCommand,
    onIncomingCommand,
    suppressOutgoingFor,
    onIncomingState,
    clientId,
    markReady,
    notifyHostLeaving,
    clearInvite,
    sendInvite,
    claimHost,
    chat,
    sendChat,
    sendDraw,
    onIncomingDraw,
    presenceMap,
    participantLocations,
    startRoom,
    hostSource,
    sendStatus,
    sendReaction,
    onReaction,
    setActivePlayback,
  } = useTogether();
  const stageRef = useRef<HTMLDivElement>(null);
  const refreshDockGeometry = useCallback(
    () => window.dispatchEvent(new Event("harbor:mpv-refresh-geom")),
    [],
  );
  const videoMountRef = useRef<HTMLDivElement>(null);
  const bridgeRef = useRef<PlayerBridge | null>(null);
  // Updated to the active source after an in-place stream switch; recovery reads this.
  const activeSrcRef = useRef<PlayerSrc>(src);
  // Shared load generation: an in-place switch bumps the token once it owns the
  // bridge, so a recovery belonging to the previous load cannot write over it.
  const mediaLoadRef = useRef({ token: 0, switching: false, committed: false });
  // The URL actually playing (manual swap, transcode or src.url) for recovery reloads; set once the switcher is known.
  const activeUrlRef = useRef<string | null>(null);
  const selfFrameReadyRef = useRef(false);
  const { fullscreen, toggleFullscreen } = useFullscreen();
  const { snap, engine, bridgeReady, bridgeKey, embedActive, svpActive } = usePlayerBridge({
    bridgeRef,
    videoMountRef,
    src,
    settings,
  });
  const nativeDock = docked && engine === "mpv" && embedActive;
  const prepareDockMove = useCallback(
    (next: DockSpot, commit: () => void) => {
      if (!nativeDock) return false;
      const stage = stageRef.current?.getBoundingClientRect();
      const rect = readEmbedRect(videoMountRef.current);
      if (!stage || !rect) return false;
      return (
        bridgeRef.current?.moveEmbeddedSurface?.(
          {
            ...rect,
            cssLeft: rect.cssLeft + next.x - stage.left,
            cssTop: rect.cssTop + next.y - stage.top,
          },
          commit,
        ) ?? false
      );
    },
    [nativeDock],
  );
  const dockDrag = useDockDrag(stageRef, docked, refreshDockGeometry, prepareDockMove);
  useSportsDockSurface(nativeDock && !src.pipDocked, videoMountRef);
  const isLocalSrc = isLocalUrl(src.url);
  const shellSnapRef = useRef(snap);
  const snapRef = useRef(snap);
  snapRef.current = snap;
  const [foreignNotice, setForeignNotice] = useState<{ title: string | null; from: string } | null>(
    null,
  );
  const [hasStarted, setHasStarted] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  // Detached PiP keeps this view mounted so the session survives, and only yields the
  // page underneath, the way a docked sports broadcast already does.
  const { pipMode, togglePipMode, exitPip, leavePip } = usePipMode({
    bridgeRef,
    setChromeHidden,
    onDetach: () => setPipDocked(true),
    onReattach: () => setPipDocked(false),
    onStop: () => closePlayerRef.current(),
    isDocked: docked,
  });
  useWakeReconnect({ bridgeRef, src, snap, activeUrlRef, loadStateRef: mediaLoadRef });

  useEffect(() => {
    if (roomSnapshot.state !== "joined") return;
    const id = window.setInterval(() => setNow(Date.now()), 6000);
    return () => window.clearInterval(id);
  }, [roomSnapshot.state]);

  const season = src.episode?.season;
  const episode = src.episode?.episode;
  const inRoom = roomSnapshot.state === "joined" && roomSnapshot.participants.length >= 2;
  const isHost = inRoom && roomSnapshot.hostClientId === clientId;
  const canControl = !inRoom || hasStarted;
  const guestPickRef = useRef(settings.togetherGuestsPick);
  guestPickRef.current = settings.togetherGuestsPick;
  const hostOnlyRef = useRef(settings.togetherHostOnlyControls);
  hostOnlyRef.current = settings.togetherHostOnlyControls;

  usePauseOnInactive({ bridgeRef, snapRef });

  const showWaiting = inRoom && !hasStarted;
  const selfName = useMemo(
    () => roomSnapshot.participants.find((p) => p.id === clientId)?.name ?? "You",
    [roomSnapshot.participants, clientId],
  );
  const selfColor = useSelfIdentity().color ?? nameColor(selfName);
  const playing = snap.status === "playing";

  const {
    drawMode,
    setDrawMode,
    hideOthersDrawings,
    setHideOthersDrawings,
    strokes,
    onDrawStart,
    onDrawPoint,
    onDrawEnd,
    clearStrokes,
  } = useDrawMode({
    inRoom,
    participantCount: roomSnapshot.participants.length,
    clientId,
    topPath,
    onIncomingDraw,
    sendDraw,
  });

  // The desktop play-picker is a mouse surface, so while it is up the ten-foot
  // chrome stands aside rather than layering a D-pad surface over something a
  // remote cannot drive. PiP and draw are mouse modes for the same reason.
  const tenFoot =
    bigPictureActive &&
    settings.bigPicturePlayerUi !== "desktop" &&
    !picker &&
    !pipMode &&
    !drawMode;
  // The TV shell publishes its own focus and cursor visibility. Room chat
  // still follows the player's controls when watching with others.
  const bpOwnsVisibility = tenFoot && isTvBuild() && !inRoom && !docked && !src.pipDocked;
  const phonePlayer = isAndroid() && isMobilePhoneLayout();
  const { chromeVisible, wakeChrome, hideChrome, hideForResume, setAnyMenuOpen, cursorStyle } =
    useChromeVisibility({
      external: bpOwnsVisibility,
      phonePlayer,
      playing,
      drawMode,
      pipMode,
      setChromeHidden,
      keyboardPauseShowsControls:
        settings.keyboardPauseShowsControls || (isTvBuild() && settings.tvNavigation),
    });
  const {
    enabled: screenLockEnabled,
    locked: screenLocked,
    controlsVisible: screenLockControlsVisible,
    binding: screenLockBinding,
    lock: lockScreen,
    unlock: unlockScreen,
  } = usePlayerInteractionLock();

  const { adjacent, swappingEp, goToEpisode } = useEpisodeNavigation({
    src,
    settings,
    debrids,
    authKey,
    inRoom,
    isHost,
    sendInvite,
    claimHost,
    replacePlayerSrc,
    openPicker,
  });

  const airedNext =
    adjacent.next && isNextAired(false, adjacent.next.airDate) ? adjacent.next : null;
  const canChangeEpisode =
    (src.meta.type === "series" || adjacent.next != null || adjacent.prev != null) &&
    (!inRoom || isHost);
  const roomGuest = inRoom && !isHost;
  const broadcastEpisode = useCallback(
    (ep: PlayEpisode) => {
      if (!inRoom || !isHost) return;
      claimHost(true);
      sendInvite(buildPlayInvite(src.meta, ep));
    },
    [inRoom, isHost, claimHost, sendInvite, src.meta],
  );

  const [autoNextCancelled, setAutoNextCancelled] = useState(false);
  useEffect(() => {
    setAutoNextCancelled(false);
  }, [src.url]);

  const startedNearEndRef = useStartedNearEnd(src.url, snap.status, snap.durationSec);

  const queue = useQueue();
  const queueSessionAvailable = queueSessionIndex(src, queue) >= 0;
  const sleepAtEndArmed = useSleepAtEnd();
  const queueNextSameSeries = queueItemAfter(src.meta, src.episode)?.meta.id === src.meta.id;

  useEffect(() => {
    setQueuePlaying(queueSessionAvailable ? src.meta : null, src.episode ?? undefined);
    return () => setQueuePlaying(null);
  }, [src, queue, queueSessionAvailable]);
  const queuePlaybackEnabled = useQueuePlayback({
    src,
    queue,
    enabled: settings.queueDrivesNav && !isLivePlaybackSrc(src),
    status: snap.status,
  });
  const queueOrSleepArmed = queuePlaybackEnabled || sleepAtEndArmed;

  const closePlayerRef = useRef<() => void>(() => {});
  const {
    prompt: stillPrompt,
    gateAdvance,
    continueWatching,
    stopWatching,
  } = useStillWatching({
    enabled: settings.stillWatching,
    threshold: settings.stillWatchingAfter,
    onContinue: goToEpisode,
    onStop: () => closePlayerRef.current(),
  });
  // What is started from a page plays in Harbor, also when this same player goes on with it.
  useEffect(() => {
    if (!src.pipDocked && hasOwnWindow()) void exitPip();
  }, [src, exitPip]);
  const autoAdvance = useCallback(
    (ep: PlayEpisode | null) => {
      if (ep && gateAdvance(ep)) return;
      goToEpisode(ep);
    },
    [gateAdvance, goToEpisode],
  );

  useAutoNextEpisode({
    src,
    snap,
    nextEp: settings.autoPlayNextEpisode && !queueOrSleepArmed ? airedNext : null,
    canChangeEpisode,
    cancelled: autoNextCancelled,
    startedNearEndRef,
    goToEpisode: autoAdvance,
  });

  const quickToolsEnabled = !inRoom || isHost;
  const ab = useAbLoop({
    bridgeRef,
    durationSec: snap.durationSec,
    resetKey: src.url,
  });
  const sleep = useSleepTimer({
    bridgeRef,
    status: snap.status,
    durationSec: snap.durationSec,
    srcUrl: src.url,
  });
  const frameGrab = useFrameGrab({
    bridgeRef,
    src,
    folder: settings.screenshotDir,
  });
  const gif = useGifRecorder({ src, folder: settings.gifDir });
  const clip = useClipRecorder({
    src,
    folder: settings.clipDir,
    seconds: sanitizeClipLength(settings.clipLengthSec, DEFAULT.clipLengthSec),
  });
  const svpToast = useSvpGuard(settings.playerSvp && !!settings.svpVpyPath);

  const {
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
  } = useStreamSwitcher({
    bridgeRef,
    src,
    snap,
    debrids,
    loadStateRef: mediaLoadRef,
    onSourceChosen: settings.seasonSourceLock ? saveChosenSeasonSource : undefined,
  });
  const activeMediaSrc = useMemo(
    () =>
      liveUrl === src.url && liveStreamRef === src.streamRef
        ? src
        : {
            ...src,
            url: liveTranscode ?? liveUrl,
            historyUrl: liveHistoryUrl,
            streamRef: liveStreamRef,
            notWebReady: liveNotWebReady ?? src.notWebReady,
            subtitles: liveSubtitles,
            // A switched source owns its transport: the original headers,
            // continuation and server/proxy identity belong to the first load.
            headers: undefined,
            continuation: undefined,
            proxySessionId: undefined,
            homeServer: undefined,
          },
    [src, liveUrl, liveHistoryUrl, liveStreamRef, liveNotWebReady, liveSubtitles, liveTranscode],
  );
  activeSrcRef.current = activeMediaSrc;
  // Same-URL switches still differ from the originally opened source; the memo
  // returns `src` only when no switch replaced the live source or stream ref.
  const isSwitchedActive = activeMediaSrc !== src;
  const isP2pEngine =
    (isBundledEngineUrl(activeMediaSrc.url) || isLocalEngineUrl(activeMediaSrc.url)) &&
    !activeMediaSrc.url.includes("/hlsv2/") &&
    !!activeMediaSrc.streamRef?.infoHash;
  const { stats: engineStats, genuineFailure } = useEngineStats({
    url: activeMediaSrc.url,
    infoHash: activeMediaSrc.streamRef?.infoHash ?? null,
    fileIdx: activeMediaSrc.streamRef?.fileIdx ?? null,
    active: snap.status !== "ended" && (snap.videoWidth <= 0 || isP2pEngine),
  });
  const pendingStartRef = useRef<number | null>(null);
  const { slowLoad, transcodedUrl, sourceError, placeMs, clearSourceError } = useAutoRetry({
    pendingStartRef,
    bridgeRef,
    src,
    snap,
    stremioServerTranscode: settings.stremioServerTranscode,
    // A manually chosen stream must not be treated as an automatic pick
    // merely because Instant Play is enabled in Settings.
    instantPlay: src.autoFired === true,
    inRoom: roomSnapshot.state === "joined",
    debrids,
    selfFrameReadyRef,
    exitPlayback,
    openPicker,
    engineFailure: genuineFailure,
    isP2pEngine,
    engineStats,
    activeUrlRef,
    activeSrcRef,
    loadStateRef: mediaLoadRef,
    onSwitchedTranscode: setLiveTranscode,
    activeBaseUrl: liveUrl,
  });
  activeUrlRef.current = isSwitchedActive ? activeMediaSrc.url : (transcodedUrl ?? src.url);
  // Nobody sees a question in here while the film has its own window. And a small Harbor has no
  // room for the one about another source.
  const asks = sourceError != null || (stillPrompt != null && !!src.pipDocked);
  useEffect(() => {
    if (asks) void exitPip();
  }, [asks, exitPip]);
  useEffect(() => {
    const isLive = activeMediaSrc.isLive || !!activeMediaSrc.meta.id?.startsWith("iptv:");
    const isHls = activeMediaSrc.url.includes("/hlsv2/");
    const isLocalActive = isLocalUrl(activeMediaSrc.url);
    setPlaybackDownloadedFromP2p(isP2pEngine);
    if (isP2pEngine) {
      setPlaybackDownloaded(
        resolvePlaybackDownloadedFraction({
          isP2pEngine,
          streamProgress: engineStats?.streamProgress ?? 0,
          streamLen: engineStats?.streamLen ?? 0,
        }),
      );
    } else if (isLocalActive) {
      setPlaybackDownloaded(1);
    } else if (!isLive && !isHls) {
      const dur = snap.durationSec || 0;
      const updateBuffer = () => {
        setPlaybackDownloaded(
          dur > 0 ? Math.min(1, (getPlaybackPosition() + getPlaybackBuffered()) / dur) : 0,
        );
      };
      updateBuffer();
      return subscribePlaybackClock(updateBuffer);
    } else {
      setPlaybackDownloaded(0);
    }
  }, [
    engineStats?.streamProgress,
    engineStats?.streamLen,
    activeMediaSrc.url,
    isP2pEngine,
    activeMediaSrc.isLive,
    activeMediaSrc.meta.id,
    snap.durationSec,
  ]);
  // Adding or saving audio works on the film on screen: another film, or closing the player,
  // cancels a running job and clears what the last one reported.
  useEffect(() => resetExternalAudio, [liveUrl]);
  const castSource = useMemo(
    () =>
      !isSwitchedActive && transcodedUrl
        ? { ...activeMediaSrc, url: transcodedUrl }
        : activeMediaSrc,
    [activeMediaSrc, isSwitchedActive, transcodedUrl],
  );
  const cast = usePlayerCast({ src: castSource, debrids, snapRef, bridgeRef, settings });
  const returnTargetRef = useRef(activeMediaSrc);
  returnTargetRef.current = activeMediaSrc;
  const returnToPlayerRef = useRef<(options?: PlayerReturnOptions) => Promise<void>>(
    async () => {},
  );
  const returnToPlayer = useCallback(
    (options?: PlayerReturnOptions) => returnToPlayerRef.current(options),
    [],
  );
  const enterLiveSyncRef = useRef<() => void>(() => {});
  const handleEnterSync = useCallback(() => enterLiveSyncRef.current(), []);
  const {
    progressSnap,
    resolvedImdbId,
    resolvedImdbVerified,
    subAssNative,
    captureExitSnapshot,
    download,
    subDropToast,
    prepareLiveSync,
  } = usePlayerMedia({
    embedActive,
    onEnterSync: handleEnterSync,
    src: activeMediaSrc,
    snap,
    engine,
    settings,
    authKey,
    bridgeRef,
    bridgeReady,
    bridgeKey,
    svpActive,
    videoMountRef,
    toggleFullscreen,
    returnToPlayer,
    castActiveRef: cast.castActiveRef,
    season,
    episode,
  });

  const contentAdvisory = useContentAdvisory(
    settings.contentAdvisoryToast,
    resolvedImdbId,
    src.url,
    playing,
  );
  const { hostSourceRef } = useHostSource({
    inRoom,
    isHost,
    hasStarted,
    src,
    liveUrl,
    liveStreamRef,
    snap,
    guestPickRef,
    hostOnlyRef,
    publishState,
  });
  const guestHostSource =
    inRoom && !isHost && hostSourceMatchesMedia(hostSource, src.meta.id, src.episode ?? null)
      ? hostSource!.descriptor
      : null;
  const liveOverlay = useLiveChannelOverlay({
    src,
    replacePlayerSrc,
  });
  const isLiveLike = liveOverlay.isLive || isLivePlaybackSrc(src);
  const { hasNextEpisodeNow, hasPrevEpisodeNow, playNext, playPrev, playNextRef, playPrevRef } =
    useQueueNav({
      src,
      adjacent,
      canChangeEpisode,
      isLiveLike,
      queueDrivesNav: queuePlaybackEnabled,
      instantPlay: settings.instantPlay,
      goToEpisode,
      openPicker,
    });

  usePlaybackPresence({ src, snap, season, episode, liveGuideOpen: liveOverlay.open });
  useCastReturnPublish({
    casting: !!cast.castDevice,
    inRoom,
    isHost,
    src,
    snapRef,
    hostSourceRef,
    guestPickRef,
    hostOnlyRef,
    publishState,
  });

  const stayInRoomRef = useRef(false);
  const { closePlayer, onStubEject } = usePlayerExit({
    src: activeMediaSrc,
    season,
    episode,
    snap: progressSnap,
    bridgeRef,
    liveUrl,
    liveStreamRef,
    inRoom,
    isHost,
    instantPlay: src.autoFired === true,
    captureExitSnapshot,
    exitPip: leavePip,
    castActiveRef: cast.castActiveRef,
    stopCast: cast.stopCast,
    publishState,
    notifyHostLeaving,
    clearInvite,
    exitPlayback,
    openPicker,
    stayInRoomRef,
  });
  closePlayerRef.current = () => void closePlayer();
  // Leaving for another title must go through the same teardown as exiting
  // playback: snapshot, resume, cast, PiP, room and fullscreen, then the picker.
  const playFromEndScreen = useCallback(
    (meta: Parameters<typeof openPicker>[0]) => {
      stayInRoomRef.current = true;
      if (inRoom && isHost) setHostMove("armed", playbackKey(src.meta.id, src.episode));
      void closePlayer().finally(() => {
        stayInRoomRef.current = false;
        openPicker(meta, undefined, { autoPlay: true });
      });
    },
    [closePlayer, openPicker, inRoom, isHost, src.meta.id, src.episode],
  );
  const endScreen = useEndScreen({
    src,
    snap,
    enabled: !docked && !pipMode && !src.pipDocked,
    leadSec: settings.endScreenLeadSec,
    // In a room only the host's choice moves everyone; guests wait for it.
    countdownSec: inRoom && !isHost ? 0 : settings.endScreenCountdownSec,
    onZero: settings.endScreenOnZero,
    tmdbKey: settings.tmdbKey,
    isLive: isLiveLike,
    hideWatched: settings.hideWatchedInMoreLikeThis,
    allowLastAired: settings.moreLikeThisOnAiringSeries,
    onPlay: playFromEndScreen,
    onClose: () => void closePlayer(),
  });
  const shrinkEndScreen = endScreen.open && endScreen.mode === "shrink";
  // When the full end screen is up after mpv finished, it closes the player itself.
  const endScreenFullRef = useRef(false);
  endScreenFullRef.current = endScreen.open && endScreen.mode === "full";
  useEffect(() => {
    const onExternalClosed = () => {
      if (!endScreenFullRef.current) closePlayerRef.current();
    };
    window.addEventListener(EXTERNAL_PLAYER_CLOSED_EVENT, onExternalClosed);
    return () => window.removeEventListener(EXTERNAL_PLAYER_CLOSED_EVENT, onExternalClosed);
  }, []);
  const backFromPlayer = useCallback(async () => {
    if (src.sportsDocked === false) {
      // Keep the mounted playback engine and current source; only change its surface.
      setDockMinimized(false);
      replacePlayerSrc({ ...src, sportsDocked: true });
      await exitAnyFullscreen();
      return;
    }
    await closePlayer();
  }, [src, replacePlayerSrc, closePlayer]);
  const [episodePanelOpen, setEpisodePanelOpen] = useState(false);
  // While the film has its own window, Harbor shows a page, and "Back" is for that.
  const takesBack = !src.pipDocked;
  useLocalBackCapability(takesBack);
  useEffect(() => {
    if (!takesBack) return;
    const onLocalBack = (e: Event) => {
      e.preventDefault();
      if (dismissChatHistory()) return;
      // The open panel is the newest back handler, so it closes and the player stays.
      if (episodePanelOpen && consumeBack()) return;
      void backFromPlayer();
    };
    window.addEventListener("harbor:local-back", onLocalBack);
    return () => window.removeEventListener("harbor:local-back", onLocalBack);
  }, [backFromPlayer, takesBack, episodePanelOpen]);

  const playerNavigation =
    settings.tvNavigation && settings.playerTvNavigation && !screenLocked && !src.pipDocked;
  const lgRemote =
    isTvBuild() && settings.tvNavigation && !screenLocked && !src.pipDocked && !pipMode && !docked;
  const [remoteControls, setRemoteControls] = useState(false);
  useEffect(() => {
    if (!chromeVisible || !lgRemote) setRemoteControls(false);
  }, [chromeVisible, lgRemote]);
  useKeyboardNavigation({
    // Big Picture owns its panel, transport and idle Back chain. The
    // desktop capture listener would otherwise exit playback underneath it.
    enabled: !tenFoot && (playerNavigation || lgRemote),
    wrap: true,
    arrows: chromeVisible && !pipMode && (playerNavigation || remoteControls),
    // OK, Up and Down open the shared transport. A television has its own volume
    // keys, so only Left and Right stay with the player, for seeking.
    revealControls: lgRemote
      ? (input) => {
          const seeking = input === "left" || input === "right";
          if (seeking && !playerNavigation && !remoteControls) return null;
          const stage = stageRef.current;
          if (!stage || stage.closest("[inert],[hidden],[data-layer-inactive]")) return null;
          wakeChrome();
          if (chromeVisible && remoteControls && stage.contains(document.activeElement))
            return null;
          const control =
            stage.querySelector<HTMLElement>("[data-player-play-pause]:not(:disabled)") ??
            stage.querySelector<HTMLElement>("button:not(:disabled)");
          if (control) setRemoteControls(true);
          return control;
        }
      : undefined,
    onBack: () => {
      if (dismissChatHistory()) return true;
      if (lgRemote && remoteControls && chromeVisible) {
        hideChrome();
        stageRef.current?.focus({ preventScroll: true });
        return true;
      }
      void backFromPlayer();
      return true;
    },
  });

  useNextSource({
    src,
    snap,
    snapRef,
    inRoom,
    nextOnStall: settings.autoNextStreamOnStall,
    stallWaitSec: settings.autoNextStreamOnStallSec,
    exitPlayback,
    openPicker,
  });

  const [dvrOpen, setDvrOpen] = useState(false);
  const pickAnotherOrGuide = useCallback(() => {
    if (liveOverlay.isLive) {
      liveOverlay.setOpen(true);
    } else {
      pickAnother();
    }
  }, [liveOverlay, pickAnother]);

  const { watchedFor } = usePlayerWatched({
    meta: src.meta,
    authKey,
    imdbId: resolvedImdbId,
    enabled: !!src.episode && (episodePanelOpen || !!adjacent.next),
  });
  const nextEpMask = spoilerMaskFor(settings, {
    watched: adjacent.next ? watchedFor(adjacent.next) : true,
    isNextUp: true,
  });
  const isSeriesPlayback = !!src.episode && src.meta.type === "series";
  const showEpisodePanel =
    isSeriesPlayback || (settings.queueDrivesNav && queue.length > 0 && !isLiveLike);

  const showHeaderWarning =
    src.notWebReady === true &&
    engine === "html5" &&
    !settings.playerExternalMpv &&
    (snap.status === "error" || snap.status === "loading");
  const [noAudioDismissed, setNoAudioDismissed] = useState(false);
  useEffect(() => {
    setNoAudioDismissed(false);
  }, [src.url]);
  const showNoAudioWarning =
    engine === "html5" &&
    snap.noAudio === true &&
    !noAudioDismissed &&
    !liveOverlay.isLive &&
    // "auto" moves on to mpv by itself, where there is one.
    (settings.playerEngine !== "auto" || isWeb());

  const {
    inRoomRef,
    isHostRef,
    initialSyncDoneRef,
    startTogether,
    syncNotice,
    waitingFor,
    skipWaiting,
    keepWatching,
    activity: roomActivity,
    noteLocalAction,
  } = useRoomSync({
    inRoom,
    isHost,
    hasStarted,
    setHasStarted,
    selfFrameReadyRef,
    roomSnapshot,
    clientId,
    src,
    snap,
    bridgeRef,
    hostSourceRef,
    guestPickRef,
    hostOnlyRef,
    publishState,
    onIncomingState,
    onIncomingCommand,
    markReady,
    sendStatus,
    claimHost,
    dropPolicy: settings.togetherDropPolicy,
    suppressOutgoingFor,
    setForeignNotice,
    cast: cast.sync,
  });
  const activeKey = playbackKey(src.meta.id, src.episode);
  useEffect(() => {
    setActivePlayback(activeKey);
    return () => setActivePlayback(null);
  }, [activeKey, setActivePlayback]);

  const lobby = useLobbyGate({
    inRoom,
    isHost,
    hasStarted,
    setHasStarted,
    roomSnapshot,
    startRoom,
    startTogether,
    autoStart: settings.togetherAutoStart,
    suppressOutgoingFor,
    bridgeRef,
    initialSyncDoneRef,
    mediaKey: `${src.meta.id}|${src.episode?.season ?? ""}|${src.episode?.episode ?? ""}`,
  });

  const roomSyncNotice = useMemo<{
    notice: RoomSyncPillNotice;
    onKeepWatching?: () => void;
  } | null>(() => {
    if (!inRoom || !hasStarted) return null;
    if (syncNotice?.kind === "countdown") return { notice: syncNotice };
    const people = roomSnapshot.participants;
    const nameOf = (id: string | null) => people.find((p) => p.id === id)?.name ?? t("Host");
    // The host's last anchor says whether it waits for people who drop.
    const roomWaitsOnDrop = roomSnapshot.syncState?.waitOnDrop === true;
    if (isHost) {
      if (waitingFor.length === 0) return null;
      const names = waitingFor.map(nameOf);
      const dropped = waitingFor.some((id) => {
        const p = people.find((q) => q.id === id);
        return !p || p.away || !p.ready;
      });
      return {
        notice: dropped ? { kind: "reconnect", names } : { kind: "waiting", names },
        onKeepWatching: skipWaiting,
      };
    }
    if (roomSnapshot.hostAway)
      return roomWaitsOnDrop
        ? {
            notice: { kind: "host-away", host: nameOf(roomSnapshot.hostClientId) },
            onKeepWatching: keepWatching,
          }
        : null;
    if (syncNotice?.kind === "host-buffering")
      return { notice: { kind: "host-buffering", host: nameOf(roomSnapshot.hostClientId) } };
    // Only while the room actually holds; a skipped guest still loading or away plays on.
    if (roomSnapshot.syncState?.playing !== false) return null;
    const away = people.filter((p) => p.id !== clientId && p.away).map((p) => p.name);
    if (roomWaitsOnDrop && away.length > 0) return { notice: { kind: "reconnect", names: away } };
    const loading = people
      .filter((p) => p.id !== clientId && roomSnapshot.participantStatus[p.id] === "buffering")
      .map((p) => p.name);
    return loading.length > 0 ? { notice: { kind: "waiting", names: loading } } : null;
  }, [
    inRoom,
    hasStarted,
    isHost,
    clientId,
    syncNotice,
    waitingFor,
    skipWaiting,
    keepWatching,
    roomSnapshot.participants,
    roomSnapshot.participantStatus,
    roomSnapshot.hostAway,
    roomSnapshot.hostClientId,
    roomSnapshot.syncState?.playing,
    roomSnapshot.syncState?.waitOnDrop,
    t,
  ]);

  const reactionsSupported = inRoom && (roomSnapshot.relayVersion ?? 0) >= RELAY_SOCIAL_VERSION;
  const { reactions: floatingReactions, add: addFloatingReaction } = useFloatingReactions({
    enabled: reactionsSupported,
    onReaction,
  });
  const reactionLimiterRef = useRef(createReactionLimiter());
  const reactToRoom = useCallback(
    (emoji: ReactionEmoji) => {
      if (!reactionLimiterRef.current()) return;
      sendReaction(emoji);
      addFloatingReaction(emoji, selfName);
    },
    [sendReaction, addFloatingReaction, selfName],
  );

  const activityNotice = useRoomActivityNotice({
    inRoom,
    isHost,
    hasStarted,
    participants: roomSnapshot.participants,
    hostClientId: roomSnapshot.hostClientId,
    hostOnly: roomSnapshot.syncState?.mediaId ? roomSnapshot.syncState.hostOnly === true : null,
    activity: roomActivity,
  });

  const { rememberSubChoice, cycleSubtitles, playPauseToggle, seekStep, seekTo } =
    usePlaybackControls({
      bridgeRef,
      snapRef,
      metaId: src.meta.id,
      mediaKey: `${src.meta.id}|${src.episode?.season ?? ""}|${src.episode?.episode ?? ""}`,
      subtitleStreamKey: subtitleStreamKey(activeMediaSrc.streamRef),
      inRoom,
      isHost,
      hasStarted,
      canControl,
      castDevice: cast.castDevice,
      startHost: lobby.startHost,
      togglePlayCast: cast.togglePlayCast,
      seekCast: cast.seekCast,
      sendCommand,
      controlLocked: roomSnapshot.syncState?.hostOnly === true,
      onControlLocked: activityNotice.showLockedOut,
      onRoomAction: noteLocalAction,
    });

  returnToPlayerRef.current = async (options = {}) => {
    const actor = capturePlaybackActor();
    const target = activeMediaSrc;
    const activeBridge = bridgeRef.current;
    await returnToActivePlayback(options, {
      exitPip,
      isCurrent: () => {
        const current = returnTargetRef.current;
        return (
          activeBridge != null &&
          bridgeRef.current === activeBridge &&
          isPlaybackActorCurrent(actor) &&
          playbackSourceKey(current) === playbackSourceKey(target) &&
          current.meta.id === target.meta.id &&
          current.episode?.season === target.episode?.season &&
          current.episode?.episode === target.episode?.episode
        );
      },
      canControl,
      status: () => snapRef.current.status,
      seekTo,
      playPause: playPauseToggle,
      focus: () => stageRef.current?.focus({ preventScroll: true }),
    });
  };
  const textSync = useTextSync(bridgeRef.current, src.meta.id, rememberSubChoice, {
    scopeKey: JSON.stringify([
      bridgeKey,
      playerLoadIdentity(activeMediaSrc, activeMediaSrc.url, season, episode),
      capturePlaybackActor(),
    ]),
    beforeEnter: prepareLiveSync,
  });
  const [syncToast, setSyncToast] = useState<ToastInfo | null>(null);
  const syncToastTimerRef = useRef<number | null>(null);
  const showSyncToast = useCallback((kind: "ok" | "error", text: string) => {
    if (syncToastTimerRef.current != null) window.clearTimeout(syncToastTimerRef.current);
    setSyncToast({ kind, text });
    syncToastTimerRef.current = window.setTimeout(
      () => setSyncToast(null),
      kind === "error" ? 5000 : 3000,
    );
  }, []);
  useEffect(() => {
    const onSubtitleFpsTransitionFailed = () => {
      showSyncToast("error", t("Couldn't switch subtitles. Try again."));
    };
    window.addEventListener(SUBTITLE_FPS_TRANSITION_FAILED_EVENT, onSubtitleFpsTransitionFailed);
    return () => {
      window.removeEventListener(
        SUBTITLE_FPS_TRANSITION_FAILED_EVENT,
        onSubtitleFpsTransitionFailed,
      );
    };
  }, [showSyncToast, t]);
  enterLiveSyncRef.current = () => {
    void textSync.enter(activeMediaSrc.url, activeMediaSrc.headers);
  };

  const volumeIndicatorTimerRef = useRef<number | null>(null);
  const [volumeIndicator, setVolumeIndicator] = useState<VolumeIndicatorState>({
    visible: false,
    volume: snap.volume,
    muted: snap.muted,
  });
  const osd = usePlayerOsd();
  const hideOsd = osd.hide;
  const osdFlash = osd.flash;
  const speedIndicatorTimerRef = useRef<number | null>(null);
  const [speedIndicator, setSpeedIndicator] = useState<SpeedIndicatorState>({
    visible: false,
    rate: snap.rate,
  });
  const volumeHudEnabled = settings.playerVolumeHud;
  const speedHudEnabled = settings.playerSpeedHud;
  const showVolumeFeedback = useCallback(
    (volume: number, muted: boolean) => {
      if (!volumeHudEnabled) return;
      if (volumeIndicatorTimerRef.current != null) {
        window.clearTimeout(volumeIndicatorTimerRef.current);
      }
      hideOsd();
      if (speedIndicatorTimerRef.current != null) {
        window.clearTimeout(speedIndicatorTimerRef.current);
        speedIndicatorTimerRef.current = null;
      }
      setSpeedIndicator((current) => (current.visible ? { ...current, visible: false } : current));
      setVolumeIndicator({ visible: true, volume, muted });
      volumeIndicatorTimerRef.current = window.setTimeout(() => {
        setVolumeIndicator((current) => ({ ...current, visible: false }));
        volumeIndicatorTimerRef.current = null;
      }, 1200);
    },
    [volumeHudEnabled, hideOsd],
  );
  const showSpeedFeedback = useCallback(
    (rate: number) => {
      if (!speedHudEnabled) return;
      if (speedIndicatorTimerRef.current != null) {
        window.clearTimeout(speedIndicatorTimerRef.current);
      }
      if (volumeIndicatorTimerRef.current != null) {
        window.clearTimeout(volumeIndicatorTimerRef.current);
        volumeIndicatorTimerRef.current = null;
      }
      setVolumeIndicator((current) => (current.visible ? { ...current, visible: false } : current));
      hideOsd();
      setSpeedIndicator({ visible: true, rate });
      speedIndicatorTimerRef.current = window.setTimeout(() => {
        setSpeedIndicator((current) => ({ ...current, visible: false }));
        speedIndicatorTimerRef.current = null;
      }, 1200);
    },
    [speedHudEnabled, hideOsd],
  );
  useEffect(() => {
    return () => {
      if (volumeIndicatorTimerRef.current != null) {
        window.clearTimeout(volumeIndicatorTimerRef.current);
      }
      if (speedIndicatorTimerRef.current != null) {
        window.clearTimeout(speedIndicatorTimerRef.current);
      }
    };
  }, []);

  const showActionFeedback = useCallback(
    (feedback: ActionFeedback) => {
      // One card at a time in the shared slot: an action replaces a volume card still on screen.
      if (volumeIndicatorTimerRef.current != null) {
        window.clearTimeout(volumeIndicatorTimerRef.current);
        volumeIndicatorTimerRef.current = null;
      }
      setVolumeIndicator((current) => (current.visible ? { ...current, visible: false } : current));
      if (speedIndicatorTimerRef.current != null) {
        window.clearTimeout(speedIndicatorTimerRef.current);
        speedIndicatorTimerRef.current = null;
      }
      setSpeedIndicator((current) => (current.visible ? { ...current, visible: false } : current));
      osdFlash(feedback);
    },
    [osdFlash],
  );
  // The Anime4K badge already reports the mode, so the card only confirms a change while it is off.
  const flashAnime4k = (on: boolean) => {
    // Smart picture has no badge, so its card always confirms the change.
    if (smartPictureOn(settings)) {
      showActionFeedback({
        icon: "upscale",
        title: t("Smart picture"),
        value: on ? t("On") : t("Off"),
      });
      return;
    }
    if (settings.playerAnime4kIndicator) return;
    showActionFeedback({ icon: "upscale", title: "Anime4K", value: on ? t("On") : t("Off") });
  };
  // Ctrl+=, Ctrl+- and Ctrl+0 scale the interface app-wide; the player confirms the new scale.
  const uiScaleSeen = useRef(settings.uiScale);
  useEffect(() => {
    if (uiScaleSeen.current === settings.uiScale) return;
    uiScaleSeen.current = settings.uiScale;
    showActionFeedback({
      icon: "zoom",
      title: t("Interface scale"),
      value: `${Math.round(settings.uiScale * 100)}%`,
    });
  }, [settings.uiScale, showActionFeedback, t]);

  const videoFill = useVideoFill(bridgeRef, src.url, playing, showActionFeedback);
  useLivePictureEq(bridgeRef, src.url);
  const anime4k = useAnime4k(
    bridgeRef,
    src.url,
    src,
    snap.videoWidth,
    snap.videoSourceWidth,
    bridgeReady,
    snap.hdrGamma,
    snap.videoSourceHeight,
    snap.firstFrameReady,
  );
  useSmartPicture(bridgeRef, bridgeKey, src.url, snap.status === "playing" && !snap.buffering, () =>
    showActionFeedback({
      icon: "upscale",
      title: t("Smart picture"),
      value: t("Running lighter"),
    }),
  );
  const holdSpeed = useHoldSpeed({
    enabled: !drawMode && !pipMode && !screenLocked,
    getRate: () => snapRef.current.rate,
    canEngage: () => snapRef.current.status === "playing",
    setRate: (rate) => bridgeRef.current?.setRate(rate),
  });

  const reloadBusyRef = useRef(false);
  const reloadSource = useCallback(() => {
    const b = bridgeRef.current;
    if (!b || reloadBusyRef.current) return;
    const url = isSwitchedActive ? activeMediaSrc.url : (transcodedUrl ?? src.url);
    if (!url) return;
    reloadBusyRef.current = true;
    const wasPlaying = snapRef.current.status === "playing";
    const resumeAt = isLiveLike ? 0 : Math.max(0, getPlaybackPosition());
    showSyncToast("ok", t("Reloading the stream…"));
    void b
      .load({
        url,
        startupProfile: playbackStartupProfile(activeMediaSrc.streamRef ?? src.streamRef),
        subtitles: activeMediaSrc.subtitles,
        notWebReady: activeMediaSrc.notWebReady,
        isLive: isLiveLike,
        headers: activeMediaSrc.headers,
        startAtSec: resumeAt > 5 ? resumeAt : undefined,
      })
      .then(() => {
        if (wasPlaying) return b.play().catch(() => {});
      })
      .catch(() => {
        showSyncToast("error", t("Couldn't reload the stream. Try picking another source."));
      })
      .finally(() => {
        reloadBusyRef.current = false;
      });
  }, [
    activeMediaSrc,
    bridgeRef,
    isLiveLike,
    isSwitchedActive,
    showSyncToast,
    src.streamRef,
    src.url,
    t,
    transcodedUrl,
  ]);

  const serverRestartBusyRef = useRef(false);
  const restartStreamServer = useCallback(() => {
    if (serverRestartBusyRef.current) return;
    if (isWeb()) {
      showSyncToast("error", t("Harbor's streaming server only runs in the desktop app."));
      return;
    }
    serverRestartBusyRef.current = true;
    showSyncToast("ok", t("Restarting the streaming server…"));
    void (async () => {
      const failure = await restartCastServer();
      if (failure) {
        serverRestartBusyRef.current = false;
        showSyncToast("error", t("Couldn't restart the streaming server."));
        return;
      }
      const ready = await awaitCastServerReady(10_000);
      serverRestartBusyRef.current = false;
      if (!ready) {
        showSyncToast("error", t("The streaming server didn't come back up."));
        return;
      }
      const url = isSwitchedActive ? activeMediaSrc.url : (transcodedUrl ?? src.url);
      if (isBundledEngineUrl(url) || isLocalEngineUrl(url)) {
        reloadSource();
        return;
      }
      showSyncToast("ok", t("Streaming server restarted."));
    })();
  }, [activeMediaSrc, isSwitchedActive, reloadSource, showSyncToast, src.url, t, transcodedUrl]);

  const cycleAudio = useCallback(
    (direction: 1 | -1) => {
      const next = nextAudioTrack(snapRef.current.audioTracks, direction);
      if (!next) return;
      bridgeRef.current?.setAudioTrack(next.id);
      if (next.lang) writePlayerPrefs(src.meta.id, { audioLang: next.lang });
      showSyncToast("ok", t("Audio: {name}", { name: trackDisplayName(next) }));
    },
    [showSyncToast, src.meta.id, t],
  );
  const stepSubtitleSize = useCallback(
    (direction: 1 | -1) => {
      const size = stepSubFontSize(settings.subFontSize, direction);
      if (size !== settings.subFontSize) update({ subFontSize: size });
      showSyncToast("ok", t("Subtitle size: {size}", { size }));
    },
    [settings.subFontSize, showSyncToast, t, update],
  );

  // Starts a download, cancels one in progress, or reveals a finished one, like the Download button.
  const downloadHotkey =
    download && !isLocalSrc && !isLiveLike
      ? () => {
          const kind = download.status.kind;
          if (kind === "downloading" || kind === "preparing") {
            download.cancel();
            showActionFeedback({ icon: "download", title: t("Download"), value: t("Cancelled") });
          } else if (kind === "done") {
            void download.reveal();
          } else {
            void download.start();
            showActionFeedback({ icon: "download", title: t("Download"), value: t("Started") });
          }
        }
      : undefined;

  const shortcutsAvailableRef = useRef(false);
  const canShowShortcuts = useCallback(() => shortcutsAvailableRef.current, []);
  const {
    holdSpeedActive,
    showStats,
    setShowStats,
    statsPage,
    setStatsPage,
    showConsole,
    setShowConsole,
    toggleStats,
    shortcuts,
    subtitleOffsetSec,
  } = usePlayerHotkeys({
    bridgeRef,
    snap,
    metaId: src.meta.id,
    svpActive,
    drawMode,
    setDrawMode,
    closePlayer,
    sourceError,
    returnToPreview: src.sportsDocked === false ? backFromPlayer : undefined,
    playPauseToggle,
    seekStep,
    seekTo,
    toggleFullscreen,
    togglePip: togglePipMode,
    fullscreen,
    cycleSubtitles,
    cycleAudio,
    onSubSize: stepSubtitleSize,
    onDownload: downloadHotkey,
    onCast: () => cast.openCastMenu(null),
    onEditLayout: bigPictureActive ? undefined : () => setLayoutEditorOpen(true),
    canShowShortcuts,
    playNext,
    playPrev,
    hasNextEpisode: hasNextEpisodeNow,
    hasPrevEpisode: hasPrevEpisodeNow,
    toggleSwitcher: () => setSwitcherOpen((v) => !v),
    toggleEpisodePanel: () => setEpisodePanelOpen((v) => !v),
    liveOverlay,
    toggleDvr: () => setDvrOpen((v) => !v),
    sleep,
    quickToolsEnabled,
    ab,
    frameGrab,
    onToggleAnime4k: () => {
      if (!anime4k.available) {
        showSyncToast("error", t("Anime4K isn't set up yet. Turn it on in Settings under Anime."));
        return;
      }
      const turningOn = anime4k.mode === "off";
      anime4k.setMode(turningOn ? "auto" : "off");
      flashAnime4k(turningOn);
    },
    onAnime4kOn: () => {
      if (!anime4k.available) {
        showSyncToast("error", t("Anime4K isn't set up yet. Turn it on in Settings under Anime."));
        return;
      }
      anime4k.setMode("auto");
      flashAnime4k(true);
    },
    onAnime4kOff: () => {
      anime4k.setMode("off");
      flashAnime4k(false);
    },
    onReloadSource: reloadSource,
    onRestartServer: restartStreamServer,
    gif,
    clip,
    videoFill,
    onVolumeFeedback: showVolumeFeedback,
    onOsd: showActionFeedback,
    onSpeedFeedback: showSpeedFeedback,
  });

  useEffect(() => {
    if (snap.status === "idle" || snap.status === "ended" || snap.status === "error") {
      clearMediaControls();
      return;
    }
    const ep = src.episode;
    const subtitle = ep ? `S${ep.season} E${ep.episode}${ep.name ? ` · ${ep.name}` : ""}` : "";
    const artUrl = src.episode?.still || src.meta.background || src.meta.poster || null;
    const vol = snap.muted ? 0 : snap.volume;
    const isPlaying = snap.status === "playing" && (snap.firstFrameReady || snap.positionSec > 0.3);
    const pos = getPlaybackPosition();
    updateMediaControls(isPlaying, src.meta.name, subtitle, artUrl, snap.durationSec, pos, vol);

    const unsub = subscribePlaybackClock(() => {
      const livePos = getPlaybackPosition();
      const currentSnap = snapRef.current;
      if (
        currentSnap.status === "idle" ||
        currentSnap.status === "ended" ||
        currentSnap.status === "error"
      ) {
        clearMediaControls();
        return;
      }
      const playingNow =
        currentSnap.status === "playing" && (currentSnap.firstFrameReady || livePos > 0.3);
      updateMediaControls(
        playingNow,
        src.meta.name,
        subtitle,
        artUrl,
        currentSnap.durationSec,
        livePos,
        vol,
      );
    });
    return () => unsub();
  }, [
    snap.status,
    snap.firstFrameReady,
    src.meta.name,
    src.episode,
    src.meta.poster,
    src.meta.background,
    snap.durationSec,
    snap.volume,
    snap.muted,
  ]);
  useEffect(() => () => clearMediaControls(), []);

  const onPrevEpisode = useCallback(() => playPrevRef.current(), [playPrevRef]);
  const onNextEpisode = useCallback(() => playNextRef.current(), [playNextRef]);
  useRemotePlaybackBinding({
    bridgeRef,
    bridgeReady,
    snap,
    src,
    castDevice: cast.castDevice,
    castPlaying: cast.castPlaying,
    castPositionSec: cast.castPositionSec,
    playCast: cast.playCast,
    pauseCast: cast.pauseCast,
    seekCast: cast.seekCast,
    stopCast: cast.stopCast,
    onPickDevice: cast.onPickDevice,
    onPrevEpisode,
    onNextEpisode,
    hasPrevEpisode: hasPrevEpisodeNow,
    hasNextEpisode: hasNextEpisodeNow,
    onVolumeFeedback: showVolumeFeedback,
  });

  const {
    pendingResumeSec,
    acknowledgeResume,
    pendingSeekSec,
    initialSeek,
    startPaused,
    clearPendingSeek,
    sourceKey,
    resumeReady,
  } = useBridgeLoad({
    androidSrc: isAndroid() && engine === "mpv" ? activeMediaSrc : undefined,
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
  });
  pendingStartRef.current = initialSeek ? pendingSeekSec : null;

  usePendingSeekApply({
    pendingSeekSec,
    initialSeek,
    sourceKey,
    startPaused,
    preserveExactPosition: src.startPositionMs != null,
    clearPendingSeek,
    durationSec: snap.durationSec,
    bridgeRef,
    inRoomRef,
  });

  useStubDetection({ src, snap, onStub: onStubEject, instantPlay: src.autoFired === true });

  const reloadLive = useCallback(() => {
    bridgeRef.current?.load({
      url: src.url,
      subtitles: src.subtitles,
      notWebReady: src.notWebReady,
      isLive: true,
      headers: src.headers,
    });
  }, [src.url, src.subtitles, src.notWebReady, src.headers]);

  useAutoEndExit({
    src,
    snap,
    nextEp: airedNext,
    canChangeEpisode,
    roomGuest,
    isLive: isLiveLike,
    suspend: (queueOrSleepArmed && !isLiveLike) || endScreen.open,
    startedNearEndRef,
    reloadLive,
    closePlayer,
  });

  useQueueAdvance({
    src,
    snap,
    queue,
    isLive: isLiveLike,
    roomGuest,
    inRoom,
    queueDrivesNav: queuePlaybackEnabled,
    instantPlay: settings.instantPlay,
    startedNearEndRef,
    openPicker,
    replacePlayerSrc,
    closePlayer,
  });

  const cancelToPicker = useCallback(() => {
    if (isLocalSrc || src.meta.id?.startsWith("iptv:")) {
      void closePlayer();
      return;
    }
    bridgeRef.current?.destroy();
    bridgeRef.current = null;
    openPicker(src.meta, src.episode, {
      autoPlay: false,
      queueItemId: src.queueItemId,
      startPositionMs: placeMs,
    });
  }, [
    bridgeRef,
    closePlayer,
    isLocalSrc,
    openPicker,
    placeMs,
    src.episode,
    src.meta,
    src.queueItemId,
  ]);
  const { variant: streamPillVariant, dismiss: dismissStreamPill } = useStreamPill({
    srcUrl: src.url,
    snap,
    pipMode,
    showWaiting,
    isLocalSrc,
    slowLoad,
    inRoom,
    streamCheckOpen,
    sourceFailed: sourceError != null,
  });

  const playStreamRef = liveStreamRef ?? src.streamRef;
  const playUrl = liveUrl ?? src.url;
  useSeekr({
    apiKey: settings.seekrApiKey,
    metaId: src.meta.id,
    imdbId: src.imdbId ?? resolvedImdbId,
    imdbIdVerified: src.imdbId ? src.imdbIdVerified : resolvedImdbVerified,
    type: src.meta.type,
    episode: src.episode,
    durationSec: snap.durationSec,
    enabled: settings.seekPreviewEnabled,
    isLive: isLiveLike,
  });
  useTrickplay({
    url: playUrl,
    headers: src.headers,
    enabled: settings.seekPreviewEnabled,
    isLive: isLiveLike,
    playing: snap.status === "playing",
    buffering: snap.buffering,
    durationSec: snap.durationSec,
    pinJumpTargets: jumpDigitsShown,
  });
  const adSegments = useAdSegments(
    src.meta.id,
    src.imdbId ?? null,
    playStreamRef,
    playUrl,
    withinAdWindow(src.meta) || settings.adSkipEnabled,
  );
  const skipSegments = useSkipSegments(
    src.meta,
    src.episode,
    snap.chapters,
    snap.durationSec,
    adSegments,
  );
  useEffect(() => {
    setSkipSegmentsView(skipSegments);
    return () => setSkipSegmentsView([]);
  }, [skipSegments]);

  useMpvEmbed({ engine, embedActive: embedActive && !src.pipDocked });

  useSdrBoostGate({
    engine,
    hdrGamma: snap.hdrGamma,
    enabled: settings.mpvTweaks?.["inverse-tone-mapping"] === "yes",
  });

  // Mirrors where StageOverlays renders the panel, so it never sits open while hidden.
  const shortcutsAvailable = !docked && !pipMode;
  shortcutsAvailableRef.current = shortcutsAvailable;
  const closeShortcuts = shortcuts.close;
  useEffect(() => {
    if (!shortcutsAvailable) closeShortcuts();
  }, [closeShortcuts, shortcutsAvailable]);

  const { mpvEmbedWindowsActive, stageBg } = embedFlags(
    engine,
    embedActive,
    snap.videoWidth,
    snap.videoHeight,
  );
  const { loaderActive } = useEverPlayed({
    url: src.url,
    status: snap.status,
    durationSec: snap.durationSec,
    swappingEp,
    swapResolvingKey,
  });
  const [loaderShowing, setLoaderShowing] = useState(false);
  // One lever. showChrome feeds the transport, the quick tools, the ad-report
  // button, the X-ray overlay and the P2P chip, and none of them belong on a
  // television. Big Picture renders its own.
  const showChrome =
    !screenLocked &&
    !layoutEditorOpen &&
    !loaderActive &&
    !loaderShowing &&
    !tenFoot &&
    (chromeVisible || drawMode);
  const liveShellSnap =
    cast.castDevice && !cast.audioRouting
      ? { ...snap, status: (cast.castPlaying ? "playing" : "paused") as typeof snap.status }
      : snap;
  if (showChrome) shellSnapRef.current = liveShellSnap;
  const shellSnap = showChrome ? liveShellSnap : shellSnapRef.current;
  const volumeRef = useRef(snap.volume);
  useEffect(() => {
    volumeRef.current = snap.volume;
  }, [snap.volume]);
  const onVolumeWheel = useCallback(
    (deltaY: number) => {
      const dir = deltaY < 0 ? 1 : -1;
      const boost = !isKid && bridgeRef.current?.capabilities().engine === "mpv";
      const max = boost ? Math.max(1, Math.min(6, settings.volumeBoostMax || 2)) : 1;
      const next = Math.min(max, Math.max(0, volumeRef.current + dir * 0.05));
      volumeRef.current = next;
      bridgeRef.current?.setVolume(next);
      bridgeRef.current?.setMuted(false);
      writePlayerVolume({ volume: next, muted: false });

      if (settings.playerVolumeSfx) SFX.volumeChange(dir > 0);
      showVolumeFeedback(next, false);
    },
    [showVolumeFeedback, isKid, settings.playerVolumeSfx, settings.volumeBoostMax],
  );
  const onEndScreenVolume = useCallback(
    (value: number) => {
      const next = Math.max(0, Math.min(1, value));
      volumeRef.current = next;
      bridgeRef.current?.setVolume(next);
      bridgeRef.current?.setMuted(false);
      writePlayerVolume({ volume: next, muted: false });
      showVolumeFeedback(next, false);
    },
    [showVolumeFeedback],
  );
  const onEndScreenMute = useCallback(() => {
    const next = !snapRef.current.muted;
    bridgeRef.current?.setMuted(next);
    writePlayerVolume({ volume: volumeRef.current, muted: next });
    showVolumeFeedback(volumeRef.current, next);
  }, [showVolumeFeedback]);

  const retrySource = () => {
    clearSourceError();
    openPicker(src.meta, src.episode, {
      autoPlay: true,
      queueItemId: src.queueItemId,
      startPositionMs: placeMs,
    });
  };

  const onLoaderRetry = useCallback(() => {
    const b = bridgeRef.current;
    if (b) {
      void b.load({
        url: src.url,
        subtitles: src.subtitles,
        notWebReady: src.notWebReady,
        isLive: isLivePlaybackSrc(src),
        headers: src.headers,
      });
    }
  }, [src]);

  const playerExtras: PlayerExtras = {
    androidTools: isAndroid()
      ? {
          streamUrl: activeUrlRef.current,
          onConsole: settings.mpvConsole ? () => setShowConsole(true) : undefined,
        }
      : undefined,
    stats: { on: showStats, toggle: toggleStats },
    jump: isLiveLike ? undefined : { to: seekTo, durationSec: snap.durationSec },
    loop: quickToolsEnabled ? ab : undefined,
    gif: quickToolsEnabled ? gif : undefined,
    onClip: quickToolsEnabled ? clip.openChooser : undefined,
    onClipSave: quickToolsEnabled ? clip.saveClip : undefined,
    screenLock: screenLockEnabled ? lockScreen : undefined,
    onPrevChannel: liveOverlay.isLive ? liveOverlay.goPrevChannel : undefined,
    onReloadSource: reloadSource,
    onRestartServer: isWeb() ? undefined : restartStreamServer,
    onFrameStep: bridgeRef.current?.frameStep
      ? (dir) => bridgeRef.current?.frameStep?.(dir)
      : undefined,
    onEditLayout: tenFoot ? undefined : () => setLayoutEditorOpen(true),
  };

  const onStageClick = () => {
    if (!phonePlayer) return playPauseToggle();
    if (chromeVisible) hideChrome();
    else wakeChrome();
  };
  const overlayProps: PlayerOverlayLayersProps = {
    tenFoot,
    bpOwnsVisibility,
    playerExtras,
    snap,
    engine,
    src,
    homeServerQualityControl: (
      <HomeServerQualityControl
        src={src}
        playing={playing}
        theme={resolveChromeTheme(settings.theme, settings.playerChromeTheme)}
        replace={replacePlayerSrc}
      />
    ),
    adStreamRef: playStreamRef,
    adUrl: playUrl,
    subShowInPip: settings.subShowInPip,
    subAssNative,
    showStats,
    mpvDetailedStats: Boolean(settings.mpvDetailedStats),
    statsPage,
    onStatsPageChange: setStatsPage,
    onCloseStats: () => setShowStats(() => false),
    showConsole,
    onCloseConsole: () => setShowConsole(false),
    showShortcuts: shortcuts.open,
    closeShortcuts: shortcuts.close,
    holdSpeedActive: holdSpeedActive || holdSpeed.active,
    holdSpeed,
    subtitleOffsetSec,
    volumeIndicator,
    volumeHudPosition: settings.playerVolumeHudPosition,
    speedIndicator,
    speedHudPosition: settings.playerSpeedHudPosition,
    actionIndicator: osd.state,
    cropMode: videoFill.mode,
    onCropMode: videoFill.setMode,
    anime4kMode: anime4k.mode,
    onAnime4kMode: anime4k.setMode,
    anime4kAvailable: anime4k.available,
    subDropToast: svpToast ?? subDropToast,
    pipMode,
    drawMode,
    cast,
    pickAnother,
    pickAnotherOrGuide,
    onStageClick,
    playPauseToggle,
    toggleFullscreen,
    onVolumeWheel,
    onVolumeFeedback: showVolumeFeedback,
    onSpeedFeedback: showSpeedFeedback,
    isLocalSrc,
    swappingEp,
    swapResolvingKey,
    closePlayer,
    onBack: backFromPlayer,
    cancelToPicker,
    engineStats,
    isP2pEngine,
    setLoaderShowing,
    onLoaderRetry,
    bridgeRef,
    strokes,
    hideOthersDrawings,
    clientId,
    selfName,
    selfColor,
    onDrawStart,
    onDrawPoint,
    onDrawEnd,
    clearStrokes,
    showWaiting,
    pendingResumeSec,
    pendingSeekSec,
    skipSegments,
    hasNextEpisode: hasNextEpisodeNow,
    hasNextEpDisplay: canChangeEpisode && !autoNextCancelled && !!airedNext,
    nextEp: canChangeEpisode && !autoNextCancelled ? airedNext : null,
    nextEpMask,
    pillsVisible: hasStarted || !inRoom,
    allowAutoSkip: !roomGuest && resumeReady,
    seekTo,
    goToEpisode,
    playNext,
    playPrev,
    hasPrevEpisodeNow,
    setAutoNextCancelled,
    showChrome: endScreen.open ? false : showChrome,
    ab,
    frameGrabToast: frameGrab.toast,
    onScreenshot: () => frameGrab.trigger(),
    gif,
    clip,
    loaderActive,
    sourceError,
    retrySource,
    playerShellId: settings.playerShellId,
    shellSnap,
    snapRef,
    fullscreen,
    showDraw: inRoom && roomSnapshot.participants.length > 1 && !cast.castDevice,
    metaId: src.meta.id,
    setAnyMenuOpen,
    onSeekStep: seekStep,
    rememberSubChoice,
    togglePipMode,
    setDrawMode,
    wakeChrome,
    setHideOthersDrawings,
    canPickAnother: !liveOverlay.isLive || !inRoom || isHost,
    resolvedImdbId,
    resolvedImdbVerified,
    contentAdvisory,
    tmdbKey: settings.tmdbKey ?? null,
    download: isLocalSrc ? undefined : download,
    liveOverlay,
    setDvrOpen,
    openDvr: liveOverlay.isLive ? () => setDvrOpen(true) : undefined,
    sleep,
    adjacentPrev: adjacent.prev,
    adjacentNext: adjacent.next,
    canChangeEpisode,
    inRoom,
    participants: roomSnapshot.participants,
    hostClientId: roomSnapshot.hostClientId,
    syncState: roomSnapshot.syncState,
    participantStatus: roomSnapshot.participantStatus,
    participantOffset: roomSnapshot.participantOffset,
    avatarsVisible: chromeVisible || !playing,
    presenceMap,
    participantLocations,
    now,
    avatarsCorner,
    avatarsHidden,
    chat,
    sendChat,
    onReact: reactionsSupported ? reactToRoom : undefined,
    reactions: floatingReactions,
    chromeVisible,
    chatCorner,
    chatHidden,
    isHost,
    staleIds: lobby.staleIds,
    guestEscapeReady: lobby.guestEscapeReady,
    autoStartAt: lobby.autoStartAt,
    onCancelAutoStart: lobby.cancelAutoStart,
    syncNotice: roomSyncNotice?.notice ?? null,
    onKeepWatching: roomSyncNotice?.onKeepWatching,
    activityNotice: activityNotice.notice,
    onStart: lobby.startHost,
    onPlayWithoutSync: lobby.playWithoutSync,
    guestHostSource,
    liveUrl,
    currentInfoHash: playStreamRef?.infoHash ?? null,
    currentFileIdx: playStreamRef?.fileIdx ?? null,
    currentRef: playStreamRef ?? null,
    switcherOpen,
    foreignNotice,
    onDismissForeign: () => setForeignNotice(null),
    streamPillVariant,
    mpvEmbedWindowsActive,
    setStreamCheckOpen,
    dismissStreamPill,
    dvrOpen,
    setSwitcherOpen,
    onSwitchStream,
    debridSlugs: debrids.map((d) => d.slug),
    isSeriesPlayback: showEpisodePanel,
    queueSessionAvailable,
    queuePlaybackEnabled,
    episodePanelOpen,
    setEpisodePanelOpen,
    upNextButtonVisible:
      showEpisodePanel &&
      chromeVisible &&
      !episodePanelOpen &&
      !switcherOpen &&
      !pipMode &&
      !drawMode &&
      !episodesHidden &&
      !roomGuest,
    episodesCorner,
    episodesHidden,
    roomGuest,
    onHostAdvance: broadcastEpisode,
    watchedFor,
    acknowledgeResume,
    showHeaderWarning: showHeaderWarning && !streamPillVariant,
    showNoAudioWarning,
    onUseMpv: () => update({ playerEngine: "mpv" }),
    onDismissNoAudio: () => setNoAudioDismissed(true),
    // Text-sync props (preserved from fork)
    onEnterSync: handleEnterSync,
    syncMode: textSync.syncMode,
    syncApi: textSync,
    syncToast,
    onSyncPlayPause: playPauseToggle,
    avoidTopLock:
      !docked &&
      screenLockEnabled &&
      !(screenLocked && !!streamPillVariant && !switcherOpen) &&
      (screenLocked
        ? screenLockControlsVisible
        : showChrome && !streamPillVariant && !switcherOpen),
  };
  const prefetchAddonId = liveStreamRef?.addonId ?? src.streamRef?.addonId ?? null;
  const prefetchNextEpisode =
    settings.autoPlayNextEpisode &&
    !sleepAtEndArmed &&
    (!queuePlaybackEnabled || queueNextSameSeries) &&
    !isLiveLike &&
    canChangeEpisode &&
    !!airedNext &&
    (src.meta.type === "series" || /^(kitsu|mal|anilist|anidb):/.test(src.meta.id)) &&
    prefetchAddonId
      ? airedNext
      : null;
  const prefetchTarget = useMemo(
    () =>
      prefetchNextEpisode &&
      src.meta.id.startsWith("tt") &&
      src.episode?.sourceMetaId &&
      !prefetchNextEpisode.sourceMetaId
        ? { ...prefetchNextEpisode, sourceMetaId: src.episode.sourceMetaId }
        : prefetchNextEpisode,
    [prefetchNextEpisode, src.meta.id, src.episode?.sourceMetaId],
  );
  // A cursor change on the whole stage forces inherited style updates
  // throughout both control bars on webOS. The click surface covers the video.
  const surfaceCursor = isTvBuild() && !screenLocked && !drawMode && !docked && !pipMode;
  return (
    <main
      ref={stageRef}
      data-harbor-player
      data-hide-video-cursor={(surfaceCursor && cursorStyle.cursor === "none") || undefined}
      data-tv-focus-scope={(!tenFoot && lgRemote) || undefined}
      data-detached={src.pipDocked || undefined}
      inert={src.pipDocked || undefined}
      data-docked={docked}
      data-native-dock={nativeDock}
      data-audio-only={docked && dockMinimized}
      tabIndex={-1}
      dir="ltr"
      className={`fixed z-[100] overflow-hidden ${docked ? "sports-player-dock" : "inset-0"} ${stageBg}`}
      style={{
        ...(screenLocked || surfaceCursor
          ? { cursor: "var(--harbor-cursor-default, default)" }
          : cursorStyle),
        ...dockDrag.style,
        ...(src.pipDocked ? { visibility: "hidden", pointerEvents: "none" } : {}),
      }}
      onMouseMove={phonePlayer ? undefined : wakeChrome}
      onMouseEnter={phonePlayer ? undefined : wakeChrome}
    >
      {prefetchNextEpisode && prefetchAddonId && (
        <NextEpisodePrefetch
          key={`${src.meta.id}:${prefetchNextEpisode.season}:${prefetchNextEpisode.episode}:${prefetchNextEpisode.videoId ?? ""}`}
          meta={src.meta}
          nextEpisode={prefetchTarget ?? prefetchNextEpisode}
          imdbId={resolvedImdbId}
          imdbVerified={resolvedImdbVerified}
          addonId={prefetchAddonId}
          durationSec={snap.durationSec}
        />
      )}
      <div
        ref={videoMountRef}
        data-player-video-mount
        className="absolute"
        style={{
          left: shrinkEndScreen ? 32 : 0,
          bottom: shrinkEndScreen ? 56 : 0,
          width: shrinkEndScreen ? "clamp(340px, 18vw, 560px)" : "100%",
          height: shrinkEndScreen ? "calc(clamp(340px, 18vw, 560px) * 0.5625)" : "100%",
          borderRadius: shrinkEndScreen ? 14 : 0,
          overflow: shrinkEndScreen ? "hidden" : undefined,
          transition:
            "left 340ms cubic-bezier(0.22,1,0.36,1), bottom 340ms cubic-bezier(0.22,1,0.36,1), width 340ms cubic-bezier(0.22,1,0.36,1), height 340ms cubic-bezier(0.22,1,0.36,1)",
        }}
        onPointerDown={holdSpeed.onPointerDown}
        onPointerUp={holdSpeed.onPointerUp}
        onPointerCancel={holdSpeed.onPointerCancel}
        onLostPointerCapture={holdSpeed.onLostPointerCapture}
        onClick={(e) => {
          if (e.target !== e.currentTarget) return;
          if (drawMode || pipMode) return;
          if (holdSpeed.consumeClick()) return;
          if (phonePlayer) return onStageClick();
          if (dismissedJustNow()) {
            clearOverlayDismiss();
            return;
          }
          const resuming = snap.status !== "playing";
          playPauseToggle();
          if (resuming) hideForResume();
        }}
      />
      {docked && (
        <SportsDockControls
          dragHandlers={dockDrag.handlers}
          src={src}
          snap={snap}
          bridge={bridgeRef.current}
          minimized={dockMinimized}
          onMinimize={() => setDockMinimized((value) => !value)}
          onPlayPause={playPauseToggle}
          onClose={() => void closePlayer()}
          onExpand={() => {
            setDockMinimized(false);
            replacePlayerSrc({ ...src, sportsDocked: false });
          }}
          onFullscreen={() => {
            setDockMinimized(false);
            replacePlayerSrc({ ...src, sportsDocked: false });
            toggleFullscreen();
          }}
        />
      )}
      {!docked && <PlayerOverlayLayers {...overlayProps} />}
      {layoutEditorOpen && (
        <Suspense fallback={null}>
          <InPlayerLayoutEditor theme={chromeTheme} onClose={() => setLayoutEditorOpen(false)} />
        </Suspense>
      )}
      {endScreen.open && (
        <EndScreen
          mode={endScreen.mode}
          src={src}
          items={endScreen.items}
          focused={endScreen.focused}
          countdown={endScreen.countdown}
          countdownTotal={endScreen.countdownTotal}
          tmdbKey={settings.tmdbKey}
          paused={snap.status !== "playing"}
          durationSec={snap.durationSec}
          volume={snap.volume}
          muted={snap.muted}
          onTogglePlay={playPauseToggle}
          onVolume={onEndScreenVolume}
          onToggleMute={onEndScreenMute}
          onFocus={endScreen.focus}
          onPlay={playFromEndScreen}
          onInfo={(meta) => {
            void closePlayer().then(() => openMeta(meta));
          }}
          onInteract={endScreen.interact}
          onClose={() => void closePlayer()}
          onDismiss={endScreen.dismiss}
        />
      )}
      {!docked && ((!streamPillVariant && !switcherOpen) || screenLocked) && (
        <PlayerInteractionLockControls
          enabled={screenLockEnabled}
          locked={screenLocked}
          visible={screenLocked ? screenLockControlsVisible : showChrome}
          belowStreamPill={screenLocked && !!streamPillVariant && !switcherOpen}
          compactStreamPill={mpvEmbedWindowsActive}
          binding={screenLockBinding}
          onLock={lockScreen}
          onUnlock={unlockScreen}
        />
      )}
      {stillPrompt && (
        <StillWatchingPrompt
          show={src.meta.name ?? ""}
          nextLabel={
            src.meta.type === "series"
              ? `S${stillPrompt.season} E${stillPrompt.episode}`
              : undefined
          }
          onContinue={continueWatching}
          onExit={stopWatching}
        />
      )}
      {sourceError && !docked && !tenFoot && (
        <SourceErrorCard
          error={sourceError}
          onChoose={() => {
            clearSourceError();
            openPicker(src.meta, src.episode, {
              autoPlay: false,
              queueItemId: src.queueItemId,
              startPositionMs: placeMs,
            });
          }}
          onRetry={retrySource}
          onLeave={() => void closePlayer()}
        />
      )}
      {!tenFoot && <LeaveConfirmModal />}
    </main>
  );
}
