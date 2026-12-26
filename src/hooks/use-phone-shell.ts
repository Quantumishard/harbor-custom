import { useSyncExternalStore } from "react";
import {
  drawsPhonePages,
  drawsPhoneShell,
  isMobilePhoneLayout,
  TABLET_SHELL_QUERY,
} from "@/lib/platform";

const nothing = () => {};

/** Only a touch build can change its shell, when it is turned. Every card asks, so nobody else listens. */
function subscribe(tell: () => void): () => void {
  if (!isMobilePhoneLayout()) return nothing;
  const tablet = window.matchMedia(TABLET_SHELL_QUERY);
  tablet.addEventListener("change", tell);
  return () => tablet.removeEventListener("change", tell);
}

/** True while a touch build shows the phone shell; a landscape tablet gets the desktop one. */
export function usePhoneShell(): boolean {
  return useSyncExternalStore(subscribe, drawsPhoneShell, drawsPhoneShell);
}

/** The same, and always true on the remote's pages: see `drawsPhonePages`. */
export function usePhonePages(): boolean {
  return useSyncExternalStore(subscribe, drawsPhonePages, drawsPhonePages);
}
