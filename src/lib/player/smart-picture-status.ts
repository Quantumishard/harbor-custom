import { useSyncExternalStore } from "react";
import type { SmartPlan } from "./smart-picture";

/** What Smart picture picked for the video on screen; null while it is not in charge. */
let current: SmartPlan | null = null;
const listeners = new Set<() => void>();

export function setSmartPictureStatus(plan: SmartPlan | null) {
  if (JSON.stringify(current) === JSON.stringify(plan)) return;
  current = plan;
  for (const l of listeners) l();
}

function subscribe(l: () => void): () => void {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}

export function useSmartPictureStatus(): SmartPlan | null {
  return useSyncExternalStore(
    subscribe,
    () => current,
    () => current,
  );
}
