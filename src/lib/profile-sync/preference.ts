import { useSyncExternalStore } from "react";
import { SYNC_OFF_KEY, removeKey } from "./keys";

const listeners = new Set<() => void>();

/** Whether this device syncs with the Harbor account. On unless it was switched off here. */
export function syncEnabled(): boolean {
  try {
    return localStorage.getItem(SYNC_OFF_KEY) !== "1";
  } catch {
    return true;
  }
}

export function setSyncEnabled(enabled: boolean): void {
  try {
    if (enabled) removeKey(SYNC_OFF_KEY);
    else localStorage.setItem(SYNC_OFF_KEY, "1");
  } catch {
    return;
  }
  for (const fn of listeners) fn();
}

export function subscribeSyncEnabled(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

export function useSyncEnabled(): boolean {
  return useSyncExternalStore(subscribeSyncEnabled, syncEnabled, () => true);
}
