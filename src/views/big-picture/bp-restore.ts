export type BpPosition = { key: string; rowKey?: string; scrollTop: number };

const positions = new Map<string, BpPosition>();

// Route entry restores one cell for the whole page; entering a row from above
// restores that row's own cell. Two memories, deliberately separate.
const rowPositions = new Map<string, string>();

// data-bp-rail-row is a positional index that renumbers the moment the live row
// appears or CW empties, so it can never key a memory. The row's own rowKey can.
const rowSlot = (routeKey: string, rowKey: string): string => `${routeKey}\u0000${rowKey}`;

export function rememberBpPosition(routeKey: string, position: BpPosition): void {
  if (!routeKey || !position.key) return;
  positions.set(routeKey, position);
}

export function readBpPosition(routeKey: string): BpPosition | null {
  return positions.get(routeKey) ?? null;
}

// Mount the saved tile before the focus engine looks for it. Other rows
// keep the small initial slice, even if they contain the same title.
export function bpRowRestoreCount(
  saved: BpPosition | null,
  rowKey: string,
  items: readonly { id: string }[],
  chunk: number,
): number {
  if (saved?.rowKey !== rowKey) return chunk;
  const index = items.findIndex((item) => item.id === saved.key);
  return index < chunk ? chunk : (Math.floor(index / chunk) + 1) * chunk;
}

export function forgetBpPosition(routeKey: string): void {
  positions.delete(routeKey);
}

export function rememberBpRowPosition(routeKey: string, rowKey: string, cellKey: string): void {
  if (!routeKey || !rowKey || !cellKey) return;
  rowPositions.set(rowSlot(routeKey, rowKey), cellKey);
}

export function readBpRowPosition(routeKey: string, rowKey: string): string | null {
  if (!routeKey || !rowKey) return null;
  return rowPositions.get(rowSlot(routeKey, rowKey)) ?? null;
}

export function forgetBpRowPosition(routeKey: string, rowKey: string): void {
  rowPositions.delete(rowSlot(routeKey, rowKey));
}

export function clearBpPositions(): void {
  positions.clear();
  rowPositions.clear();
}

const LABEL = "label:";
const labelOf = (el: HTMLElement) =>
  (el.getAttribute("aria-label") || el.textContent || "").trim().slice(0, 80);

/** A control without a key of its own is remembered by its label. */
export function restoreKeyOf(el: Element | null): string {
  if (!(el instanceof HTMLElement)) return "";
  if (el.dataset.bpRestoreKey) return el.dataset.bpRestoreKey;
  const label = labelOf(el);
  return label && LABEL + label;
}

export function findByRestoreKey(
  root: ParentNode,
  key: string,
  rowKey?: string,
): HTMLElement | null {
  const row = rowKey ? `[data-bp-row-key="${CSS.escape(rowKey)}"]` : "";
  if (key.startsWith(LABEL)) {
    const wanted = key.slice(LABEL.length);
    for (const el of root.querySelectorAll<HTMLElement>(`${row} [data-bp-focusable]`))
      if (labelOf(el) === wanted) return el;
    return null;
  }
  const cell = `[data-bp-restore-key="${CSS.escape(key)}"]`;
  // A one-control row carries both keys on the same element.
  return root.querySelector<HTMLElement>(row ? `${row} ${cell}, ${row}${cell}` : cell);
}

export function rowKeyOf(el: Element | null): string {
  if (!(el instanceof HTMLElement)) return "";
  return el.closest<HTMLElement>("[data-bp-row]")?.dataset.bpRowKey ?? "";
}

export function scrollerOf(el: Element | null): HTMLElement | null {
  return el instanceof HTMLElement ? el.closest<HTMLElement>("[data-bp-scroll-y]") : null;
}
