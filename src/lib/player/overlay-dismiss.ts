let lastDismiss = 0;
// Drawn on the page itself rather than inside the menu they belong to.
const POPUPS = "[data-dropdown-menu], [data-title-suggest-dropdown]";

export function noteOverlayDismiss(): void {
  lastDismiss = typeof performance !== "undefined" ? performance.now() : Date.now();
}

export function dismissedJustNow(withinMs = 400): boolean {
  const now = typeof performance !== "undefined" ? performance.now() : Date.now();
  return now - lastDismiss < withinMs;
}

export function clearOverlayDismiss(): void {
  lastDismiss = 0;
}

export function watchOutsideMouseDown(handler: (e: MouseEvent) => void): () => void {
  const wrapped = (e: MouseEvent) => {
    if ((e.target as Element | null)?.closest?.(POPUPS)) return;
    noteOverlayDismiss();
    handler(e);
  };
  window.addEventListener("mousedown", wrapped);
  return () => window.removeEventListener("mousedown", wrapped);
}

const escapeStack: Array<{ close: () => void }> = [];

function onEscape(e: KeyboardEvent): void {
  const top = escapeStack.at(-1);
  if (e.key !== "Escape" || e.defaultPrevented || !top) return;
  e.preventDefault();
  e.stopPropagation();
  noteOverlayDismiss();
  top.close();
}

/**
 * Closes the newest open player panel on Escape, which Back stands in for. On the document, the
 * key reaches popups inside the panel first and never the player's own close key. Mark the panel
 * data-back-layer (or give it a dialog or menu role) so Back finds it.
 */
export function watchEscape(close: () => void): () => void {
  const entry = { close };
  if (!escapeStack.length) document.addEventListener("keydown", onEscape);
  escapeStack.push(entry);
  return () => {
    escapeStack.splice(escapeStack.indexOf(entry), 1);
    if (!escapeStack.length) document.removeEventListener("keydown", onEscape);
  };
}

/** Closes a player menu on a press outside it. Escape and Back are the part of `PlayerMenuKeys`. */
export function watchMenuDismiss(
  wrap: { current: HTMLElement | null },
  close: () => void,
): () => void {
  return watchOutsideMouseDown((e) => {
    if (!wrap.current?.contains(e.target as Node)) close();
  });
}
