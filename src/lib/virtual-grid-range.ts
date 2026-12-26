import type { Range, observeElementOffset, observeElementRect } from "@tanstack/react-virtual";

// The virtualizer normally reads offsetWidth and writes its initial scroll
// position during attachment. A TV grid already starts at the page's own
// offset and waits for layout to select its columns.
export const observeGridRect: typeof observeElementRect = (instance, notify) => {
  const el = instance.scrollElement;
  const view = instance.targetWindow;
  if (!el || !view) return;
  const observer = new view.ResizeObserver(([entry]) => {
    if (!entry || instance.scrollElement !== el) return;
    const box = entry.borderBoxSize?.[0];
    if (box) {
      notify({ width: Math.round(box.inlineSize), height: Math.round(box.blockSize) });
    } else {
      const { width, height } = el.getBoundingClientRect();
      notify({ width: Math.round(width), height: Math.round(height) });
    }
  });
  observer.observe(el, { box: "border-box" });
  return () => observer.disconnect();
};

// Even a ResizeObserver can force style resolution when another callback
// writes first. Use the scrollport and grid positions from one layout pass.
export function observeGridOffset(container: {
  current: Element | null;
}): typeof observeElementOffset {
  return (instance, notify) => {
    const el = instance.scrollElement;
    if (!el) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let pending: Element | undefined;
    const sample = new IntersectionObserver(
      ([entry]) => {
        if (!pending || entry.target !== pending) return;
        sample.unobserve(pending);
        pending = undefined;
        if (
          !entry.rootBounds ||
          !entry.boundingClientRect.width ||
          container.current !== entry.target
        )
          return;
        const top = Math.max(
          0,
          instance.options.scrollMargin + entry.rootBounds.top - entry.boundingClientRect.top,
        );
        clearTimeout(timer);
        timer = setTimeout(() => notify(top, false), instance.options.isScrollingResetDelay);
        notify(top, true);
      },
      { root: el },
    );
    const scroll = () => {
      if (pending || !container.current) return;
      pending = container.current;
      sample.observe(pending);
    };
    el.addEventListener("scroll", scroll, { passive: true });
    return () => {
      pending = undefined;
      clearTimeout(timer);
      sample.disconnect();
      el.removeEventListener("scroll", scroll);
    };
  };
}

// The number of intersecting rows fluctuates by one as the viewport moves.
// Keep a fixed number of slots so that crossing a boundary only updates the
// one row that went out of range. At either end shift the spare rows inward.
export function recycledRange(
  { startIndex, endIndex, overscan, count }: Range,
  capacity: number,
  ready = Infinity,
) {
  // Appending another page at the top can double the mounted DOM in a
  // single frame. Only stage spare slots there. A scroll or a restored
  // position needs the full ring so the slot-to-row mapping stays stable.
  const limit = startIndex === 0 ? Math.max(ready, endIndex + 1) : Infinity;
  const length = Math.min(
    count,
    limit,
    Math.max(capacity, endIndex - startIndex + 1 + 2 * overscan),
  );
  const first = Math.max(0, Math.min(startIndex - overscan, count - length));
  return Array.from({ length }, (_, index) => first + index);
}

// Keep the virtualizer's range in reading order, but render in slot order.
// Reordering a mounted row makes older Blink restyle its entire subtree.
export function stationaryRows<T extends { index: number }>(rows: T[]): T[] {
  if (!rows.length) return rows;
  const shift = rows[0].index % rows.length;
  return shift ? rows.slice(-shift).concat(rows.slice(0, -shift)) : rows;
}
