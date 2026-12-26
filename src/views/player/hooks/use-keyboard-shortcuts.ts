import { useEffect, useMemo, useRef, useState, type RefObject } from "react";
import type { PlayerBridge, PlayerSnapshot, TrackInfo } from "@/lib/player/bridge";
import { writePlayerPrefs } from "@/lib/player-prefs";
import { writePlayerVolume } from "@/lib/player-volume";
import {
  createHotkeyMatcher,
  digitFromEvent,
  effectiveBinding,
  eventToUnshiftedBinding,
  isPlayerHotkeyTarget,
  isTypingTarget,
  type HotkeyId,
} from "@/lib/hotkeys";
import { isWindowsDesktop } from "@/lib/platform";
import { isRtxHdrBlocked, isRtxVsrBlocked } from "@/lib/player/rtx-video-policy";
import { mediaKeyGate } from "@/lib/media-session";
import { setVideoOwnsMediaKeys } from "@/lib/player/media-key-owner";
import { useSettings } from "@/lib/settings";
import { isAnyFullscreen, exitAnyFullscreen } from "@/lib/fullscreen-state";
import { isBigPictureActive } from "@/lib/big-picture";
import { getLeaveConfirm, openLeaveConfirm } from "@/lib/player/leave-confirm";
import { isPlayerInteractionLocked } from "@/lib/player/interaction-lock";
import { HOLD_SPEED_DELAY_MS, holdSpeedRate } from "@/lib/player/hold-speed";
import { tracePlayback } from "@/lib/player/pause-trace";
import { round2 } from "../player-utils";
import { slowSpeedToggleRate, stepPlaybackRate } from "@/lib/seek-step";
import { SFX } from "@/lib/sfx";
import { dismissChatHistory } from "@/lib/together/chat-history-dismiss";
import type { ActionFeedback } from "@/components/player/action-indicator";
import { fmtTime } from "@/components/player/transport/transport-utils";
import { useT } from "@/lib/i18n";
import { flashJumpMarks, jumpTargets } from "@/lib/player/jump-marks";
import { subtitleTrackLanguageLabel } from "@/lib/subtitles/track-label";
import type { SourceError } from "./use-auto-retry";

type InputConfBinding = {
  key: string;
  cmd: string;
  repeatable: boolean;
};

const CANONICAL_MOD_ORDER = ["Shift", "Ctrl", "Alt", "Meta"] as const;

const MPV_SYMBOLIC_ALIASES: Record<string, string> = {
  BACKSPACE: "BS",
  DELETE: "DEL",
  ESCAPE: "ESC",
  INSERT: "INS",
  RETURN: "ENTER",
  PAGE_UP: "PGUP",
  PAGE_DOWN: "PGDWN",
  PGDOWN: "PGDWN",
};

function normalizeMpvKey(rawKey: string): string {
  const parts = rawKey.split("+");
  const hasTrailingPlus = rawKey.endsWith("+") && parts.length >= 2;
  const mods = hasTrailingPlus ? parts.slice(0, -2) : parts.slice(0, -1);
  const base = hasTrailingPlus ? "+" : (parts[parts.length - 1] ?? "");
  const modSet = new Set<string>();
  const extraMods: string[] = [];
  for (const m of mods) {
    const lm = m.toLowerCase();
    if (lm === "shift") modSet.add("Shift");
    else if (lm === "ctrl" || lm === "control") modSet.add("Ctrl");
    else if (lm === "alt") modSet.add("Alt");
    else if (lm === "meta" || lm === "super") modSet.add("Meta");
    else if (m) extraMods.push(m);
  }
  // Only fold case for multi-character symbolic names (e.g. space -> SPACE, BACKSPACE -> BS);
  // single Unicode code points in mpv input.conf are case-sensitive unless Shift+letter is specified (Shift+s -> S).
  let normBase =
    [...base].length > 1 ? (MPV_SYMBOLIC_ALIASES[base.toUpperCase()] ?? base.toUpperCase()) : base;
  if ([...normBase].length === 1 && modSet.has("Shift")) {
    if (/^[a-z]$/i.test(normBase)) {
      normBase = normBase.toUpperCase();
    }
    modSet.delete("Shift");
  }
  const orderedMods = [...CANONICAL_MOD_ORDER.filter((m) => modSet.has(m)), ...extraMods];
  return orderedMods.length > 0 ? `${orderedMods.join("+")}+${normBase}` : normBase;
}

function parseInputConf(raw?: string): Map<string, InputConfBinding> {
  const map = new Map<string, InputConfBinding>();
  if (!raw) return map;
  for (const line of raw.split("\n")) {
    let t = line.trim();
    if (!t || t.startsWith("#") || t.startsWith("//")) continue;
    t = t.replace(/^\{[^}]+\}\s+/, "").trim();
    const prefixRepeatable = /^repeatable\s+/i.test(t);
    t = t.replace(/^(?:repeatable|nonrepeatable|non-repeatable)\s+/i, "").trim();
    const firstSpace = t.search(/\s/);
    if (firstSpace > 0) {
      const key = t.slice(0, firstSpace).trim();
      const rawCmd = t.slice(firstSpace).trim();
      const cmdRepeatable = /^repeatable\s+/i.test(rawCmd);
      const cmd = rawCmd.replace(/^(?:repeatable|nonrepeatable|non-repeatable)\s+/i, "").trim();
      if (key && cmd) {
        const normalizedKey = normalizeMpvKey(key);
        map.set(normalizedKey, {
          key: normalizedKey,
          cmd,
          repeatable: prefixRepeatable || cmdRepeatable,
        });
      }
    }
  }
  return map;
}

