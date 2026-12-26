import { dispatchTvNav } from "@/lib/keyboard-navigation";
import type { RemoteNavKey } from "./protocol";

export function pressBigPictureKey(code: string): void {
  const target = document.activeElement ?? window;
  for (const type of ["keydown", "keyup"]) {
    target.dispatchEvent(
      new KeyboardEvent(type, { key: code, code, bubbles: true, cancelable: true }),
    );
  }
}

/** Phone touchpad → host library focus (select/back are imperative; arrows reuse key nav). */
export function injectHostNav(key: RemoteNavKey): void {
  if (typeof window === "undefined") return;
  // Big Picture owns its own focus stack, including modal dismissal.
  if (document.querySelector('[data-bp-root]:not([aria-hidden="true"])')) {
    const code = {
      up: "ArrowUp",
      down: "ArrowDown",
      left: "ArrowLeft",
      right: "ArrowRight",
      select: "Enter",
      back: "Escape",
    }[key];
    pressBigPictureKey(code);
    return;
  }
  dispatchTvNav(key);
}
