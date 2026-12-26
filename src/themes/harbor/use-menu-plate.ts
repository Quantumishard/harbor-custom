import { useEffect, useLayoutEffect, type RefObject } from "react";

/** The fades with the arrows over both ends of a list that scrolls. */
const FADE = 48;

/** How far the active place is below the scroller's top; null while it is not in the list. */
function activePlaceTop(scroller: HTMLElement): number | null {
  let node = scroller.querySelector<HTMLElement>("[data-active]");
  if (!node) return null;
  let top = 0;
  // While the menu is edited a place sits in a wrapper of its own.
  while (node && node !== scroller) {
    top += node.offsetTop;
    node = node.offsetParent as HTMLElement | null;
  }
  return top;
}

function placePlate(scroller: HTMLElement, moved: "glide" | "still") {
  const top = activePlaceTop(scroller);
  if (top === null) {
    delete scroller.dataset.plate;
    return;
  }
  const y = `${top}px`;
  if (scroller.dataset.plate && scroller.style.getPropertyValue("--harbor-menu-y") === y) return;
  // Only from one place to another: a plate that appears, or whose list changed size, just stands.
  scroller.dataset.plate = scroller.dataset.plate ? moved : "still";
  scroller.style.setProperty("--harbor-menu-y", y);
}

/** Scrolls the list by as little as brings the active place out from under the fades. */
function showActivePlace(scroller: HTMLElement) {
  const top = activePlaceTop(scroller);
  if (top === null) return;
  const height = scroller.querySelector<HTMLElement>("[data-active]")?.offsetHeight ?? 0;
  const highest = top + height + FADE - scroller.clientHeight;
  const lowest = Math.max(0, top - FADE);
  if (scroller.scrollTop < highest) scroller.scrollTop = highest;
  if (scroller.scrollTop > lowest) scroller.scrollTop = lowest;
}

/**
 * Puts the plate behind the active place: `--harbor-menu-y` and `data-plate` ("glide" or "still")
 * on the scroller. It writes style and sets no state, so the menu does not render for it.
 * After a change of page the active place is also brought into view.
 */
export function useMenuPlate(
  scroller: RefObject<HTMLElement | null>,
  on: boolean,
  view: string,
  places: string,
): void {
  useLayoutEffect(() => {
    if (on && scroller.current) placePlate(scroller.current, "glide");
  }, [scroller, on, view, places]);

  // Not when the places change: in the edit mode the list would move away under the mouse.
  useLayoutEffect(() => {
    if (on && scroller.current) showActivePlace(scroller.current);
  }, [scroller, on, view]);

  useEffect(() => {
    const el = scroller.current;
    if (!on || !el) return;
    const observer = new ResizeObserver(() => placePlate(el, "still"));
    observer.observe(el);
    return () => {
      observer.disconnect();
      delete el.dataset.plate;
    };
  }, [scroller, on]);
}