function formatMpvProperty(val: unknown): string {
  if (val == null) return "";
  if (typeof val === "string") return val;
  if (typeof val === "number" || typeof val === "boolean") return String(val);
  if (Array.isArray(val)) {
    if (val.length === 0) return "none";
    const isMultiLineList = val.some(
      (item) =>
        typeof item === "string" && (item.includes("/") || item.includes("\\") || item.length > 25),
    );
    return val.map(formatMpvProperty).join(isMultiLineList ? "\n" : ", ");
  }
  if (typeof val === "object") {
    const entries = Object.entries(val as Record<string, unknown>);
    if (entries.length === 0) return "none";
    return entries.map(([k, v]) => `${k}=${formatMpvProperty(v)}`).join(", ");
  }
  return String(val);
}

async function triggerHarborOsd(cmd: string): Promise<void> {
  const showTextMatch = cmd.match(/show-text\s+(?:"([^"]+)"|'([^']+)'|([^\s;]+))/i);
  let template = showTextMatch
    ? (showTextMatch[1] ?? showTextMatch[2] ?? showTextMatch[3] ?? "")
    : "";

  if (!template) {
    const cycleMatch = cmd.match(/cycle-values\s+([a-zA-Z0-9_-]+)/i);
    if (cycleMatch) {
      template = `${cycleMatch[1]}: \${${cycleMatch[1]}}`;
    }
  }

  if (!template) return;

  const propMatches = Array.from(template.matchAll(/\$\{([a-zA-Z0-9_/-]+)\}/g));
  let result = template;

  if (propMatches.length > 0) {
    // Brief pause so mpv executes the action command and updates the property
    await new Promise((resolve) => setTimeout(resolve, 50));
    const { invoke } = await import("@tauri-apps/api/core");
    for (const m of propMatches) {
      const fullTag = m[0];
      const propName = m[1];
      try {
        let displayVal: string;
        try {
          displayVal = await invoke<string>("mpv_get_property_osd", { name: propName });
        } catch {
          const val = await invoke<unknown>("mpv_get_property", { name: propName });
          displayVal = formatMpvProperty(val);
        }
        result = result.split(fullTag).join(displayVal);
      } catch {
        // Ignore if property is unavailable
      }
    }
  }

  // Unescape literal newlines and tabs from input.conf so multiline text splits correctly
  result = result.replace(/\\n/g, "\n").replace(/\\N/g, "\n").replace(/\\t/g, "  ");

  window.dispatchEvent(new CustomEvent("harbor:osd", { detail: result }));
}

function eventToMpvKey(e: KeyboardEvent): string {
  let base = e.key;
  if (e.code === "Space" || e.key === " ") base = "SPACE";
  else if (e.code === "ArrowRight" || e.key === "ArrowRight") base = "RIGHT";
  else if (e.code === "ArrowLeft" || e.key === "ArrowLeft") base = "LEFT";
  else if (e.code === "ArrowUp" || e.key === "ArrowUp") base = "UP";
  else if (e.code === "ArrowDown" || e.key === "ArrowDown") base = "DOWN";
  else if (e.code === "Enter" || e.key === "Enter")
    base = e.code === "NumpadEnter" ? "KP_ENTER" : "ENTER";
  else if (e.code === "Escape" || e.key === "Escape") base = "ESC";
  else if (e.code === "Backspace" || e.key === "Backspace") base = "BS";
  else if (e.code === "Tab" || e.key === "Tab") base = "TAB";
  else if (e.key === "PageUp") base = "PGUP";
  else if (e.key === "PageDown") base = "PGDWN";
  else if (e.key === "Home") base = "HOME";
  else if (e.key === "End") base = "END";
  else if (e.key === "Insert") base = "INS";
  else if (e.key === "Delete") base = "DEL";
  else if (/^Numpad([0-9])$/.test(e.code)) base = `KP${e.code.slice(6)}`;
  else if (e.code === "NumpadDecimal") base = "KP_DEC";
  else if (/^F\d{1,2}$/i.test(e.key)) base = e.key.toUpperCase();

  // Canonical mpv modifier order: Shift+Ctrl+Alt+Meta+<key>
  // For single Unicode code-point printable keys, e.key already reflects Shift (e.g. '?' for Shift+/, 'S' for Shift+s).
  let prefix = "";
  if (e.shiftKey && [...base].length > 1) prefix += "Shift+";
  if (e.ctrlKey) prefix += "Ctrl+";
  if (e.altKey) prefix += "Alt+";
  if (e.metaKey) prefix += "Meta+";

  return prefix + base;
}

