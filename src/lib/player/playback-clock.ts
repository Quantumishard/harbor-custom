import { useSyncExternalStore } from "react";
import type { PlayerStatus } from "./bridge";

let positionSec = 0;
let bufferedSec = 0;
let downloadedFraction = 0;
// Whether the cached fraction above describes a local P2P transfer. The player's
// cache dot only exposes the P2P cache state, never the plain HTTP buffer.
let downloadedFromP2p = false;
const listeners = new Set<() => void>();
// Persistence captures the actual outgoing position before a load/teardown
// resets the clock. UI subscribers still receive coalesced notifications.
const positionListeners = new Set<() => void>();
type EndPromptCompletion = { positionSec: number; durationSec: number };
const completionListeners = new Set<(completion: EndPromptCompletion) => void>();

/** A user explicitly accepts the final credits/up-next prompt, not a generic skip. */
export function requestPlaybackCompletion(durationSec: number): void {
  if (!Number.isFinite(durationSec) || durationSec <= 0) return;
  const completion = { positionSec, durationSec };
  for (const listener of completionListeners) listener(completion);
}

export function subscribePlaybackCompletion(
  cb: (completion: EndPromptCompletion) => void,
): () => void {
  completionListeners.add(cb);
  return () => completionListeners.delete(cb);
}
let clockNotification: ReturnType<typeof setTimeout> | null = null;
const CLOCK_NOTIFY_MS = 100;
function notifyClock(): void {
  if (clockNotification !== null || listeners.size === 0) return;
  // Buffer telemetry can arrive much faster than the controls need to redraw.
  // Values stay current for seeks and persistence; React sees one latest update.
  clockNotification = setTimeout(() => {
    clockNotification = null;
    for (const listener of listeners) listener();
  }, CLOCK_NOTIFY_MS);
}

export function resolvePlaybackDownloadedFraction(input: {
  isP2pEngine: boolean;
  streamProgress: number;
  streamLen: number;
}): number {
  if (!input.isP2pEngine || input.streamLen <= 0) return 0;
  return Math.max(0, Math.min(1, input.streamProgress / input.streamLen));
}

export function setPlaybackClock(pos: number, buf: number) {
  if (pos === positionSec && buf === bufferedSec) return;
  const changedPosition = positionSec !== pos;
  positionSec = pos;
  bufferedSec = buf;
  if (changedPosition) for (const listener of positionListeners) listener();
  notifyClock();
}

export function setPlaybackDownloaded(fraction: number) {
  const clamped = fraction > 1 ? 1 : fraction < 0 ? 0 : fraction;
  if (clamped === downloadedFraction) return;
  downloadedFraction = clamped;
  notifyClock();
}

export function setPlaybackDownloadedFromP2p(fromP2p: boolean) {
  if (fromP2p === downloadedFromP2p) return;
  downloadedFromP2p = fromP2p;
  notifyClock();
}

export function getPlaybackPosition(): number {
  return positionSec;
}

export function getPlaybackBuffered(): number {
  return bufferedSec;
}

export function getPlaybackDownloaded(): number {
  return downloadedFraction;
}

export function subscribePlaybackClock(cb: () => void, immediate = false): () => void {
  if (immediate) {
    positionListeners.add(cb);
    return () => positionListeners.delete(cb);
  }
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
    if (listeners.size === 0 && clockNotification !== null) {
      clearTimeout(clockNotification);
      clockNotification = null;
    }
  };
}

let seekHovering = false;
const seekListeners = new Set<() => void>();

export function setSeekHovering(v: boolean): void {
  if (seekHovering === v) return;
  seekHovering = v;
  for (const l of seekListeners) l();
}

export function getSeekHovering(): boolean {
  return seekHovering;
}

export function subscribeSeekHovering(cb: () => void): () => void {
  seekListeners.add(cb);
  return () => {
    seekListeners.delete(cb);
  };
}

export function usePlaybackPosition(): number {
  return useSyncExternalStore(
    subscribePlaybackClock,
    () => positionSec,
    () => positionSec,
  );
}

export function usePlaybackBuffered(): number {
  return useSyncExternalStore(
    subscribePlaybackClock,
    () => bufferedSec,
    () => bufferedSec,
  );
}

const NEVER = () => () => {};

export function usePlaybackFlag(predicate: () => boolean): boolean {
  return useSyncExternalStore(subscribePlaybackClock, predicate, predicate);
}

// Select the value the control displays. Unchanged primitive snapshots
// let React skip a render without reducing the precision of the clock.
export function usePlaybackSample<T extends number | boolean | null>(
  active: boolean,
  select: (position: number) => T,
): T {
  const read = () => select(positionSec);
  return useSyncExternalStore(active ? subscribePlaybackClock : NEVER, read, read);
}

export function usePlaybackPositionGated(active: boolean): number {
  return useSyncExternalStore(
    active ? subscribePlaybackClock : NEVER,
    () => positionSec,
    () => positionSec,
  );
}

export function usePlaybackBufferedGated(active: boolean): number {
  return useSyncExternalStore(
    active ? subscribePlaybackClock : NEVER,
    () => bufferedSec,
    () => bufferedSec,
  );
}

export function usePlaybackDownloadedGated(active: boolean): number {
  return useSyncExternalStore(
    active ? subscribePlaybackClock : NEVER,
    () => downloadedFraction,
    () => downloadedFraction,
  );
}

export function getPlaybackDownloadedFromP2p(): boolean {
  return downloadedFromP2p;
}

export function usePlaybackDownloadedFromP2pGated(active: boolean): boolean {
  return useSyncExternalStore(
    active ? subscribePlaybackClock : NEVER,
    () => downloadedFromP2p,
    () => downloadedFromP2p,
  );
}

let status: PlayerStatus = "idle";
const statusListeners = new Set<() => void>();

export function setPlaybackStatus(next: PlayerStatus): void {
  if (status === next) return;
  status = next;
  for (const l of statusListeners) l();
}

export function getPlaybackStatus(): PlayerStatus {
  return status;
}

export function subscribePlaybackStatus(cb: () => void): () => void {
  statusListeners.add(cb);
  return () => {
    statusListeners.delete(cb);
  };
}

export function usePlaybackStatus(): PlayerStatus {
  return useSyncExternalStore(
    subscribePlaybackStatus,
    () => status,
    () => status,
  );
}
