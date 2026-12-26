import type { Dir } from "../keyboard-navigation";

// Uniform poster grids put the buttons directly in CSS grid cells. Walk
// at most one row, using layout positions unaffected by animated zoom.
// Leave uneven grids, partial rows and navigation out of the grid to
// the existing geometric search.
export function adjacentPoster(active: HTMLElement, dir: Dir, wrap: boolean): HTMLElement | null {
  const grid = active.parentElement;
  if (!grid || !active.matches("button") || !active.offsetWidth) return null;
  const across = dir === "left" || dir === "right";
  const forward = across
    ? (dir === "right") !== (window.getComputedStyle(grid).direction === "rtl")
    : dir === "down";
  const rowBox = grid.parentElement;
  if (rowBox?.hasAttribute("data-virtual-grid-row")) {
    // A virtual row has a wrapper per cell and offsets relative to itself.
    // Only use this shortcut for single-button cards in consecutive rows.
    if (grid.childElementCount !== 1 || wrap) return null;
    const origin = across ? grid : rowBox;
    let sibling = forward ? origin.nextElementSibling : origin.previousElementSibling;
    // Recycled rows stay in fixed DOM slots. The next logical row can
    // be at the opposite end of the pool. Still check adjacency below.
    if (!across && !sibling) {
      sibling =
        (forward
          ? origin.parentElement?.firstElementChild
          : origin.parentElement?.lastElementChild) ?? null;
    }
    if (!sibling) return null;
    let destination = sibling;
    if (!across) {
      const step = forward ? 1 : -1;
      if (
        !sibling.hasAttribute("data-virtual-grid-row") ||
        Number(sibling.getAttribute("data-index")) !== Number(rowBox.dataset.index) + step
      )
        return null;
      const index = Array.prototype.indexOf.call(rowBox.children, grid);
      destination = sibling.children[index];
    }
    const button = destination?.firstElementChild;
    return destination?.childElementCount === 1 &&
      button instanceof HTMLElement &&
      button.matches("button:enabled") &&
      button.offsetWidth
      ? button
      : null;
  }
  const x = active.offsetLeft,
    y = active.offsetTop;
  let row: number | undefined;
  let cell: Element | null = active;
  for (let step = 0; step < 32; step++) {
    cell = forward ? cell.nextElementSibling : cell.previousElementSibling;
    if (!(cell instanceof HTMLElement) || !cell.matches("button:enabled") || !cell.offsetWidth)
      return null;
    if (across) return wrap || cell.offsetTop === y ? cell : null;
    if (cell.offsetTop === y) continue;
    if (cell.offsetTop > y !== forward) return null;
    row ??= cell.offsetTop;
    if (cell.offsetTop !== row) return null;
    if (cell.offsetLeft === x) return cell;
  }
  return null;
}
