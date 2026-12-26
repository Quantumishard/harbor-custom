import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type Dispatch,
  type RefObject,
  type SetStateAction,
} from "react";
import type { ActionFeedback } from "@/components/player/action-indicator";
import { useT } from "@/lib/i18n";
import type { PlayerBridge, PlayerSnapshot, TrackInfo } from "@/lib/player/bridge";
import type { AbLoopState } from "./use-ab-loop";
import type { SourceError } from "./use-auto-retry";
import { useClipRecorder } from "./use-clip-recorder";
import { useFrameGrab } from "./use-frame-grab";
import { useGifRecorder } from "./use-gif-recorder";
import { useKeyboardShortcuts } from "./use-keyboard-shortcuts";
import { useLiveChannelOverlay } from "./use-live-channel-overlay";
import { useSleepTimer } from "./use-sleep-timer";
import { useVideoFill, ZOOM_STEP } from "./use-video-fill";

export function usePlayerHotkeys(params: {
  bridgeRef: RefObject<PlayerBridge | null>;
  snap: PlayerSnapshot;
  metaId: string;
  svpActive: boolean;
  drawMode: boolean;
  setDrawMode: Dispatch<SetStateAction<boolean>>;
  closePlayer: () => Promise<void>;
  sourceError: SourceError | null;
  returnToPreview?: () => void;
  playPauseToggle: () => void;
  seekStep: (delta: number) => void;
  seekTo: (sec: number) => void;
  toggleFullscreen: () => void;
  togglePip: () => void;
  fullscreen: boolean;
  cycleSubtitles: (direction: 1 | -1) => TrackInfo | null | undefined;
  cycleAudio: (direction: 1 | -1) => void;
  onSubSize: (direction: 1 | -1) => void;
  onDownload?: () => void;
  onCast?: () => void;
  onEditLayout?: () => void;
  canShowShortcuts: () => boolean;
  playNext: () => void;
  playPrev: () => void;
  hasNextEpisode: boolean;
  hasPrevEpisode: boolean;
  toggleSwitcher: () => void;
  toggleEpisodePanel: () => void;
  liveOverlay: ReturnType<typeof useLiveChannelOverlay>;
  toggleDvr: () => void;
  sleep: ReturnType<typeof useSleepTimer>;
  quickToolsEnabled: boolean;
  frameGrab: ReturnType<typeof useFrameGrab>;
  gif: ReturnType<typeof useGifRecorder>;
  clip: ReturnType<typeof useClipRecorder>;
  videoFill: ReturnType<typeof useVideoFill>;
  onToggleAnime4k?: () => void;
  onAnime4kOn?: () => void;
  onAnime4kOff?: () => void;
  onReloadSource?: () => void;
  onRestartServer?: () => void;
  onVolumeFeedback?: (volume: number, muted: boolean) => void;
  onOsd?: (feedback: ActionFeedback) => void;
  onSpeedFeedback?: (rate: number) => void;
  ab?: AbLoopState;
}) {
  const {
    bridgeRef,
    snap,
    metaId,
    svpActive,
    drawMode,
    setDrawMode,
    closePlayer,
    sourceError,
    returnToPreview,
    playPauseToggle,
    seekStep,
    seekTo,
    toggleFullscreen,
    togglePip,
    fullscreen,
    cycleSubtitles,
    cycleAudio,
    onSubSize,
    onDownload,
    onCast,
    onEditLayout,
    canShowShortcuts,
    playNext,
    playPrev,
    hasNextEpisode,
    hasPrevEpisode,
    toggleSwitcher,
    toggleEpisodePanel,
    liveOverlay,
    toggleDvr,
    sleep,
    quickToolsEnabled,
    frameGrab,
    gif,
    clip,
    videoFill,
    onToggleAnime4k,
    onAnime4kOn,
    onAnime4kOff,
    onReloadSource,
    onRestartServer,
    onVolumeFeedback,
    onOsd,
    onSpeedFeedback,
    ab,
  } = params;

  const t = useT();
  const [showStats, setShowStatsState] = useState(false);
  const [statsPage, setStatsPage] = useState<0 | 1 | 2 | 3 | 4 | 5>(1);
  const [showConsole, setShowConsole] = useState(false);
  // Only a toggle from the keyboard confirms on screen, not the initial state.
  const statsToggled = useRef(false);
  const setShowStats = useCallback((updater: (prev: boolean) => boolean) => {
    statsToggled.current = true;
    setShowStatsState(updater);
  }, []);
  useEffect(() => {
    if (!statsToggled.current) return;
    statsToggled.current = false;
    onOsd?.({ icon: "stats", title: t("Stats"), value: showStats ? t("On") : t("Off") });
  }, [showStats, onOsd, t]);
  const toggleStats = useCallback(() => setShowStats((v) => !v), [setShowStats]);
  const [showShortcuts, setShowShortcuts] = useState(false);
  const closeShortcuts = useCallback(() => setShowShortcuts(false), []);
  const { holdSpeedActive, subtitleOffsetSec } = useKeyboardShortcuts({
    bridgeRef,
    snap,
    drawMode,
    setDrawMode,
    closePlayer,
    sourceError,
    returnToPreview,
    playPauseToggle,
    seekStep,
    seekTo,
    toggleFullscreen,
    togglePip,
    fullscreen,
    cycleSubtitles,
    cycleAudio,
    onSubSize,
    onDownload,
    onCast,
    onEditLayout,
    showStats,
    setShowStats,
    setStatsPage,
    showConsole,
    setShowConsole,
    showShortcuts,
    setShowShortcuts,
    canShowShortcuts,
    metaId,
    svpActive,
    onNextEp: hasNextEpisode ? playNext : undefined,
    onPrevEp: hasPrevEpisode ? playPrev : undefined,
    hasNextEp: hasNextEpisode,
    hasPrevEp: hasPrevEpisode,
    toggleSwitcher,
    toggleEpisodePanel,
    toggleGuide: () => {
      if (liveOverlay.isLive) liveOverlay.setOpen((o) => !o);
    },
    toggleDvr: () => {
      if (liveOverlay.isLive) toggleDvr();
    },
    toggleSleep: () => {
      if (sleep.mode.kind === "off") {
        sleep.set({ kind: "end_episode" });
        onOsd?.({ icon: "sleep", title: t("Sleep timer"), value: t("End of episode") });
      } else {
        sleep.cancel();
        onOsd?.({ icon: "sleep", title: t("Sleep timer"), value: t("Off") });
      }
    },
    onScreenshot: quickToolsEnabled ? () => frameGrab.trigger() : undefined,
    onGifRecord: quickToolsEnabled ? () => gif.toggle() : undefined,
    onClipRecord: quickToolsEnabled ? () => clip.openChooser() : undefined,
    onToggleCrop: () => videoFill.cycle(),
    onPanscanUp: () => videoFill.step(ZOOM_STEP),
    onPanscanDown: () => videoFill.step(-ZOOM_STEP),
    onPrevChannel: liveOverlay.isLive ? liveOverlay.goPrevChannel : undefined,
    onToggleAnime4k,
    onAnime4kOn,
    onAnime4kOff,
    onReloadSource,
    onRestartServer,
    onFrameStep: (dir) => bridgeRef.current?.frameStep?.(dir),
    onVolumeFeedback,
    onOsd,
    onSpeedFeedback,
    onLoopStart: quickToolsEnabled ? ab?.setA : undefined,
    onLoopEnd: quickToolsEnabled ? ab?.setB : undefined,
    onLoopClear: quickToolsEnabled ? ab?.clear : undefined,
  });

  return {
    holdSpeedActive,
    showStats,
    setShowStats,
    statsPage,
    setStatsPage,
    showConsole,
    setShowConsole,
    toggleStats,
    shortcuts: { open: showShortcuts, close: closeShortcuts },
    subtitleOffsetSec,
  };
}
