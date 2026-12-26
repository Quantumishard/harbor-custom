import { defaultRangeExtractor, elementScroll } from "@tanstack/react-virtual";
import { usePageVirtualizer } from "@/lib/page-virtualizer";
import {
  observeGridOffset,
  observeGridRect,
  recycledRange,
  stationaryRows,
} from "@/lib/virtual-grid-range";
import { gridArtwork } from "@/lib/scene/artwork-queue";
import { isTvBuild } from "@/lib/platform";
import { observeWithin } from "@/lib/visibility";
import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";

type GridCellsProps<T> = {
  items: T[];
  start: number;
  columns: number;
  columnWidth: number;
  recycle: boolean;
  getKey?: (item: T, index: number) => string | number;
  renderItem: (item: T, index: number, columnWidth: number) => ReactNode;
};

// A virtualizer update moves the window. Only the row entering it needs
// fresh card elements, even if all of the wrapper positions changed.
function GridCells<T>({
  items,
  start,
  columns,
  columnWidth,
  recycle,
  getKey,
  renderItem,
}: GridCellsProps<T>): ReactNode {
  const cells = [];
  const end = Math.min(start + columns, items.length);
  for (let index = start; index < end; index++) {
    const item = items[index];
    const key = recycle ? index - start : getKey ? getKey(item, index) : index;
    cells.push(<div key={key}>{renderItem(item, index, columnWidth)}</div>);
  }
  return cells;
}

const MemoGridCells = memo(GridCells) as typeof GridCells;

const scrollGrid: typeof elementScroll = (offset, options, instance) => {
  // Preserve measured-row corrections and explicit navigation. Only the
  // initial echo of the existing scroll position can be skipped.
  if (
    instance.scrollRect?.height ||
    options.adjustments !== undefined ||
    options.behavior !== undefined
  )
    elementScroll(offset, options, instance);
};

/**
 * Multi-column CSS-grid style virtualizer for large poster grids.
 * Only mounts visible rows (+ overscan) for smooth scroll on big catalogs.
 */
