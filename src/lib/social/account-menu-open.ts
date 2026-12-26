import type { MenuAnchor } from "@/components/anchored-menu";

export type AccountMenuAnchor = MenuAnchor & { opener?: HTMLElement };

/** Where the menu opens without an element: under the upper corner at the end of the line. */
const UPPER_END: AccountMenuAnchor = {
  getBoundingClientRect: () => {
    const x = document.documentElement.dir === "rtl" ? 18 : window.innerWidth - 18;
    return { left: x, right: x, top: 0, bottom: 78, width: 0 };
  },
};

const listeners = new Set<(anchor: AccountMenuAnchor) => void>();

export function openAccountMenu(anchor: AccountMenuAnchor = UPPER_END): void {
  for (const l of listeners) l(anchor);
}

export function subscribeAccountMenuOpen(cb: (anchor: AccountMenuAnchor) => void): () => void {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}

/** Where the element is now: a theme may hide or move its button while the menu is open. */
export function anchorFromElement(el: unknown): AccountMenuAnchor {
  if (!el || typeof (el as Element).getBoundingClientRect !== "function") return UPPER_END;
  const rect = (el as Element).getBoundingClientRect();
  if (rect.width === 0 && rect.height === 0) return UPPER_END;
  return {
    getBoundingClientRect: () => rect,
    contains: (node) => (el as Element).contains(node),
    opener: el instanceof HTMLElement ? el : undefined,
  };
}
