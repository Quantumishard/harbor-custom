import { invoke } from "@tauri-apps/api/core";
import { isPlayerInteractionLocked } from "@/lib/player/interaction-lock";
import { isWindowsDesktop } from "@/lib/platform";

const isTauri = () => typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

let lastState = "";
let lastActionAt = 0;
let lastPositionSec: number | null = null;
let lastPositionAt = 0;
let lastPlaying = false;
let requestedSession: Parameters<typeof updateMediaControls> | null = null;
let pendingCommand: Promise<unknown> = Promise.resolve();
type MediaCommand = { command: string; args?: Record<string, unknown> };
const pendingWindows: MediaCommand[] = [];
let sendingWindows = false;

async function drainWindows(): Promise<void> {
  if (sendingWindows) return;
  sendingWindows = true;
  try {
    while (pendingWindows.length) {
      const next = pendingWindows.shift()!;
      try {
        await invoke(next.command, next.args);
      } catch {
        // A failed native update must not block a later clear or new session.
      }
    }
  } finally {
    sendingWindows = false;
  }
}

// Serialize native updates so a late update cannot re-enable an explicitly cleared session.
function send(command: string, args?: Record<string, unknown>): void {
  if (isWindowsDesktop()) {
    // A stalled shell must not retain an entire playback history. Keep one
    // clear barrier, the newest full snapshot and its most recent seek.
    if (command === "media_controls_clear") pendingWindows.length = 0;
    else if (command === "media_controls_update") {
      pendingWindows.length = pendingWindows[0]?.command === "media_controls_clear" ? 1 : 0;
    } else if (pendingWindows.at(-1)?.command === "media_controls_seeked") {
      pendingWindows.pop();
    }
    pendingWindows.push({ command, args });
    void drainWindows();
    return;
  }
  pendingCommand = pendingCommand.then(() => invoke(command, args)).catch(() => {});
}

function withdrawSession(): void {
  const wasPublished = lastState !== "";
  lastState = "";
  lastPositionSec = null;
  lastPositionAt = 0;
  lastPlaying = false;
  if (wasPublished) send("media_controls_clear");
}

export function mediaKeyGate(source: "video" | "music" = "video"): boolean {
  if (isPlayerInteractionLocked()) return false;
  // Windows chooses the current SMTC session, regardless of window focus.
  // Only Harbor's published music/video owner should handle the command.
  if (isTauri() && isWindowsDesktop()) {
    if (!requestedSession || requestedSession[7] !== source) return false;
  }
  const now = Date.now();
  if (now - lastActionAt < 350) return false;
  lastActionAt = now;
  return true;
}

export function updateMediaControls(
  playing: boolean,
  title: string,
  subtitle: string,
  artUrl?: string | null,
  durationSec?: number | null,
  positionSec?: number | null,
  volume?: number | null,
  mediaType: "music" | "video" = "video",
  album?: string | null,
): void {
  if (!isTauri()) return;
  requestedSession = [
    playing,
    title,
    subtitle,
    artUrl,
    durationSec,
    positionSec,
    volume,
    mediaType,
    album,
  ];
  // A paused session must remain published when the window loses focus.
  const art = artUrl ?? null;
  const dur =
    typeof durationSec === "number" && Number.isFinite(durationSec) && durationSec > 0
      ? Math.round(durationSec)
      : null;
  const vol =
    typeof volume === "number" && Number.isFinite(volume) ? Math.max(0, Math.min(1, volume)) : null;
  const volKey = vol != null ? Math.round(vol * 100) : "";
  const pos =
    typeof positionSec === "number" && Number.isFinite(positionSec) && positionSec >= 0
      ? positionSec
      : null;

  const now = Date.now();
  const state = `${playing ? 1 : 0}|${mediaType}|${title}|${subtitle}|${album ?? ""}|${art ?? ""}|${dur ?? 0}|${volKey}`;
  const metadataChanged = state !== lastState;

  let positionDrift = false;
  if (pos != null) {
    if (lastPositionSec == null || playing !== lastPlaying) {
      positionDrift = true;
    } else if (playing) {
      const elapsed = (now - lastPositionAt) / 1000;
      const expected = lastPositionSec + elapsed;
      if (Math.abs(pos - expected) > 1.2 || (isWindowsDesktop() && now - lastPositionAt >= 5_000)) {
        positionDrift = true;
      }
    } else {
      if (Math.abs(pos - lastPositionSec) > 0.5) {
        positionDrift = true;
      }
    }
  }

  if (!metadataChanged && !positionDrift) return;

  lastState = state;
  lastPlaying = playing;
  if (pos != null) {
    lastPositionSec = pos;
    lastPositionAt = now;
  }

  send("media_controls_update", {
    playing,
    title,
    subtitle,
    artUrl: art,
    durationSec: dur,
    positionSec: pos,
    volume: vol,
    mediaType,
    album: album ?? null,
  });
}

export function notifyMediaSeeked(positionSec: number): void {
  if (!isTauri() || !Number.isFinite(positionSec)) return;
  lastPositionSec = Math.max(0, positionSec);
  lastPositionAt = Date.now();
  if (requestedSession) requestedSession[5] = lastPositionSec;
  if (lastState) send("media_controls_seeked", { positionSec });
}

export function clearMediaControls(): void {
  if (!isTauri()) return;
  requestedSession = null;
  withdrawSession();
}