export function VirtualGrid<T>({
  items,
  scrollRef,
  estimateRowHeight = 280,
  minColumnWidth = 150,
  gapX = 16,
  gapY = 32,
  overscan = 3,
  paused = false,
  listName,
  renderItem,
  className = "",
  getKey,
  getArtwork,
  uniformHeight,
}: {
  items: T[];
  scrollRef: RefObject<HTMLElement | null>;
  estimateRowHeight?: number;
  minColumnWidth?: number | "full";
  gapX?: number;
  gapY?: number;
  overscan?: number;
  /** Skip scroll measurement while the grid is hidden but kept mounted. */
  paused?: boolean;
  /** For a list whose rows differ in height from those of other grids of its size. */
  listName?: string;
  renderItem: (item: T, index: number, columnWidth: number) => ReactNode;
  className?: string;
  getKey?: (item: T, index: number) => string | number;
  getArtwork?: (item: T) => string | undefined;
  /** For uniform cards whose contents can be rebound to another item.
   * Variable-height and stateful cards retain their normal item keys. */
  uniformHeight?: (columnWidth: number) => number;
}) {
  "use no memo";

  const containerRef = useRef<HTMLDivElement>(null);
  const tv = isTvBuild();
  const [width, setWidth] = useState(0);
  const [viewport, setViewport] = useState(0);
  const cols =
    minColumnWidth === "full"
      ? 1
      : Math.max(1, Math.floor((width + gapX) / (minColumnWidth + gapX)));
  const columnWidth = (width - gapX * (cols - 1)) / cols;
  const fixed = width && uniformHeight?.(columnWidth);
  const capacity = fixed ? Math.ceil(viewport / (fixed + gapY)) + 1 + overscan * 2 : 0;
  const stageCovers = !!(tv && fixed && getArtwork);
  const [readyRows, setReadyRows] = useState(0);
  const recycle = useCallback(
    (range: Parameters<typeof recycledRange>[0]) =>
      recycledRange(range, capacity, stageCovers ? readyRows : undefined),
    [capacity, stageCovers, readyRows],
  );
  const [near, setNear] = useState(false);
  useEffect(() => {
    const el = containerRef.current;
    const scroller = scrollRef.current;
    if (!el || !scroller || paused) return;
    return observeWithin(el, "1200px 0px", (entry) => setNear(entry.isIntersecting), scroller);
  }, [scrollRef, paused]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const measure = () => {
      const w = el.clientWidth;
      if (w <= 0) return;
      setWidth(w);
      if (uniformHeight && scrollRef.current) setViewport(scrollRef.current.clientHeight);
    };
    if (!tv) measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    if (uniformHeight && scrollRef.current) ro.observe(scrollRef.current);
    return () => ro.disconnect();
  }, [uniformHeight, scrollRef, tv]);

  // A grid rarely starts at the top of its scroller: a page can stack one per date group,
  // and all of them share the one scroll element. Without its own distance from the top,
  // a grid reads the raw scrollTop as its own and renders rows nowhere near the viewport.
  const [scrollMargin, setScrollMargin] = useState(0);
  const readMargin = useCallback(() => {
    if (paused) return;
    const el = containerRef.current;
    const scroller = scrollRef.current;
    if (!el || !scroller) return;
    const offset =
      el.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop;
    setScrollMargin((previous) => (Math.abs(previous - offset) > 0.5 ? offset : previous));
  }, [scrollRef, paused]);

  const sampleOffset = useMemo(() => observeGridOffset(containerRef), []);
  const rowCount = Math.max(1, Math.ceil(items.length / cols));
  const rowVirtualizer = usePageVirtualizer({
    // Rows of the same kind of card are as good as equally high, whichever grid they are in.
    // Rows of one fixed height need no memory of it.
    listName: uniformHeight
      ? undefined
      : (listName ?? `grid:${minColumnWidth}:${estimateRowHeight}:${gapY}`),
    enabled: !paused,
    // Several date groups share one scroller. Flushing each grid synchronously
    // from its scroll listener interleaves React commits with layout reads.
    useFlushSync: false,
    ...(tv
      ? {
          observeElementOffset: sampleOffset,
          observeElementRect: observeGridRect,
          scrollToFn: scrollGrid,
        }
      : {}),
    count: items.length === 0 ? 0 : rowCount,
    // Each date group has its own virtualizer. A scroller outside a group's bounds
    // still selects its first/last row plus overscan; do not mount those distant cards.
    rangeExtractor: near && !paused ? (fixed ? recycle : defaultRangeExtractor) : () => [],
    getScrollElement: () => scrollRef.current,
    scrollMargin,
    estimateSize: () => (fixed || estimateRowHeight) + gapY,
    // Each virtual item contains exactly one CSS-grid row, so `rowGap` would
    // not create spacing between virtual rows. Include the gap in measurement
    // as well as the estimate, otherwise measured rows stack flush together.
    measureElement: (element, entry) =>
      (entry?.borderBoxSize?.[0]?.blockSize ?? element.getBoundingClientRect().height) + gapY,
    overscan,
  });
  const priorHeight = useRef(fixed);
  useLayoutEffect(() => {
    if (priorHeight.current !== fixed && (fixed || priorHeight.current)) rowVirtualizer.measure();
    priorHeight.current = fixed;
  }, [fixed, rowVirtualizer]);

  const totalSize = rowVirtualizer.getTotalSize();
  useLayoutEffect(() => {
    // The observer below measures the TV grid after layout. Reading here
    // forces a style and layout pass for every incoming page of results.
    if (!tv) readMargin();
  }, [readMargin, cols, items.length, totalSize, tv]);
  useEffect(() => {
    const el = containerRef.current;
    const scroller = scrollRef.current;
    if (!el || !scroller) return;
    let frame = 0;
    const schedule = () => {
      if (!frame)
        frame = requestAnimationFrame(() => {
          frame = 0;
          readMargin();
        });
    };
    const observer = new ResizeObserver(tv ? readMargin : schedule);
    // Rows above settle from estimate to measured height, which slides this grid down
    // without resizing it. Every box up to the scroller does grow, so watching the chain
    // catches a sibling's reflow without reading layout on each scrolled frame.
    for (let node: HTMLElement | null = el; node && node !== scroller; node = node.parentElement)
      observer.observe(node);
    observer.observe(scroller);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, [readMargin, scrollRef, tv]);

  const rows = rowVirtualizer.getVirtualItems();
  const mountedRows = rows.length;
  useEffect(() => {
    if (!stageCovers || !mountedRows) return;
    // Keep the virtual height and artwork lookahead independent of the DOM
    // budget. Give newly mounted covers a paint before adding the next row.
    const next = Math.min(capacity, rowCount, mountedRows + 1);
    if (readyRows >= next) return;
    const frame = requestAnimationFrame(() => setReadyRows(next));
    return () => cancelAnimationFrame(frame);
  }, [stageCovers, mountedRows, rowCount, capacity, readyRows]);
  const after = rows.length ? (rows[rows.length - 1].index + 1) * cols : 0;
  const prime = useRef<ReturnType<typeof gridArtwork> | null>(null);
  useEffect(() => {
    if (!tv || paused || !getArtwork || !after || after >= items.length) {
      prime.current?.(new Set());
      return;
    }
    const urls = new Set<string>();
    const end = Math.min(after + Math.min(36, 4 * cols), items.length);
    for (let i = after; i < end; i++) {
      const url = getArtwork(items[i]);
      if (url) urls.add(url);
    }
    prime.current ??= gridArtwork();
    prime.current(urls);
  }, [tv, paused, getArtwork, after, items, cols]);
  useEffect(() => () => prime.current?.(new Set()), []);

  if (items.length === 0) return null;

  return (
    <div ref={containerRef} className={className}>
      <div className="relative w-full" style={{ height: rowVirtualizer.getTotalSize() }}>
        {(fixed ? stationaryRows(rows) : rows).map((row, slot) => {
          const start = row.index * cols;
          return (
            <div
              key={fixed ? "slot-" + slot : row.key}
              data-index={row.index}
              data-virtual-grid-row=""
              data-grid-template={stageCovers ? "" : undefined}
              ref={fixed ? undefined : rowVirtualizer.measureElement}
              className="absolute start-0 grid w-full"
              style={{
                transform: `translateY(${row.start - scrollMargin}px)`,
                gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`,
                columnGap: gapX,
                minHeight: fixed || undefined,
              }}
            >
              <MemoGridCells
                items={items}
                start={start}
                columns={cols}
                columnWidth={columnWidth}
                recycle={!!fixed}
                getKey={getKey}
                renderItem={renderItem}
              />
            </div>
          );
        })}
      </div>
    </div>
  );
}
