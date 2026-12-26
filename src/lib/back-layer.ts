import { hasBackHandlers } from "./back-intercept";
import { isVisible } from "./keyboard-navigation/geometry";

/**
 * Back closes what is on top before it leaves the page.
 *
 * Dialogs and menus already close on Escape, but a phone's Back button and a
 * remote's Back key are not Escape, so without this they changed the page
 * underneath and left the dialog standing over a different one. A floating
 * panel without a dialog or menu role takes part through data-back-layer.
 */
const LAYERS =
  '[role="dialog"], [aria-modal="true"], dialog[open], [role="menu"], [data-harbor-context-layer], [data-back-layer]';
const CLOSER = "[data-tv-modal-close]";
// Longer than the closing animations, which keep the panel on screen.
const CLOSE_WAIT_MS = 400;

const relayed = new WeakSet<Event>();
const deaf = new WeakSet<Element>();
/** How often in a row a window over the page was asked to close and stayed as it is. */
const unanswered = new WeakMap<Element, number>();
/** A window that changes by itself may be answering, so it is asked more than once. */
const ASKED_ENOUGH = 5;

/** Whether this Escape stands in for Back, so the Back handling must let it through. */
export function isRelayedEscape(event: Event): boolean {
  return relayed.has(event);
}

function floats(el: HTMLElement): boolean {
  for (let node: HTMLElement | null = el, i = 0; node && i < 4; node = node.parentElement, i += 1) {
    const { position } = getComputedStyle(node);
    if (position === "fixed" || position === "absolute") return true;
  }
  return false;
}

export function topBackLayer(): HTMLElement | null {
  const layers = document.querySelectorAll<HTMLElement>(LAYERS);
  // Portals are appended in the order they open, so the last one is on top.
  for (let i = layers.length - 1; i >= 0; i -= 1) {
    const layer = layers[i]!;
    if (!deaf.has(layer) && isVisible(layer) && floats(layer)) return layer;
  }
  return null;
}

const blocks = (layer: HTMLElement) =>
  layer.matches('[aria-modal="true"]') || layer.querySelector('[aria-modal="true"]') !== null;

/**
 * Closes the top dialog or menu. False when there is none. `otherwise` runs
 * when the panel turns out not to close on Escape: it may have registered its
 * own Back handler, or not cover the page at all.
 *
 * It cannot ask for registered handlers first. Settings and the pages opened
 * from Big Picture keep one for the page itself, under any dialog they show.
 */
export function closeTopBackLayer(otherwise: () => void): boolean {
  const layer = topBackLayer();
  // App closes Search, which has to put back the page it was opened from.
  if (!layer || layer.matches("[data-search-overlay]")) return false;
  const closer = layer.querySelector<HTMLElement>(CLOSER);
  if (closer && isVisible(closer)) {
    closer.click();
    return true;
  }
  if (layer instanceof HTMLDialogElement) {
    // The browser's own Escape for these is a cancel event.
    if (layer.dispatchEvent(new Event("cancel", { cancelable: true }))) layer.close();
    return true;
  }
  const active = document.activeElement;
  const escape = new KeyboardEvent("keydown", {
    key: "Escape",
    code: "Escape",
    bubbles: true,
    cancelable: true,
  });
  relayed.add(escape);
  const look = layer.className;
  const before = layer.outerHTML;
  const parts = [...layer.querySelectorAll("*")];
  (active && layer.contains(active) ? active : layer).dispatchEvent(escape);
  if (escape.defaultPrevented) return true;
  const covers = blocks(layer) && !hasBackHandlers();
  window.setTimeout(() => {
    if (!layer.isConnected || layer.className !== look || !isVisible(layer)) return;
    if (covers) {
      const now = layer.querySelectorAll("*");
      // A clock changes what stands in the window, a step changes what it is made of.
      const same = now.length === parts.length && parts.every((el, i) => el === now[i]);
      const times = layer.outerHTML === before ? ASKED_ENOUGH : (unanswered.get(layer) ?? 0) + 1;
      unanswered.set(layer, same ? times : 0);
      // Nobody is locked in: the next press leaves the page under it.
      if (same && times >= ASKED_ENOUGH) deaf.add(layer);
      return;
    }
    deaf.add(layer);
    otherwise();
  }, CLOSE_WAIT_MS);
  return true;
}

/** Calls back when a layer may have opened or closed. Everything that opens one follows a tap. */
export function watchBackLayers(changed: () => void): () => void {
  let timer: number | undefined;
  const schedule = () => {
    window.clearTimeout(timer);
    timer = window.setTimeout(changed, 80);
  };
  const portals = new MutationObserver(schedule);
  portals.observe(document.body, { childList: true });
  window.addEventListener("click", schedule, true);
  return () => {
    window.clearTimeout(timer);
    portals.disconnect();
    window.removeEventListener("click", schedule, true);
  };
}
