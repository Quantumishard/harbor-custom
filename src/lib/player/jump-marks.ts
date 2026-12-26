import { useSyncExternalStore } from "react";

// The seek bar's ten 0-9 jump marks: pinned while the 0-9 button is hovered, or flashed briefly by a jump key.
type State = { pinned: boolean; flashing: boolean };
let state: State = { pinned: false, flashing: false };
let timer: ReturnType<typeof setTimeout> | null = null;
const listeners = new Set<() => void>();

function emit(next: State) {
  if (next.pinned === state.pinned && next.flashing === state.flashing) return;
  state = next;
  for (const l of listeners) l();
}

/** The ten 0-9 jump times for a duration, in seconds. */
export function jumpTargets(durationSec: number): number[] {
  return Array.from({ length: 10 }, (_, d) => (durationSec * d) / 10);
}

/** Preview times only. Skip the often-black first frame without moving the jump target. */
export function jumpPreviewTimes(durationSec: number): number[] {
  return jumpTargets(durationSec).map((at) => (at === 0 ? Math.min(10, durationSec / 20) : at));
}

export function setJumpMarksPinned(pinned: boolean): void {
  emit({ ...state, pinned });
}

export function flashJumpMarks(ms = 1600): void {
  if (timer != null) clearTimeout(timer);
  emit({ ...state, flashing: true });
  timer = setTimeout(() => {
    timer = null;
    emit({ ...state, flashing: false });
  }, ms);
}

export function jumpMarksVisible(): boolean {
  return state.pinned || state.flashing;
}

export function subscribeJumpMarks(cb: () => void): () => void {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}

export function useJumpMarksVisible(): boolean {
  return useSyncExternalStore(subscribeJumpMarks, jumpMarksVisible, () => false);
}