export function useKeyboardShortcuts(params: {
  bridgeRef: RefObject<PlayerBridge | null>;
  snap: PlayerSnapshot;
  drawMode: boolean;
  setDrawMode: (v: boolean) => void;
  closePlayer: () => void;
  sourceError?: SourceError | null;
  returnToPreview?: () => void;
  playPauseToggle: () => void;
  seekStep: (delta: number) => void;
  seekTo: (sec: number) => void;
  onFrameStep?: (dir: 1 | -1) => void;
  toggleFullscreen: () => void;
  togglePip?: () => void;
  fullscreen: boolean;
  cycleSubtitles: (direction: 1 | -1) => TrackInfo | null | undefined;
  cycleAudio?: (direction: 1 | -1) => void;
  onSubSize?: (direction: 1 | -1) => void;
  onDownload?: () => void;
  onCast?: () => void;
  onEditLayout?: () => void;
  showStats: boolean;
  setShowStats: (updater: (prev: boolean) => boolean) => void;
  setStatsPage: (page: 0 | 1 | 2 | 3 | 4 | 5) => void;
  showConsole?: boolean;
  setShowConsole?: (updater: (prev: boolean) => boolean) => void;
  showShortcuts: boolean;
  setShowShortcuts: (updater: (prev: boolean) => boolean) => void;
  canShowShortcuts?: () => boolean;
  metaId: string;
  svpActive: boolean;
  onNextEp?: () => void;
  onPrevEp?: () => void;
  hasNextEp?: boolean;
  hasPrevEp?: boolean;
  toggleSwitcher?: () => void;
  toggleEpisodePanel?: () => void;
  toggleGuide?: () => void;
  toggleDvr?: () => void;
  toggleSleep?: () => void;
  onScreenshot?: () => void;
  onGifRecord?: () => void;
  onClipRecord?: () => void;
  onToggleCrop?: () => void;
  onPanscanUp?: () => void;
  onPanscanDown?: () => void;
  onPrevChannel?: () => void;
  onToggleAnime4k?: () => void;
  onAnime4kOn?: () => void;
  onAnime4kOff?: () => void;
  onReloadSource?: () => void;
  onRestartServer?: () => void;
  onVolumeFeedback?: (volume: number, muted: boolean) => void;
  onOsd?: (feedback: ActionFeedback) => void;
  onSpeedFeedback?: (rate: number) => void;
  onLoopStart?: () => void;
  onLoopEnd?: () => void;
  onLoopClear?: () => void;
}) {
  const {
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
    onFrameStep,
    toggleFullscreen,
    togglePip,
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
    onNextEp,
    onPrevEp,
    hasNextEp,
    hasPrevEp,
    toggleSwitcher,
    toggleEpisodePanel,
    toggleGuide,
    toggleDvr,
    toggleSleep,
    onScreenshot,
    onGifRecord,
    onClipRecord,
    onToggleCrop,
    onPanscanUp,
    onPanscanDown,
    onPrevChannel,
    onToggleAnime4k,
    onAnime4kOn,
    onAnime4kOff,
    onReloadSource,
    onRestartServer,
    onVolumeFeedback,
    onOsd,
    onSpeedFeedback,
    onLoopStart,
    onLoopEnd,
    onLoopClear,
  } = params;
  const t = useT();
  const { settings, update } = useSettings();

  const inputConfMap = useMemo(() => {
    if (!settings.mpvInputConf?.trim()) return new Map<string, InputConfBinding>();
    return parseInputConf(settings.mpvInputConf);
  }, [settings.mpvInputConf]);

  const showStatsRef = useRef(showStats);
  showStatsRef.current = showStats;
  const showConsoleRef = useRef(Boolean(showConsole));
  showConsoleRef.current = Boolean(showConsole);
  const mpvConsoleRef = useRef(Boolean(settings.mpvConsole));
  mpvConsoleRef.current = Boolean(settings.mpvConsole);
  const mpvDetailedStatsRef = useRef(Boolean(settings.mpvDetailedStats));
  mpvDetailedStatsRef.current = Boolean(settings.mpvDetailedStats);
  const inputConfMapRef = useRef(inputConfMap);
  inputConfMapRef.current = inputConfMap;

  const hasEnabledScripts = Boolean(
    settings.customMpvScripts?.some((s) => s.enabled && s.path?.trim()),
  );
  const scriptBindingsRef = useRef<
    Map<string, { cmd: string; repeatable: boolean; priority: number }>
  >(new Map());
  useEffect(() => {
    scriptBindingsRef.current.clear();
    if (!hasEnabledScripts) {
      return;
    }
    let cancelled = false;
    let timer: number | null = null;
    const scheduleNext = (delayMs: number) => {
      if (!cancelled && typeof window.setTimeout === "function") {
        timer = window.setTimeout(() => void fetchScriptBindings(), delayMs);
      }
    };
    const fetchScriptBindings = async () => {
      const bridge = bridgeRef.current;
      if (!bridge) {
        scheduleNext(1500);
        return;
      }
      if (bridge.capabilities().engine !== "mpv") {
        scheduleNext(3000);
        return;
      }
      try {
        const { invoke } = await import("@tauri-apps/api/core");
        const list = await invoke<
          Array<{
            key?: string;
            cmd?: string;
            priority?: number;
            is_repeatable?: boolean;
            section?: string;
            owner?: string;
          }>
        >("mpv_get_property_node", { name: "input-bindings" });
        if (cancelled) return;
        if (Array.isArray(list)) {
          const map = new Map<string, { cmd: string; repeatable: boolean; priority: number }>();
          for (const item of list) {
            if (!item?.key || !item?.cmd) continue;
            const priority = typeof item.priority === "number" ? item.priority : 0;
            if (priority < 0) continue;
            const isScriptOwned =
              Boolean(item.owner) ||
              (Boolean(item.section) && item.section !== "default") ||
              /^(?:(?:repeatable|nonrepeatable|nonscalable|no-osd|osd-bar|osd-msg|osd-msg-bar|osd-auto|expand-properties|sync|async|raw)\s+)*(?:script-binding|script-message(?:-to)?)\b/i.test(
                item.cmd.trim(),
              );
            if (!isScriptOwned) {
              continue;
            }
            const normKey = normalizeMpvKey(item.key);
            const prev = map.get(normKey);
            if (!prev || priority >= prev.priority) {
              map.set(normKey, {
                cmd: item.cmd,
                repeatable: Boolean(item.is_repeatable) || /^repeatable\s+/i.test(item.cmd),
                priority,
              });
            }
          }
          scriptBindingsRef.current = map;
          scheduleNext(map.size === 0 ? 1500 : 8000);
        } else {
          scheduleNext(1500);
        }
      } catch {
        scheduleNext(1500);
      }
    };
    void fetchScriptBindings();
    return () => {
      cancelled = true;
      if (timer != null && typeof window.clearTimeout === "function") {
        window.clearTimeout(timer);
      }
    };
  }, [bridgeRef, hasEnabledScripts]);

  const overrides = settings.hotkeys ?? {};
  const seekBackStepSec = settings.seekBackStepSec;
  const seekForwardStepSec = settings.seekForwardStepSec;
  const seekBackStepShortSec = settings.seekBackStepShortSec;
  const seekForwardStepShortSec = settings.seekForwardStepShortSec;
  const seekBackStepLongSec = settings.seekBackStepLongSec;
  const seekForwardStepLongSec = settings.seekForwardStepLongSec;
  const speedDownStep = settings.speedDownStep;
  const speedUpStep = settings.speedUpStep;
  const halfSpeedRate = settings.halfSpeedRate;
  const [subtitleOffsetSec, setSubtitleOffsetSec] = useState<number | null>(null);
  const subtitleOffsetTimerRef = useRef<number | null>(null);
  const showSubtitleOffset = (delaySec: number) => {
    setSubtitleOffsetSec(delaySec);
    if (subtitleOffsetTimerRef.current != null) {
      window.clearTimeout(subtitleOffsetTimerRef.current);
    }
    subtitleOffsetTimerRef.current = window.setTimeout(() => {
      setSubtitleOffsetSec(null);
      subtitleOffsetTimerRef.current = null;
    }, 1800);
  };
  useEffect(
    () => () => {
      if (subtitleOffsetTimerRef.current != null) {
        window.clearTimeout(subtitleOffsetTimerRef.current);
      }
    },
    [],
  );

  // Pause and resume from a key or media button name the state they reached.
  const togglePlayRef = useRef(() => {});
  togglePlayRef.current = () => {
    const pausing = mediaRef.current.status === "playing";
    playPauseToggle();
    onOsd?.({
      icon: pausing ? "pause" : "play",
      title: t("Playback"),
      value: pausing ? t("Paused") : t("Resumed"),
    });
  };

  const holdRef = useRef<{
    key: string | null;
    timer: number | null;
    engaged: boolean;
    baseRate: number;
  }>({ key: null, timer: null, engaged: false, baseRate: 1 });
  const [holdSpeedActive, setHoldSpeedActive] = useState(false);
  const mediaRef = useRef({
    status: snap.status,
    playPauseToggle,
    seekStep,
    seekTo,
    onNextEp,
    onPrevEp,
    hasNextEp,
    hasPrevEp,
  });
  mediaRef.current = {
    status: snap.status,
    playPauseToggle,
    seekStep,
    seekTo,
    onNextEp,
    onPrevEp,
    hasNextEp,
    hasPrevEp,
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!e.key.startsWith("Media") && !isPlayerHotkeyTarget(e)) return;
      const match = createHotkeyMatcher(e, overrides, "Player");
      // Even a remapped close key must leave native button activation to the dialog.
      if (sourceError && (e.key === "Enter" || e.key === " " || !match("playerClose"))) return;
      if (isPlayerInteractionLocked()) {
        if (e.cancelable) e.preventDefault();
        return;
      }
      // The in-player layout editor owns the keyboard while it is open.
      if (document.querySelector("[data-layout-editor]")) return;
      if (isTypingTarget(e)) return;

      if (e.key === "Escape") {
        window.dispatchEvent(new CustomEvent("harbor:stats-hide"));
      }

      if (showStatsRef.current) {
        if (e.key === "Escape") {
          e.preventDefault();
          setShowStats(() => false);
          return;
        }
        if (mpvDetailedStatsRef.current && bridgeRef.current?.capabilities().engine === "mpv") {
          if (!e.ctrlKey && !e.metaKey && !e.altKey) {
            if (e.key >= "0" && e.key <= "5") {
              e.preventDefault();
              setStatsPage(parseInt(e.key, 10) as 0 | 1 | 2 | 3 | 4 | 5);
              return;
            }
          }
        }
      }

      if (e.key === "`" || e.key === "~") {
        if (showStatsRef.current) return;
        if (mpvConsoleRef.current && bridgeRef.current?.capabilities().engine === "mpv") {
          e.preventDefault();
          setShowConsole?.((v) => !v);
          return;
        }
      }

      if (showConsoleRef.current) {
        if (e.key === "Escape" || e.key === "`" || e.key === "~") {
          e.preventDefault();
          setShowConsole?.(() => false);
          return;
        }
      }

      // The panel is modal even when focus has drifted out of it: only the two
      // bindings that dismiss it reach the player while it is open.
      if (showShortcuts) {
        if (match("playerClose") || match("playerShortcuts")) {
          e.preventDefault();
          if (!e.repeat) setShowShortcuts(() => false);
        }
        return;
      }

      if (!sourceError && bridgeRef.current?.capabilities().engine === "mpv") {
        const mpvKey = eventToMpvKey(e);
        const matchedBinding =
          inputConfMapRef.current.get(mpvKey) ?? scriptBindingsRef.current.get(mpvKey);

        if (matchedBinding) {
          e.preventDefault();
          const matchedCmd = matchedBinding.cmd;

          // 1. Intercept standalone stats script-binding commands only when detailed stats are enabled
          const standaloneStatsMatch = matchedCmd
            .trim()
            .match(
              /^(?:no-osd\s+)?script-binding\s+stats\/(?:display-page-(\d+)|display-stats(?:-toggle)?)$/i,
            );
          if (standaloneStatsMatch && mpvDetailedStatsRef.current) {
            if (e.repeat) return;
            const pageNum = standaloneStatsMatch[1] ? parseInt(standaloneStatsMatch[1], 10) : 1;
            const isToggle = /display-stats-toggle/i.test(matchedCmd);
            window.dispatchEvent(
              new CustomEvent("harbor:toggle-stats-page", {
                detail: { page: pageNum, toggle: isToggle },
              }),
            );
            return;
          }

          // Ignore held-key DOM repeats for non-repeatable bindings
          if (e.repeat && !matchedBinding.repeatable) {
            return;
          }

          // 2. Harbor styled OSD HUD for show-text or cycle-values
          if (/show-text|cycle-values\b/i.test(matchedCmd)) {
            void triggerHarborOsd(matchedCmd);
          }

          // 3. Forward matched key through native mpv_keypress so mpv handles
          // comments, sections, prefixes (repeatable), and compound commands
          void import("@tauri-apps/api/core")
            .then(({ invoke }) => invoke("mpv_keypress", { key: mpvKey }))
            .catch(() => {});
          return;
        }
      }

      // Shift picks the fine step for these, so Shift plus their key still reaches them.
      const matchOrShifted = (id: HotkeyId) =>
        match(id) || (e.shiftKey && eventToUnshiftedBinding(e) === effectiveBinding(id, overrides));
      const seekBy = (delta: number) => {
        seekStep(delta);
        onOsd?.({
          icon: delta < 0 ? "rewind" : "forward",
          title: t("Seek"),
          value: `${delta < 0 ? "−" : "+"}${Math.abs(delta)}s`,
        });
      };
      const jumpTo = (sec: number, icon: "start" | "end" | "jump") => {
        seekTo(sec);
        onOsd?.({ icon, title: t("Position"), value: fmtTime(sec) });
      };

      if (e.key.startsWith("Media")) tracePlayback(`media-key-dom ${e.key}`);

      if (e.key === "MediaPlayPause") {
        e.preventDefault();
        if (mediaKeyGate()) togglePlayRef.current();
        return;
      }
      if (e.key === "MediaPlay") {
        e.preventDefault();
        if (mediaRef.current.status !== "playing" && mediaKeyGate()) togglePlayRef.current();
        return;
      }
      if (e.key === "MediaPause" || e.key === "MediaStop") {
        e.preventDefault();
        if (mediaRef.current.status === "playing" && mediaKeyGate()) togglePlayRef.current();
        return;
      }
      if (e.key === "MediaTrackNext" && hasNextEp && onNextEp) {
        e.preventDefault();
        if (mediaKeyGate()) onNextEp();
        return;
      }
      if (e.key === "MediaTrackPrevious" && hasPrevEp && onPrevEp) {
        e.preventDefault();
        if (mediaKeyGate()) onPrevEp();
        return;
      }

      if (match("playerClose")) {
        // A held key that just dismissed a panel must not go on to close playback.
        if (e.repeat) return;
        if (getLeaveConfirm().open) return;
        if (drawMode) {
          setDrawMode(false);
          return;
        }
        if (dismissChatHistory()) {
          e.preventDefault();
          return;
        }
        if (returnToPreview) {
          e.preventDefault();
          returnToPreview();
          return;
        }
        void (async () => {
          if (
            settings.playerEscExitsFullscreen &&
            !isBigPictureActive() &&
            (await isAnyFullscreen())
          ) {
            await exitAnyFullscreen();
            return;
          }
          if (settings.playerConfirmLeave && (!sourceError || sourceError.brokeOff)) {
            openLeaveConfirm((remember) => {
              if (remember) update({ playerConfirmLeave: false });
              closePlayer();
            });
            return;
          }
          closePlayer();
        })();
        return;
      }
      if (match("playerPip")) {
        e.preventDefault();
        if (!e.repeat) togglePip?.();
        return;
      }
      if (match("playerPlayPause")) {
        e.preventDefault();
        if (e.repeat) return;
        const h = holdRef.current;
        h.key = e.key;
        h.baseRate = snap.rate;
        h.timer = window.setTimeout(() => {
          h.timer = null;
          h.engaged = true;
          setHoldSpeedActive(true);
          bridgeRef.current?.setRate(holdSpeedRate(h.baseRate));
        }, HOLD_SPEED_DELAY_MS);
        return;
      }
      if (match("playerSeekBack10")) {
        e.preventDefault();
        seekBy(-seekBackStepSec);
        return;
      }
      if (match("playerSeekForward10")) {
        e.preventDefault();
        seekBy(seekForwardStepSec);
        return;
      }
      if (match("playerSeekBackShort")) {
        e.preventDefault();
        seekBy(-seekBackStepShortSec);
        return;
      }
      if (match("playerSeekForwardShort")) {
        e.preventDefault();
        seekBy(seekForwardStepShortSec);
        return;
      }
      if (match("playerSeekBack30")) {
        e.preventDefault();
        seekBy(-seekBackStepLongSec);
        return;
      }
      if (match("playerSeekForward30")) {
        e.preventDefault();
        seekBy(seekForwardStepLongSec);
        return;
      }
      if (match("playerFrameForward") && onFrameStep) {
        e.preventDefault();
        onFrameStep(1);
        onOsd?.({ icon: "frame-forward", title: t("Next frame"), value: "" });
        return;
      }
      if (match("playerFrameBack") && onFrameStep) {
        e.preventDefault();
        onFrameStep(-1);
        onOsd?.({ icon: "frame-back", title: t("Previous frame"), value: "" });
        return;
      }
      if (matchOrShifted("playerVolumeUp")) {
        e.preventDefault();
        const step = e.shiftKey ? 0.5 : 0.05;
        const max =
          bridgeRef.current?.capabilities().engine === "mpv"
            ? Math.max(1, Math.min(6, settings.volumeBoostMax || 2))
            : 1;
        const next = Math.min(max, Math.max(0, snap.volume + step));
        bridgeRef.current?.setVolume(next);
        bridgeRef.current?.setMuted(false);
        writePlayerVolume({ volume: next, muted: false });
        onVolumeFeedback?.(next, false);
        if (settings.playerVolumeSfx) SFX.volumeChange(true);
        return;
      }
      if (matchOrShifted("playerVolumeDown")) {
        e.preventDefault();
        const step = e.shiftKey ? 0.5 : 0.05;
        const max =
          bridgeRef.current?.capabilities().engine === "mpv"
            ? Math.max(1, Math.min(6, settings.volumeBoostMax || 2))
            : 1;
        const next = Math.min(max, Math.max(0, snap.volume - step));
        bridgeRef.current?.setVolume(next);
        bridgeRef.current?.setMuted(false);
        writePlayerVolume({ volume: next, muted: false });
        onVolumeFeedback?.(next, false);
        if (settings.playerVolumeSfx) SFX.volumeChange(false);
        return;
      }
      if (match("playerMute")) {
        e.preventDefault();
        const next = !snap.muted;
        bridgeRef.current?.setMuted(next);
        writePlayerVolume({ muted: next });
        onVolumeFeedback?.(snap.volume, next);
        if (settings.playerVolumeSfx) SFX.volumeChange(true);
        return;
      }
      if (match("playerFullscreen")) {
        e.preventDefault();
        toggleFullscreen();
        return;
      }
      if (match("playerCrop") && onToggleCrop) {
        e.preventDefault();
        onToggleCrop();
        return;
      }
      if (match("playerAnime4kToggle") && onToggleAnime4k) {
        e.preventDefault();
        onToggleAnime4k();
        return;
      }
      if (match("playerAnime4kOn") && onAnime4kOn) {
        e.preventDefault();
        onAnime4kOn();
        return;
      }
      if (match("playerAnime4kOff") && onAnime4kOff) {
        e.preventDefault();
        onAnime4kOff();
        return;
      }
      if (match("playerRtxHdrToggle")) {
        e.preventDefault();
        if (e.repeat) return;
        if (!isWindowsDesktop() || isRtxHdrBlocked(settings.playerHdrToSdr, svpActive)) return;
        if (bridgeRef.current?.capabilities().engine !== "mpv") return;
        update({ playerRtxHdr: !settings.playerRtxHdr });
        onOsd?.({
          icon: "video",
          title: t("RTX Video HDR"),
          value: settings.playerRtxHdr ? t("Off") : t("On"),
        });
        return;
      }
      if (match("playerRtxVsrToggle")) {
        e.preventDefault();
        if (e.repeat) return;
        if (!isWindowsDesktop() || isRtxVsrBlocked(svpActive)) return;
        if (bridgeRef.current?.capabilities().engine !== "mpv") return;
        update({ playerRtxVsr: !settings.playerRtxVsr });
        onOsd?.({
          icon: "video",
          title: t("RTX Video Super Resolution"),
          value: settings.playerRtxVsr ? t("Off") : t("On"),
        });
        return;
      }
      if (match("playerPanscanUp") && onPanscanUp) {
        e.preventDefault();
        onPanscanUp();
        return;
      }
      if (match("playerPanscanDown") && onPanscanDown) {
        e.preventDefault();
        onPanscanDown();
        return;
      }
      if (match("playerPrevChannel") && onPrevChannel) {
        e.preventDefault();
        onPrevChannel();
        return;
      }
      const cycleForward = match("playerSubtitleCycle") || match("playerSubtitleCycleAlt");
      if (cycleForward || match("playerSubtitleCycleBack")) {
        e.preventDefault();
        const track = cycleSubtitles(cycleForward ? 1 : -1);
        if (track !== undefined) {
          onOsd?.(
            track
              ? {
                  icon: "subtitles",
                  title: t("Subtitles"),
                  value: t(subtitleTrackLanguageLabel(track)),
                }
              : { icon: "subtitles-off", title: t("Subtitles"), value: t("Off") },
          );
        }
        return;
      }
      if (match("playerLoopStart") && onLoopStart) {
        e.preventDefault();
        if (e.repeat) return;
        onLoopStart();
        onOsd?.({ icon: "loop", title: t("A-B loop"), value: t("Start set") });
        return;
      }
      if (match("playerLoopEnd") && onLoopEnd) {
        e.preventDefault();
        if (e.repeat) return;
        onLoopEnd();
        onOsd?.({ icon: "loop", title: t("A-B loop"), value: t("End set") });
        return;
      }
      if (match("playerLoopClear") && onLoopClear) {
        e.preventDefault();
        if (e.repeat) return;
        onLoopClear();
        onOsd?.({ icon: "loop", title: t("A-B loop"), value: t("Off") });
        return;
      }
      if (match("playerNextEpisode") && hasNextEp && onNextEp) {
        e.preventDefault();
        onNextEp();
        return;
      }
      if (match("playerPrevEpisode") && hasPrevEp && onPrevEp) {
        e.preventDefault();
        onPrevEp();
        return;
      }
      if (match("playerStart")) {
        e.preventDefault();
        jumpTo(0, "start");
        return;
      }
      if (match("playerEnd")) {
        e.preventDefault();
        if (snap.durationSec > 0) jumpTo(snap.durationSec - 0.5, "end");
        return;
      }
      if (match("playerStats")) {
        e.preventDefault();
        setShowStats((v) => {
          if (!v) setStatsPage(1);
          return !v;
        });
        return;
      }
      const audioForward = match("playerAudioCycle");
      if ((audioForward || match("playerAudioCycleBack")) && cycleAudio) {
        e.preventDefault();
        if (e.repeat) return;
        cycleAudio(audioForward ? 1 : -1);
        return;
      }
      if (match("playerDownload") && onDownload) {
        e.preventDefault();
        if (!e.repeat) onDownload();
        return;
      }
      if (match("playerCast") && onCast) {
        e.preventDefault();
        if (!e.repeat) onCast();
        return;
      }
      if (match("playerEditLayout") && onEditLayout) {
        e.preventDefault();
        if (!e.repeat) onEditLayout();
        return;
      }
      if (match("playerSubSizeDown") && onSubSize) {
        e.preventDefault();
        onSubSize(-1);
        return;
      }
      if (match("playerSubSizeUp") && onSubSize) {
        e.preventDefault();
        onSubSize(1);
        return;
      }
      if (match("playerShortcuts")) {
        if (canShowShortcuts && !canShowShortcuts()) return;
        e.preventDefault();
        if (e.repeat) return;
        setShowShortcuts(() => true);
        return;
      }
      if (match("playerSpeedDown")) {
        e.preventDefault();
        const r = stepPlaybackRate(snap.rate, -speedDownStep);
        bridgeRef.current?.setRate(r);
        writePlayerPrefs(metaId, { rate: r });
        onSpeedFeedback?.(r);
        return;
      }
      if (match("playerSpeedUp")) {
        e.preventDefault();
        const r = stepPlaybackRate(snap.rate, speedUpStep);
        bridgeRef.current?.setRate(r);
        writePlayerPrefs(metaId, { rate: r });
        onSpeedFeedback?.(r);
        return;
      }
      if (match("playerHalfSpeed")) {
        e.preventDefault();
        if (e.repeat) return;
        const r = slowSpeedToggleRate(snap.rate, halfSpeedRate);
        bridgeRef.current?.setRate(r);
        writePlayerPrefs(metaId, { rate: r });
        onSpeedFeedback?.(r);
        return;
      }
      if (matchOrShifted("playerSubDelayDown")) {
        e.preventDefault();
        const step = e.shiftKey ? 0.05 : 0.1;
        const delay = round2(snap.subDelaySec - step);
        bridgeRef.current?.setSubDelay(delay);
        showSubtitleOffset(delay);
        writePlayerPrefs(metaId, { subDelaySec: delay });
        return;
      }
      if (matchOrShifted("playerSubDelayUp")) {
        e.preventDefault();
        const step = e.shiftKey ? 0.05 : 0.1;
        const delay = round2(snap.subDelaySec + step);
        bridgeRef.current?.setSubDelay(delay);
        showSubtitleOffset(delay);
        writePlayerPrefs(metaId, { subDelaySec: delay });
        return;
      }
      if (match("playerStreamSwitcher") && toggleSwitcher) {
        e.preventDefault();
        toggleSwitcher();
        return;
      }
      if (match("playerEpisodePanel") && toggleEpisodePanel) {
        e.preventDefault();
        toggleEpisodePanel();
        return;
      }
      if (match("playerTvGuide") && toggleGuide) {
        e.preventDefault();
        toggleGuide();
        return;
      }
      if (match("playerDvr") && toggleDvr) {
        e.preventDefault();
        toggleDvr();
        return;
      }
      if (match("playerSleep") && toggleSleep) {
        e.preventDefault();
        toggleSleep();
        return;
      }
      if (match("playerScreenshot") && onScreenshot) {
        e.preventDefault();
        if (e.repeat) return;
        onScreenshot();
        return;
      }
      if (match("playerGifRecord") && onGifRecord) {
        e.preventDefault();
        if (e.repeat) return;
        onGifRecord();
        return;
      }
      if (match("playerClipRecord") && onClipRecord) {
        e.preventDefault();
        if (e.repeat) return;
        onClipRecord();
        return;
      }
      if (match("playerReloadSource") && onReloadSource) {
        e.preventDefault();
        if (e.repeat) return;
        onReloadSource();
        return;
      }
      if (match("playerRestartServer") && onRestartServer) {
        e.preventDefault();
        if (e.repeat) return;
        onRestartServer();
        return;
      }
      const digit = digitFromEvent(e, effectiveBinding("playerJumpDigits", overrides));
      if (digit != null) {
        e.preventDefault();
        flashJumpMarks();
        if (snap.durationSec > 0) jumpTo(jumpTargets(snap.durationSec)[digit] ?? 0, "jump");
        else if (digit === 0) jumpTo(0, "start");
        return;
      }
    };
    const releaseHold = () => {
      const h = holdRef.current;
      h.key = null;
      if (h.timer != null) {
        window.clearTimeout(h.timer);
        h.timer = null;
        return "tap" as const;
      }
      if (h.engaged) {
        h.engaged = false;
        setHoldSpeedActive(false);
        bridgeRef.current?.setRate(h.baseRate);
      }
      return "held" as const;
    };
    const onKeyUp = (e: KeyboardEvent) => {
      const h = holdRef.current;
      if (sourceError) return;
      if (isPlayerInteractionLocked()) {
        if (e.cancelable) e.preventDefault();
        if (h.key != null && e.key === h.key) releaseHold();
        return;
      }
      if (h.key == null || e.key !== h.key) return;
      if (releaseHold() === "tap") togglePlayRef.current();
    };
    const onBlur = () => {
      if (holdRef.current.key != null) releaseHold();
    };
    const onToggleStatsPage = (e: Event) => {
      if (!mpvDetailedStatsRef.current || bridgeRef.current?.capabilities().engine !== "mpv")
        return;
      const ce = e as CustomEvent<{ page?: number; toggle?: boolean }>;
      const targetPage = ce.detail?.page ?? 1;
      const isToggle = Boolean(ce.detail?.toggle);
      setShowStats((prev) => {
        if (isToggle && prev) {
          return false;
        }
        if (targetPage >= 0 && targetPage <= 5) {
          setStatsPage(targetPage as 0 | 1 | 2 | 3 | 4 | 5);
        }
        return true;
      });
    };
    if (sourceError) onBlur();
    window.addEventListener("keydown", onKey);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onBlur);
    window.addEventListener("harbor:toggle-stats-page", onToggleStatsPage);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", onBlur);
      window.removeEventListener("harbor:toggle-stats-page", onToggleStatsPage);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    closePlayer,
    returnToPreview,
    togglePip,
    drawMode,
    showShortcuts,
    setShowShortcuts,
    canShowShortcuts,
    cycleAudio,
    onSubSize,
    onDownload,
    onCast,
    onEditLayout,
    snap.muted,
    snap.volume,
    snap.rate,
    snap.durationSec,
    snap.subDelaySec,
    overrides,
    seekBackStepSec,
    seekForwardStepSec,
    seekBackStepShortSec,
    seekForwardStepShortSec,
    seekBackStepLongSec,
    seekForwardStepLongSec,
    speedDownStep,
    speedUpStep,
    halfSpeedRate,
    seekTo,
    toggleSwitcher,
    toggleEpisodePanel,
    toggleGuide,
    toggleDvr,
    toggleSleep,
    onScreenshot,
    onGifRecord,
    onClipRecord,
    onToggleCrop,
    onPanscanUp,
    onPanscanDown,
    onPrevChannel,
    onToggleAnime4k,
    onAnime4kOn,
    onAnime4kOff,
    onReloadSource,
    onRestartServer,
    onFrameStep,
    onVolumeFeedback,
    onOsd,
    t,
    onSpeedFeedback,
    onLoopStart,
    onLoopEnd,
    onLoopClear,
    settings.playerEscExitsFullscreen,
    settings.playerConfirmLeave,
    sourceError,
    settings.playerVolumeSfx,
    settings.playerHdrToSdr,
    settings.playerRtxHdr,
    settings.playerRtxVsr,
    svpActive,
    update,
  ]);

  useEffect(() => {
    if (typeof window === "undefined" || !("__TAURI_INTERNALS__" in window)) return;
    setVideoOwnsMediaKeys(true);
    let dead = false;
    let cleanup: (() => void) | undefined;
    void import("@tauri-apps/api/event").then(async ({ listen }) => {
      const u1 = await listen<string>("harbor://media-key", (e) => {
        const m = mediaRef.current;
        const playing = m.status === "playing";
        tracePlayback(`media-key ${e.payload} status=${m.status}`);
        switch (e.payload) {
          case "playpause":
            if (mediaKeyGate()) togglePlayRef.current();
            break;
          case "play":
            if (!playing && mediaKeyGate()) togglePlayRef.current();
            break;
          case "pause":
          case "stop":
            if (playing && mediaKeyGate()) togglePlayRef.current();
            break;
          case "next":
            if (m.hasNextEp && m.onNextEp && mediaKeyGate()) m.onNextEp();
            break;
          case "previous":
            if (m.hasPrevEp && m.onPrevEp && mediaKeyGate()) m.onPrevEp();
            break;
        }
      });
      const u2 = await listen<number>("harbor://media-seek-relative", (e) => {
        if (typeof e.payload === "number" && Number.isFinite(e.payload)) {
          mediaRef.current.seekStep(e.payload);
        }
      });
      const u3 = await listen<number>("harbor://media-seek-absolute", (e) => {
        if (typeof e.payload === "number" && Number.isFinite(e.payload)) {
          mediaRef.current.seekTo(e.payload);
        }
      });
      const u4 = await listen<number>("harbor://media-set-volume", (e) => {
        if (typeof e.payload === "number" && Number.isFinite(e.payload)) {
          const vol = Math.max(0, Math.min(1, e.payload));
          bridgeRef.current?.setVolume(vol);
          bridgeRef.current?.setMuted(false);
          writePlayerVolume({ volume: vol, muted: false });
          onVolumeFeedback?.(vol, false);
        }
      });
      if (dead) {
        u1();
        u2();
        u3();
        u4();
      } else {
        cleanup = () => {
          u1();
          u2();
          u3();
          u4();
        };
      }
    });
    return () => {
      dead = true;
      setVideoOwnsMediaKeys(false);
      cleanup?.();
    };
  }, []);

  return { holdSpeedActive, subtitleOffsetSec };
}
