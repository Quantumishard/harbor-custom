import type { PlayerSnapshot } from "./bridge";

/** The completion ratio Harbor uses for watched state and resume ownership. */
export const PLAYBACK_FINISH_RATIO = 0.85;
const END_RATIO = PLAYBACK_FINISH_RATIO;
const UNKNOWN_LENGTH_MIN_SEC = 300;

/** Accepting the real end prompt uses Harbor's completion threshold by default.
 * An explicit per-media watched threshold still takes precedence. */
export function isEndPromptCompletion(
  positionSec: number,
  durationSec: number,
  configuredPct: number | null,
): boolean {
  return (
    Number.isFinite(positionSec) &&
    Number.isFinite(durationSec) &&
    durationSec >= 150 &&
    positionSec >= 0 &&
    positionSec / durationSec >=
      (configuredPct == null ? PLAYBACK_FINISH_RATIO : configuredPct / 100)
  );
}

export function isNaturalEnd(
  snap: PlayerSnapshot,
  positionSec: number,
  finishRatio = END_RATIO,
): boolean {
  if (snap.status !== "ended") return false;
  if (!Number.isFinite(snap.durationSec) || snap.durationSec <= 0) return true;
  return positionSec / snap.durationSec >= finishRatio;
}

export function isTruncatedEnd(
  snap: PlayerSnapshot,
  positionSec: number,
  finishRatio = END_RATIO,
): boolean {
  return snap.status === "ended" && !isNaturalEnd(snap, positionSec, finishRatio);
}

/**
 * Whether playback reached the point that counts as finished for this session.
 * The player-exit resume write and the resume autosave must share this rule, or
 * closing right after an episode ends resurrects a resume the autosave cleared.
 */
export function isPlaybackFinished(
  snap: PlayerSnapshot,
  positionSec: number,
  finishRatio = PLAYBACK_FINISH_RATIO,
): boolean {
  if (snap.durationSec > 0 && positionSec / snap.durationSec >= finishRatio) return true;
  // Without a length, a dropped connection a few minutes in also reports "ended".
  if (!(snap.durationSec > 0) && positionSec < UNKNOWN_LENGTH_MIN_SEC) return false;
  return isNaturalEnd(snap, positionSec, finishRatio);
}
