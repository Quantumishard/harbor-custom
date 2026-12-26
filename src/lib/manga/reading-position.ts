export type ReadingPosition = { page: number; fraction: number };

type ReaderResume = { page: number; fraction?: number; scroll?: number };

/** Explicit navigation (including page zero) wins over local history and server progress.
 * A later page number does not prove a more recent position. */
export function resolveReaderResume(
  total: number,
  explicit: ReaderResume | undefined,
  local: ReaderResume | undefined,
  serverPage: number | undefined,
): ReaderResume {
  const selected = explicit ?? local ?? { page: serverPage ?? 0 };
  const page = Number.isFinite(selected.page) ? Math.trunc(selected.page) : 0;
  const validFraction =
    selected.fraction !== undefined &&
    Number.isFinite(selected.fraction) &&
    selected.fraction >= 0 &&
    selected.fraction <= 1;
  return {
    page: Math.max(0, Math.min(Math.max(0, total - 1), page)),
    fraction: validFraction && page >= 0 && page < total ? selected.fraction : undefined,
    scroll:
      selected.scroll !== undefined &&
      Number.isFinite(selected.scroll) &&
      selected.scroll >= 0 &&
      selected.scroll <= 1
        ? selected.scroll
        : undefined,
  };
}

/** Portable reading anchor: the point at the center of the viewport, in
 * source-page coordinates, independent of display size and zoom. */
export function readingFraction(center: number, start: number, size: number): number {
  return size > 0 ? Math.max(0, Math.min(1, (center - start) / size)) : 0;
}

/** Locate the page nearest the viewport center, even when it is in a gap. */
export function viewportReadingPosition(
  root: HTMLElement,
  pages: readonly (HTMLElement | null)[],
  horizontal: boolean,
  rtl = false,
): ReadingPosition | undefined {
  if (!pages.length) return undefined;
  const offset = Math.abs(horizontal ? root.scrollLeft : root.scrollTop);
  const extent = horizontal
    ? root.scrollWidth - root.clientWidth
    : root.scrollHeight - root.clientHeight;
  if (offset <= 2) return { page: 0, fraction: horizontal && rtl ? 1 : 0 };
  if (offset >= extent - 2) return { page: pages.length - 1, fraction: horizontal && rtl ? 0 : 1 };
  const bounds = root.getBoundingClientRect();
  const center = horizontal ? bounds.left + bounds.width / 2 : bounds.top + bounds.height / 2;
  let best: ReadingPosition | undefined;
  let distance = Infinity;
  const direction = horizontal && rtl ? -1 : 1;
  const consider = (page: number) => {
    const el = pages[page];
    if (!el) return null;
    const rect = el.getBoundingClientRect();
    const start = horizontal ? rect.left : rect.top;
    const size = horizontal ? rect.width : rect.height;
    if (size <= 0) return null;
    const gap = Math.max(start - center, center - start - size, 0);
    if (gap < distance || (gap === distance && page < (best?.page ?? Infinity))) {
      distance = gap;
      const precision = size > 8192 ? 100_000 : 1000;
      best = {
        page,
        fraction: Math.round(readingFraction(center, start, size) * precision) / precision,
      };
    }
    return {
      start: direction === 1 ? start : -(start + size),
      end: direction === 1 ? start + size : -start,
    };
  };
  // Strip pages are laid out in DOM order (reversed on the physical axis for RTL).
  // Binary search avoids a linear layout read for every remote or local scroll sample.
  let lo = 0,
    hi = pages.length - 1;
  const target = center * direction;
  while (lo <= hi) {
    const mid = (lo + hi) >>> 1;
    const rect = consider(mid);
    if (!rect) {
      // A missing/zero-size element during a render transition is uncommon.
      // Fall back to the full scan rather than guessing its geometry.
      for (let i = 0; i < pages.length; i++) consider(i);
      return best;
    }
    if (target < rect.start) hi = mid - 1;
    else if (target > rect.end) lo = mid + 1;
    else {
      if (mid > 0 && target === rect.start) consider(mid - 1);
      return best;
    }
  }
  return best;
}

export function centeredScrollOffset(
  scroll: number,
  viewportStart: number,
  viewportSize: number,
  pageStart: number,
  pageSize: number,
  fraction: number,
  min: number,
  max: number,
): number {
  const point = Math.max(0, Math.min(1, fraction));
  return Math.max(
    min,
    Math.min(max, scroll + pageStart - viewportStart + point * pageSize - viewportSize / 2),
  );
}
