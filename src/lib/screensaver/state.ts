import { useSyncExternalStore } from "react";
let active = false;
const listeners = new Set<() => void>();
export function setScreensaverActive(next: boolean): void {
  if (active === next) return;
  active = next;
  for (const listener of listeners) listener();
}
export function screensaverActive(): boolean {
  return active;
}
export function useScreensaverActive(): boolean {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    screensaverActive,
    () => false,
  );
}
