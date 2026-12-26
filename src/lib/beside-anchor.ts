const EDGE = 8;

export type BesidePlace = { top?: number; bottom?: number; maxHeight: number };

/**
 * Where a card goes that shows something about `anchor`: above or below it, and never outside the
 * window. The side in `first` is taken when it has `enough` room, else the one with more. The card
 * hangs from the edge next to its anchor, so its real height does not have to be known.
 */
export function besideAnchor(
  anchor: Pick<DOMRect, "top" | "bottom">,
  { first, enough, gap = 10 }: { first: "above" | "below"; enough: number; gap?: number },
): BesidePlace {
  const above = anchor.top - gap - EDGE;
  const below = window.innerHeight - anchor.bottom - gap - EDGE;
  const up =
    first === "above" ? above >= enough || above >= below : below < enough && above > below;
  return up
    ? { bottom: window.innerHeight - anchor.top + gap, maxHeight: above }
    : { top: anchor.bottom + gap, maxHeight: below };
}
