import { ShelfHeading } from "./shelf-heading";
import {
  Children,
  createContext,
  isValidElement,
  memo,
  startTransition,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";
import { observeResize, observeWithin } from "@/lib/visibility";
import { isMobilePhoneLayout, isTvBuild } from "@/lib/platform";
import { usesBuiltInStyles } from "@/lib/theme";
import { isScrollActive, runAfterScroll } from "@/lib/scroll-activity";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { ThreeLiquidGlassSurface } from "@/components/ThreeLiquidGlassSurface";
import { NavChevron } from "./nav-arrow";
import { useT, useUiLanguage, isRtl as checkRtl } from "@/lib/i18n";
import { useSettings } from "@/lib/settings";
import { FIND_ROW_PLACES, KEEP_ROW_PLACES, useViewActions } from "@/lib/view";
import { resetPosterDock as resetPosterDockItems, updatePosterDock } from "@/lib/poster-dock";
import { scrollDeltaToRevealCard } from "@/lib/poster-backdrop-expansion";
import { RowCardExpansionProvider } from "@/components/row-card-expansion";

const GAP = 20;

// Not every covered page has the mark. Those that have it need no look at the styles.
export const isCovered = (track: Element) =>
  track.closest("[data-layer-inactive]") !== null || track.checkVisibility?.() === false;

function columnSpan(value?: string): number {
  const span = value?.match(/span\s+(\d+)/)?.[1];
  return span ? Math.max(1, Number(span)) : 1;
}
const NEAR_MARGIN = "300px";
// A flick crosses several phone screens before new artwork can arrive.
const PHONE_NEAR_MARGIN = "1200px";
const PAGE_MARGIN = "800px 0px";
/** The keys stay at the end of a row for its next titles, but not for ones that never come. */
const KEYS_WAIT_MS = 10_000;
const FAR_RELEASE_MS = 15000;
const RESIZE_SETTLE_MS = 150;
// Mounts and artwork updates compete for the same scroll frame. At rest the queue
// can fill more cards at once.
const CARD_UPDATES_DURING_SCROLL = 1;
const CARD_UPDATES_AT_REST = 6;
// A sideways flick on a phone moves one row, which the page's scroll activity never sees.
const ROW_FLICK_IDLE_MS = 120;
let lastRowFlick = -Infinity;
const pendingCardUpdates = new Map<() => void, RefObject<boolean> | undefined>();
let cardUpdateFrame: number | undefined;
// React can merge several animation callbacks into one expensive commit.
// Limit speculative work until the previous cells mount or leave the tree.
const pendingCardMounts = new Set<HTMLElement>();

// Cards of rows on screen go first, then updates that name no row, then cards that are only prepared.
function nextCardUpdate(prepare: boolean): (() => void) | undefined {
  let other: (() => void) | undefined;
  for (const [update, rowOnScreen] of pendingCardUpdates) {
    if (rowOnScreen?.current) return update;
    if (!rowOnScreen) other ??= update;
  }
  return other ?? (prepare ? pendingCardUpdates.keys().next().value : undefined);
}

function updateQueuedCards() {
  cardUpdateFrame = undefined;
  const webOS = isTvBuild();
  const scrolling = isScrollActive();
  const moving = scrolling || performance.now() - lastRowFlick < ROW_FLICK_IDLE_MS;
  const perFrame = moving ? CARD_UPDATES_DURING_SCROLL : CARD_UPDATES_AT_REST;
  // A full LazyMount or an offscreen row can take several frames on LG.
  // Keep lookahead at React's normal priority so it can yield to input.
  // Transition work can starve for the entire gesture on Chromium 87.
  if (webOS && scrolling) {
    const next = nextCardUpdate(true);
    if (next) {
      const row = pendingCardUpdates.get(next);
      pendingCardUpdates.delete(next);
      // flushSync also drains unrelated catalog and image work. Let
      // React batch a few siblings at normal priority and yield to input.
      next();
      if (row) {
        let remaining = 2;
        for (const [update, owner] of pendingCardUpdates) {
          if (owner !== row) break;
          pendingCardUpdates.delete(update);
          update();
          if (!--remaining) break;
        }
      }
    }
  } else {
    const prepare = !webOS || !pendingCardMounts.size;
    startTransition(() => {
      for (let i = 0; i < perFrame; i++) {
        // Use idle frames to get further ahead of a long LG wheel turn.
        const update = nextCardUpdate(prepare && (i === 0 || (webOS && i < 4)));
        if (!update) break;
        pendingCardUpdates.delete(update);
        update();
      }
    });
  }
  if (pendingCardUpdates.size) cardUpdateFrame ??= requestAnimationFrame(updateQueuedCards);
}

export function queueRowCardUpdate(
  update: () => void,
  rowOnScreen?: RefObject<boolean>,
): () => void {
  pendingCardUpdates.set(update, rowOnScreen);
  cardUpdateFrame ??= requestAnimationFrame(updateQueuedCards);
  return () => {
    pendingCardUpdates.delete(update);
    if (pendingCardUpdates.size || cardUpdateFrame === undefined) return;
    cancelAnimationFrame(cardUpdateFrame);
    cardUpdateFrame = undefined;
  };
}

export type RowShape = "portrait" | "landscape" | "service" | "rank" | "tile" | "square" | "cta";

export const TV_CARD_MIN = 318;

function holdsPosterCards(children: React.ReactNode): boolean {
  const first = Children.toArray(children)[0];
  if (!isValidElement(first)) return false;
  const type = first.type as { isPosterCard?: boolean };
  if (!type?.isPosterCard) return false;
  return (first.props as { kids?: boolean; meta?: { type?: string } }).kids !== true;
}

// True at the first poster card or poster placeholder, wherever it stands: a row can open with a
// card of another kind (a theme's large title), and a plain element can hold a card and its badge.
// Asked on every render, so it stops at the first and looks only one level into plain elements.
function showsPosterCards(children: ReactNode, wrapped = false): boolean {
  if (Array.isArray(children)) return children.some((child) => showsPosterCards(child, wrapped));
  if (!isValidElement<{ children?: ReactNode }>(children)) return false;
  if (typeof children.type === "string")
    return !wrapped && showsPosterCards(children.props.children, true);
  return (
    children.type === RowSkeletonCard ||
    (children.type as { isPosterCard?: boolean }).isPosterCard === true
  );
}

// Three posters fit a 360 px phone. Desktop minimums leave one or two.
const PHONE_POSTER_MIN = 95;

export function usePosterRow(min = 144, kids = false): { min: number; shape: RowShape } {
  const { settings } = useSettings();
  return settings.rowCardStyle === "tv" && !kids
    ? { min: TV_CARD_MIN, shape: "landscape" }
    : { min: isMobilePhoneLayout() ? Math.min(min, PHONE_POSTER_MIN) : min, shape: "portrait" };
}

// A theme can give the track columns of its own. Without a fixed width nobody can say what it shows.
function trackColumn(track: HTMLElement | null, cellWidth: number): number | null {
  const own = track ? getComputedStyle(track).gridAutoColumns : undefined;
  if (!own || own === "auto") return cellWidth;
  return /^[\d.]+px$/.test(own) ? parseFloat(own) : null;
}

/** The width a card gets when as many as fit fill the row. */
function fittingWidth(available: number, min: number): number {
  const fits = Math.max(1, Math.floor((available + GAP) / (min + GAP)));
  const raw = (available - (fits - 1) * GAP) / fits;
  return (Math.ceil(raw * 64) + 1) / 64;
}

// Rows of a page are equally wide, and so are most pages. A new row starts out as wide as the last
// one measured, so that its cards do not get wider and move in front of the user.
let lastMeasured = { window: 0, available: 0 };

const RowTrackContext = createContext<HTMLDivElement | null>(null);
/** Width a card has in its row, for a card the row shows. Known before the row is on screen. */
export const RowCardWidthContext = createContext<number | null>(null);
export const ScrollRootContext = createContext<
  HTMLElement | React.RefObject<HTMLElement | null> | null
>(null);

export function resolveRowScrollRoot(
  root: React.ContextType<typeof ScrollRootContext>,
  element: HTMLElement,
): HTMLElement | undefined {
  const scrollRoot = root && "current" in root ? root.current : root;
  // A portal can inherit the page context while living outside its scroller.
  if (scrollRoot?.contains(element)) return scrollRoot;
  return isTvBuild()
    ? (element.closest<HTMLElement>("[data-catalog-page]") ?? undefined)
    : undefined;
}

function isRowCovered(el: HTMLElement): boolean {
  return (
    !!el.closest("[data-standard-covered]") ||
    (isTvBuild() && !!el.closest("[data-layer-inactive]"))
  );
}

const LazyChild = memo(function LazyChild({
  children,
  eager,
  active,
  measured,
  trackUpdates,
  reserveSlot,
  column,
  columns,
  shownWidth,
  isSkipped,
  rowOnScreen,
  phone,
  shape,
  span,
  expansion,
}: {
  children: ReactNode;
  eager: boolean;
  active: boolean | RefObject<boolean>;
  measured: boolean;
  trackUpdates?: Set<() => void>;
  reserveSlot?: boolean;
  column: number;
  columns: number;
  shownWidth: (column: number, columns: number, rendered?: boolean) => number | null | undefined;
  isSkipped: (observationTime?: number) => boolean;
  rowOnScreen: RefObject<boolean>;
  phone: boolean;
  shape: RowShape;
  span?: string;
  expansion?: {
    index: number;
    baseWidth: number;
    expandedWidth?: number;
    expanded: boolean;
    onExpand: (index: number, width: number) => void;
    onCollapse: (index: number) => void;
  };
}) {
  const root = useContext(RowTrackContext);
  const [visible, setVisible] = useState(eager);
  const [cardWidth, setCardWidth] = useState<number | null>(null);
  const mounted = useRef(eager);
  const ref = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || visible || eager || !reserveSlot) return;
    // Cleanup runs both on reveal and when a queued cell is unmounted.
    return () => {
      pendingCardMounts.delete(el);
    };
  }, [visible, eager, reserveSlot]);

  useEffect(() => {
    const el = ref.current;
    if (!root || !el || eager) return;
    const enabled = () => (typeof active === "boolean" ? active : active.current);
    let releaseTimer: number | undefined;
    const cancelRelease = () => {
      if (releaseTimer !== undefined) window.clearTimeout(releaseTimer);
      releaseTimer = undefined;
    };
    const release = () => {
      if (!mounted.current || releaseTimer !== undefined) return;
      releaseTimer = window.setTimeout(
        () => {
          releaseTimer = undefined;
          if (el.contains(document.activeElement)) return;
          if (rowOnScreen.current && isRowCovered(el)) return;
          pendingCardMounts.delete(el);
          mounted.current = false;
          setVisible(false);
        },
        isTvBuild() && !enabled() ? 250 : FAR_RELEASE_MS,
      );
    };
    // The row's observer controls the vertical range. The track's observer then only
    // mounts cells around the current horizontal offset, including restored offsets.
    if (active === false) {
      release();
      return cancelRelease;
    }
    let cancelMount: (() => void) | undefined;
    let rendered = false;
    const mount = () => {
      cancelMount = undefined;
      mounted.current = true;
      if (!rowOnScreen.current && el.hasAttribute("data-row-placeholder"))
        pendingCardMounts.add(el);
      // Arrow keys find the cards a row shows, not the ones it prepares.
      el.toggleAttribute("data-tv-skip", !rendered);
      setCardWidth(shownWidth(column, columns, rendered) ?? null);
      setVisible(true);
    };
    // The long phone lookahead must not delay the cards of the next row down.
    const shownFirst = phone
      ? {
          get current() {
            return rowOnScreen.current && shownWidth(column, columns) !== null;
          },
        }
      : rowOnScreen;
    const queueMount = () => {
      cancelMount?.();
      cancelMount = queueRowCardUpdate(mount, shownFirst);
    };
    const syncCell = (visible: boolean, observationTime?: number) => {
      rendered = visible;
      if (!visible) {
        if (
          observationTime !== undefined &&
          isSkipped(observationTime) &&
          shownWidth(column, columns) != null
        ) {
          // A skipped row still needs its queued cards prepared.
          if (cancelMount) queueMount();
          return;
        }
        cancelMount?.();
        cancelMount = undefined;
        release();
        return;
      }
      cancelRelease();
      el.removeAttribute("data-tv-skip");
      if (!mounted.current && !cancelMount) queueMount();
    };
    // On LG, checking hundreds of cell intersections on every vertical
    // scroll costs several ms per frame. A measured Home grid only changes
    // its visible columns on resize or horizontal scroll.
    if (trackUpdates && measured && shownWidth(column, columns, true) !== undefined) {
      const refresh = () => {
        const visible = enabled() && shownWidth(column, columns, true) != null;
        if (visible !== rendered || (!visible && mounted.current)) syncCell(visible);
      };
      refresh();
      trackUpdates.add(refresh);
      return () => {
        trackUpdates.delete(refresh);
        cancelMount?.();
        cancelRelease();
      };
    }
    // content-visibility skips a near row until it is on screen, and an observer in a skipped row
    // sees nothing. Waiting for it would build the cards the row shows in front of the user.
    if (measured && !mounted.current && isSkipped() && shownWidth(column, columns) != null)
      queueMount();
    const stop = observeWithin(
      el,
      phone ? PHONE_NEAR_MARGIN : NEAR_MARGIN,
      (entry) => syncCell(entry.isIntersecting, entry.time),
      root,
    );
    return () => {
      stop();
      cancelMount?.();
      cancelRelease();
    };
  }, [
    root,
    eager,
    active,
    measured,
    trackUpdates,
    column,
    columns,
    shownWidth,
    isSkipped,
    rowOnScreen,
    phone,
  ]);

  // A long TV row may have hundreds of offscreen cards. Its grid already
  // knows their exact dimensions, so reserve the slot on the cell itself.
  const emptySlot = reserveSlot && !visible && !eager;
  return (
    <div
      ref={ref}
      data-row-placeholder={emptySlot ? "" : undefined}
      data-row-card-index={expansion?.index}
      data-poster-card-cell={expansion ? "" : undefined}
      data-tv-nav-base-width={expansion?.baseWidth}
      className={
        expansion
          ? "relative min-w-0 transition-[flex-basis] duration-[480ms] ease-[cubic-bezier(0.16,1,0.3,1)]"
          : undefined
      }
      style={
        expansion
          ? {
              flex: "0 0 auto",
              flexBasis: `${expansion.expandedWidth ?? expansion.baseWidth}px`,
            }
          : span
            ? { gridColumn: span }
            : undefined
      }
      aria-busy={eager || visible ? undefined : true}
    >
      {eager || visible ? (
        <RowCardWidthContext.Provider value={cardWidth}>
          {expansion ? (
            <RowCardExpansionProvider
              index={expansion.index}
              enabled
              expanded={expansion.expanded}
              onExpand={expansion.onExpand}
              onCollapse={expansion.onCollapse}
            >
              {children}
            </RowCardExpansionProvider>
          ) : (
            children
          )}
        </RowCardWidthContext.Provider>
      ) : emptySlot ? null : (
        <RowSkeletonCard shape={shape} />
      )}
    </div>
  );
});

let pendingWrites: Array<() => void> = [];
let pendingMeasurements = new Set<() => void>();
let measurementFrame: number | undefined;

function scheduleRowMeasurement(measure: () => void): void {
  pendingMeasurements.add(measure);
  measurementFrame ??= requestAnimationFrame(() => {
    measurementFrame = undefined;
    const measurements = pendingMeasurements;
    pendingMeasurements = new Set();
    // Read all rows before the microtask applies any of their state updates.
    measurements.forEach((read) => read());
  });
}

function batchWrite(fn: () => void): void {
  pendingWrites.push(fn);
  if (pendingWrites.length > 1) return;
  queueMicrotask(() => {
    const fns = pendingWrites;
    pendingWrites = [];
    // No flushSync here. This runs from every row's ResizeObserver rAF, and forcing a synchronous
    // commit there turned a no-op measurement into a full render pass per row — the layout storm
    // the long-frame profiler kept attributing to this file. React batches these on its own.
    for (const f of fns) f();
  });
}

// Eager cards render before the first ResizeObserver delivery. On a return
// visit, keep the inherited CSS dimensions stable through that first layout.
// This is for TV; elsewhere every new row starts from `lastMeasured`.
// Scroll restoration and visibility still wait for the real measurement.
const openingWidths = new Map<string, number>();
// How tall a row of one kind turned out, so the browser reserves that for those it still skips.
const rowHeights = new Map<string, number>();

export const RowSkeletonCard = memo(function RowSkeletonCard({ shape }: { shape: RowShape }) {
  const { settings } = useSettings();
  const radius = settings.posterRadius;
  if (shape === "service") {
    return <div className="h-20 w-full rounded-xl bg-elevated/40" />;
  }
  if (shape === "rank") {
    return (
      <div
        data-row-skeleton-art="rank"
        data-row-skeleton-bare={settings.hidePosterTitles ? "" : undefined}
        className="aspect-[228/246] w-full bg-elevated/30"
        style={{ borderRadius: radius }}
      />
    );
  }
  if (shape === "tile") {
    return <div className="aspect-[5/4] w-full rounded-2xl bg-elevated/30" />;
  }
  if (shape === "cta") {
    return <div className="h-[108px] w-full rounded-[14px] bg-elevated/40" />;
  }
  const aspect =
    shape === "landscape" ? "aspect-[16/9]" : shape === "square" ? "aspect-square" : "aspect-[2/3]";
  const hideText = shape === "landscape" || (shape === "portrait" && settings.hidePosterTitles);
  return (
    <div className="flex w-full min-w-0 flex-col gap-2.5">
      <div
        data-row-skeleton-art={shape}
        className={`${aspect} bg-elevated/40`}
        style={{ borderRadius: radius }}
      />
      {!hideText && (
        <div data-row-skeleton-caption="" className="flex flex-col gap-1.5 h-9">
          <div className="h-3 w-3/5 rounded bg-elevated/35" />
          <div className="h-3 w-2/5 rounded bg-elevated/25" />
        </div>
      )}
    </div>
  );
});

export function Row({
  title,
  titleExtra,
  headerDescription,
  className = "",
  min = 144,
  shape = "portrait",
  scrollKey,
  scrollAnchorKey,
  arrowsAlways = false,
  alwaysActive = false,
  webOsEagerColumns = 0,
  retainWindow = false,
  compactLookahead = false,
  renderTrack,
  placeholder,
  children,
  onEndReached,
  onViewAll,
  viewAllLabel = "View all",
  viewAllClassName = "text-ink-subtle hover:text-ink",
  headerRight,
  titleClassName = "text-ink",
  titleScale = 1,
}: {
  title?: React.ReactNode;
  titleExtra?: React.ReactNode;
  headerDescription?: React.ReactNode;
  className?: string;
  min?: number;
  shape?: RowShape;
  alwaysActive?: boolean;
  /** Mount only the opening columns of an above-the-fold TV shelf before measurement. */
  webOsEagerColumns?: number;
  /** Retain only the prepared columns of a frequently revisited rail. */
  retainWindow?: boolean;
  /** Prepare fewer rows above and below the screen, for phone catalog rails. */
  compactLookahead?: boolean;
  renderTrack?: (width: number, near: boolean) => ReactNode;
  /** Keep the interactive header mounted while the track loads or is empty. */
  placeholder?: ReactNode;
  arrowsAlways?: boolean;
  scrollKey?: string;
  /** Resets the row to its start when the head item changes. */
  scrollAnchorKey?: string;
  children: React.ReactNode;
  /** Asks for more. The keys stay at the last card until a promise given back is settled. */
  onEndReached?: () => void | Promise<unknown>;
  onViewAll?: () => void;
  viewAllLabel?: string;
  viewAllClassName?: string;
  headerRight?: React.ReactNode;
  titleClassName?: string;
  titleScale?: number;
}) {
  const { settings } = useSettings();
  const phone = isMobilePhoneLayout();
  const t = useT();
  const { rememberRowScroll, recallRowScroll } = useViewActions();
  const pageScrollRoot = useContext(ScrollRootContext);
  const lang = useUiLanguage();
  const rtl = checkRtl(lang);
  const reserveRatings = isTvBuild() && settings.showPosterFriendRatings;
  const posterCards =
    shape === "portrait" &&
    (settings.rowCardStyle === "tv" || reserveRatings) &&
    holdsPosterCards(children);
  const tvCards = posterCards && settings.rowCardStyle === "tv";
  // Match PickCard's caption, including the rating strip. Mounting or
  // releasing the last real poster above the viewport must not move it.
  const captionHeight =
    posterCards && !tvCards && reserveRatings
      ? 10 +
        (settings.hidePosterTitles ? 0 : Math.max(36, 26 * settings.cardTitleScale * 1.375) + 4) +
        20
      : undefined;
  const effShape: RowShape = tvCards ? "landscape" : shape;
  const effMin = Math.max(72, Math.round((tvCards ? TV_CARD_MIN : min) * settings.posterScale));
  const expandingCards = effShape === "portrait" && settings.posterBackdropExpansion;
  const dockEnabled = effShape === "portrait" && settings.posterDockMagnification;
  // In the built-in grid Harbor sets the column width inline. Reading it
  // back via getComputedStyle during a page change flushes the entire page.
  const knownGridWidth =
    isTvBuild() && !expandingCards && !dockEnabled && usesBuiltInStyles(settings);
  const fixedPosters = knownGridWidth && (effShape === "portrait" || effShape === "landscape");
  const posterHeightRatio = effShape === "landscape" ? 9 / 16 : effShape === "square" ? 1 : 1.5;
  const containerRef = useRef<HTMLDivElement>(null);
  const shellRef = useRef<HTMLDivElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const [trackEl, setTrackEl] = useState<HTMLDivElement | null>(null);
  const trackCb = useCallback((el: HTMLDivElement | null) => {
    trackRef.current = el;
    setTrackEl(el);
  }, []);
  const [cellWidth, setCellWidth] = useState<number | null>(null);
  const widthKey =
    fixedPosters && webOsEagerColumns && scrollKey
      ? JSON.stringify([scrollKey, effMin, window.innerWidth])
      : undefined;
  const openingWidth = isTvBuild()
    ? widthKey && openingWidths.get(widthKey)
    : lastMeasured.window === window.innerWidth && fittingWidth(lastMeasured.available, effMin);
  const drawnWidth = cellWidth ?? (openingWidth || effMin);
  const hasHeader = !!(title || onViewAll || headerRight);
  const heightKey = isTvBuild()
    ? undefined
    : `${effMin} ${window.innerWidth} ${effShape} ${settings.hidePosterTitles} ${dockEnabled} ${Boolean(title)} ${Boolean(headerDescription)} ${hasHeader}`;
  const heightKeyRef = useRef(heightKey);
  heightKeyRef.current = heightKey;
  const hasHeaderRef = useRef(hasHeader);
  hasHeaderRef.current = hasHeader;
  const [reservedHeight] = useState(() => (heightKey ? rowHeights.get(heightKey) : undefined));
  const [canPrev, setCanPrev] = useState(false);
  const [canNext, setCanNext] = useState(false);
  const [expandedCard, setExpandedCard] = useState<{
    index: number;
    widthScale: number;
  } | null>(null);
  const hasEndCallback = onEndReached !== undefined;
  const onEndRef = useRef(onEndReached);
  useEffect(() => {
    onEndRef.current = onEndReached;
  });

  const [trackUpdates] = useState(() => (isTvBuild() ? new Set<() => void>() : undefined));
  const [near, setNear] = useState(false);
  // Measured webOS grids already update their own visible columns on scroll.
  // Use that same notification when a row enters or leaves vertical range.
  const gridActive = useRef(false);
  useEffect(() => {
    gridActive.current = alwaysActive || near;
    if (cellWidth != null) trackUpdates?.forEach((refresh) => refresh());
  }, [cellWidth, trackUpdates, alwaysActive, near]);
  const nearRef = useRef(false);
  const onScreenRef = useRef(false);
  const skippedRef = useRef<{ time: number | undefined; value: boolean } | null>(null);
  const columnRef = useRef<{ cellWidth: number; px: number | null } | null>(null);
  useEffect(() => {
    const el = shellRef.current;
    if (!el) return;
    const root = resolveRowScrollRoot(pageScrollRoot, el);
    // A TV page can cross several shelves before the next batch of
    // artwork has decoded. Prepare only the columns around the track.
    const tvHome = isTvBuild() && root?.hasAttribute("data-home-page");
    const tvCatalog = isTvBuild() && root?.matches(".harbor-detail-enter, [data-catalog-page]");
    let disposed = false;
    let cancelPrepare: (() => void) | undefined;
    let retireTimer: number | undefined;
    const retire = () => {
      if (!disposed && !nearRef.current) startTransition(() => setNear(false));
    };
    const stopNear = observeWithin(
      el,
      compactLookahead
        ? "450px 0px"
        : tvHome
          ? "7200px 0px"
          : tvCatalog
            ? "1800px 0px"
            : PAGE_MARGIN,
      (entry) => {
        // A parked Home loses all intersections at once. Retire lookahead rows
        // normally, but keep the visible window until Home is shown again.
        if (
          tvHome &&
          !entry.isIntersecting &&
          onScreenRef.current &&
          el.closest("[data-layer-inactive]")
        )
          return;
        // A long lookahead can start many invisible shimmer animations.
        // Keep fetching artwork and reveal any remaining loaders on entry.
        if ((tvHome || tvCatalog) && entry.isIntersecting && !onScreenRef.current)
          el.setAttribute("data-row-preparing", "");
        nearRef.current = entry.isIntersecting;
        columnRef.current = null;
        skippedRef.current = null;
        cancelPrepare?.();
        window.clearTimeout(retireTimer);
        // The 1800px lookahead already protects a quick reversal. Waiting
        // for a continuous scroll to end retains every card along the way.
        if (tvCatalog && !entry.isIntersecting) {
          if (retainWindow) return;
          if (isScrollActive()) retireTimer = window.setTimeout(retire, 900);
          else retire();
        } else if (tvHome && !entry.isIntersecting) runAfterScroll(retire);
        else if ((tvHome || tvCatalog) && isScrollActive()) {
          cancelPrepare = queueRowCardUpdate(() => setNear(true), onScreenRef);
        } else startTransition(() => setNear(entry.isIntersecting));
      },
      root,
    );
    // Blink 87 excludes scrollport padding from the intersection root.
    // Include the visible 56 px Home footer and a small overscan for motion.
    const stopOnScreen = observeWithin(
      el,
      tvHome || tvCatalog ? "64px 0px" : "0px",
      (entry) => {
        // Hiding Standard reports every row as outside the viewport. Keep
        // only the last visible rows ready for the return to this page.
        if (!entry.isIntersecting && onScreenRef.current && isRowCovered(el)) return;
        onScreenRef.current = entry.isIntersecting;
        if (entry.isIntersecting && (tvHome || tvCatalog)) el.removeAttribute("data-row-preparing");
      },
      root,
    );
    return () => {
      disposed = true;
      cancelPrepare?.();
      window.clearTimeout(retireTimer);
      stopNear();
      stopOnScreen();
      if (tvHome || tvCatalog) el.removeAttribute("data-row-preparing");
    };
  }, [pageScrollRoot, compactLookahead, retainWindow]);
  const measuredRef = useRef({ width: 0, effMin: 0 });
  // Width reported by the ResizeObserver for this row's container, so the measurement below does
  // not need a forced layout read.
  const observedWidthRef = useRef(0);
  // The shell is as wide, and it is laid out while the browser still skips the container.
  const shellWidthRef = useRef(0);
  const cellWidthRef = useRef<number | null>(null);
  const measure = () => {
    const container = containerRef.current;
    if (!container) return;
    // Placeholders wait for their container: a saved sideways position belongs to the cards to come.
    const available = alwaysActive
      ? observedWidthRef.current
      : shellWidthRef.current || observedWidthRef.current;
    if (available <= 0) return;
    // The ResizeObserver also fires when the track's height changes, which is posters loading, not
    // a width change. Re-deriving the cell width then wrote the same value and re-laid-out the
    // whole track for nothing.
    const previous = measuredRef.current;
    if (Math.abs(available - previous.width) < 0.5 && effMin === previous.effMin) return;
    measuredRef.current = { width: available, effMin };
    lastMeasured = { window: window.innerWidth, available };
    const next = fittingWidth(available, effMin);
    if (widthKey) {
      openingWidths.set(widthKey, next);
      if (openingWidths.size > 8) openingWidths.delete(openingWidths.keys().next().value!);
    }
    batchWrite(() => {
      cellWidthRef.current = next;
      setCellWidth(next);
    });
  };
  const lastScrollPosRef = useRef(0);
  // Width for a visible cell, null for an offscreen cell, undefined for a variable-width grid.
  const shownWidth = useCallback(
    (column: number, columns: number, rendered = false) => {
      const cellWidth = cellWidthRef.current;
      if (cellWidth === null) return null;
      if (
        !knownGridWidth &&
        ((rendered && !isTvBuild()) || columnRef.current?.cellWidth !== cellWidth)
      )
        columnRef.current = { cellWidth, px: trackColumn(trackRef.current, cellWidth) };
      const px = knownGridWidth ? cellWidth : columnRef.current!.px;
      if (px === null) return undefined;
      const stride = px + GAP;
      const left = column * stride - lastScrollPosRef.current;
      const width = columns * stride - GAP;
      // The page observer clips against the track. Start the two adjacent
      // posters now so a horizontal move cannot reveal a deferred image.
      const margin = rendered && isTvBuild() ? 300 : 0;
      return left < measuredRef.current.width + margin && left + width > -margin ? width : null;
    },
    [knownGridWidth],
  );
  // A row the browser renders needs no preparing, and its observers can be believed.
  const isSkipped = useCallback((observationTime?: number) => {
    const previous = skippedRef.current;
    if (previous && (observationTime === undefined || previous.time === observationTime))
      return previous.value;
    // Every cell in a row receives the same timestamp for this observer pass.
    const value = trackRef.current?.checkVisibility?.({ contentVisibilityAuto: true }) === false;
    skippedRef.current = { time: observationTime, value };
    return value;
  }, []);
  const readPos = (el: HTMLDivElement) => {
    const pos = rtl ? -el.scrollLeft : el.scrollLeft;
    // A row on a covered page has no layout and says 0. It still stands where it stood.
    if (pos === 0 && lastScrollPosRef.current !== 0 && isCovered(el))
      return lastScrollPosRef.current;
    lastScrollPosRef.current = pos;
    return pos;
  };
  const writePos = (el: HTMLDivElement, pos: number) => {
    lastScrollPosRef.current = pos;
    el.scrollLeft = rtl ? -pos : pos;
  };

  const askedRef = useRef(new WeakSet<Promise<unknown>>());
  const comingRef = useRef(new Set<Promise<unknown>>());
  const holdKeys = (track: HTMLElement, more: void | Promise<unknown>) => {
    if (!more || askedRef.current.has(more)) return;
    askedRef.current.add(more);
    comingRef.current.add(more);
    track.setAttribute("data-row-more-coming", "");
    const release = () => {
      window.clearTimeout(timer);
      comingRef.current.delete(more);
      if (!comingRef.current.size) track.removeAttribute("data-row-more-coming");
    };
    const timer = window.setTimeout(release, KEYS_WAIT_MS);
    more.then(release, release);
  };

  const measureScroll = () => {
    const el = trackRef.current;
    if (!el) return;
    // Before the first interaction the fixed grid starts at zero. The
    // observer width excludes the track's symmetric padding on both sides.
    const initial = knownGridWidth && !userInteractedRef.current && !lastScrollPosRef.current;
    const width = initial ? measuredRef.current.width : el.clientWidth;
    if (initial && (!width || cellWidthRef.current === null)) return;
    const pos = initial ? 0 : readPos(el);
    const remaining = initial
      ? nextColumn * (cellWidthRef.current! + GAP) - GAP - width
      : el.scrollWidth - width - pos;
    batchWrite(() => {
      setCanPrev(pos > 1);
      setCanNext(remaining > 1);
    });
    if (width > 0 && remaining < 800 && (alwaysActive || nearRef.current)) {
      holdKeys(el, onEndRef.current?.());
    }
  };

  const measureRef = useRef(() => {
    measure();
    measureScroll();
  });
  useLayoutEffect(() => {
    measureRef.current = () => {
      measure();
      // Reading scrollWidth can force layout of a track the browser is skipping.
      // When the row approaches the viewport, the near state schedules a new read.
      if (alwaysActive || nearRef.current) measureScroll();
    };
  });
  const measureRow = useCallback(() => measureRef.current(), []);
  const scheduleMeasure = useCallback(() => {
    scheduleRowMeasurement(measureRow);
  }, [measureRow]);

  const drag = useRef({
    active: false,
    moved: false,
    startX: 0,
    startScroll: 0,
    pointerId: -1,
    lastX: 0,
    lastT: 0,
    vel: 0,
  });
  const expansionFrameRef = useRef<number | null>(null);
  const expansionSettleRef = useRef<number | null>(null);
  const hadExpandedCardRef = useRef(false);

  const expandRowCard = useCallback(
    (index: number, width: number) => {
      if (!expandingCards) return;
      const baseWidth = drawnWidth;
      const widthScale = Math.max(1, width / baseWidth);
      setExpandedCard((current) => {
        if (current?.index === index && Math.abs(current.widthScale - widthScale) < 0.005) {
          return current;
        }
        return { index, widthScale };
      });
    },
    [drawnWidth, expandingCards],
  );
  const collapseRowCard = useCallback((index: number) => {
    setExpandedCard((current) => (current?.index === index ? null : current));
  }, []);

  const revealExpanded = (track: HTMLDivElement, index: number) => {
    const cell = track.querySelector<HTMLElement>(`[data-row-card-index="${index}"]`);
    if (!cell) return;
    const delta = scrollDeltaToRevealCard(
      cell.getBoundingClientRect(),
      track.getBoundingClientRect(),
      GAP,
    );
    if (Math.abs(delta) > 0.5) track.scrollLeft += delta;
  };

  useLayoutEffect(() => {
    const track = trackRef.current;
    const hasExpansion = expandedCard !== null;
    if (!track || (!hasExpansion && !hadExpandedCardRef.current)) return;
    hadExpandedCardRef.current = hasExpansion;
    if (expansionFrameRef.current !== null) cancelAnimationFrame(expansionFrameRef.current);
    if (expansionSettleRef.current !== null) window.clearTimeout(expansionSettleRef.current);
    track.style.scrollSnapType = "none";
    track.style.scrollBehavior = "auto";
    if (expandedCard) {
      const startedAt = performance.now();
      const keepExpandedCardVisible = () => {
        expansionFrameRef.current = null;
        if (!drag.current.active) revealExpanded(track, expandedCard.index);
        if (performance.now() - startedAt < 520) {
          expansionFrameRef.current = requestAnimationFrame(keepExpandedCardVisible);
        }
      };
      expansionFrameRef.current = requestAnimationFrame(keepExpandedCardVisible);
    }
    expansionSettleRef.current = window.setTimeout(() => {
      expansionSettleRef.current = null;
      if (expandedCard && !drag.current.active) revealExpanded(track, expandedCard.index);
      if (!expandedCard) track.style.scrollSnapType = "";
      track.style.scrollBehavior = "";
      measureScroll();
    }, 540);
  }, [expandedCard]);

  useEffect(
    () => () => {
      if (expansionFrameRef.current !== null) cancelAnimationFrame(expansionFrameRef.current);
      if (expansionSettleRef.current !== null) window.clearTimeout(expansionSettleRef.current);
    },
    [],
  );

  const retained = !!renderTrack || placeholder != null;
  const childCount = Children.count(children);
  const memoryKey =
    scrollKey == null
      ? undefined
      : scrollAnchorKey != null
        ? `${scrollKey}:${scrollAnchorKey}`
        : scrollKey;
  const prevAnchorRef = useRef(scrollAnchorKey);
  const prevMemoryRef = useRef(memoryKey);
  const restoredRef = useRef(false);
  // The saved place lies beyond the cards that are here: `at` is as far as they reach.
  const beyondRef = useRef<{ place: number; at: number } | null>(null);
  const goTo = (track: HTMLDivElement, place: number) => {
    const target = Math.min(place, Math.max(0, track.scrollWidth - track.clientWidth));
    writePos(track, target);
    beyondRef.current = target < place ? { place, at: target } : null;
  };
  /** Where the row stands, or where it still wants to go when more cards have come. */
  const ownPlace = () => {
    const beyond = beyondRef.current;
    const waits = beyond && Math.abs(lastScrollPosRef.current - beyond.at) < strideRef.current / 2;
    return waits ? beyond.place : lastScrollPosRef.current;
  };
  const userInteractedRef = useRef(false);
  useEffect(() => {
    scheduleMeasure();
  }, [
    childCount,
    trackEl,
    cellWidth,
    effMin,
    rtl,
    near,
    alwaysActive,
    hasEndCallback,
    scheduleMeasure,
  ]);
  useEffect(
    () => () => {
      pendingMeasurements.delete(measureRow);
      if (pendingMeasurements.size === 0 && measurementFrame !== undefined) {
        cancelAnimationFrame(measurementFrame);
        measurementFrame = undefined;
      }
    },
    [measureRow],
  );
  useLayoutEffect(() => {
    if (!trackEl || trackEl !== trackRef.current || cellWidth == null) return;
    // Without a name it shows loading boxes. Titles can go back to them, and come again.
    if (!memoryKey) restoredRef.current = false;
    if (memoryKey && !restoredRef.current && childCount > 0) {
      const n = recallRowScroll(memoryKey);
      // A fresh track is already at zero. Only a saved nonzero position needs
      // synchronous geometry before paint; reading every new track forces layout.
      if (n != null && n > 0) goTo(trackEl, n);
      restoredRef.current = true;
      // A restored position is intentional even if another page of cards arrives later.
      userInteractedRef.current = n != null && n > 0;
      return;
    }
    if (beyondRef.current) {
      // More cards have come. Whoever has moved the row since then keeps the place they chose.
      if (ownPlace() === beyondRef.current.place) goTo(trackEl, beyondRef.current.place);
      else beyondRef.current = null;
      return;
    }
    if (!userInteractedRef.current && lastScrollPosRef.current !== 0) {
      writePos(trackEl, 0);
    }
  }, [childCount, cellWidth, trackEl, memoryKey, recallRowScroll]);

  useLayoutEffect(() => {
    const container = containerRef.current;
    if (!container || !retained) return;
    const stop = observeResize(container, ({ width }) => {
      if (width <= 0) return;
      if (Math.abs(width - observedWidthRef.current) < 0.5) return;
      observedWidthRef.current = width;
      // A retained strip has no DOM track to measure. Its first cell
      // width can be derived directly from this observer delivery.
      if (cellWidthRef.current === null) measureRow();
      else scheduleMeasure();
    });
    const edges = (event: Event) => {
      const detail = (event as CustomEvent<{ prev: boolean; next: boolean }>).detail;
      setCanPrev(detail.prev);
      setCanNext(detail.next);
    };
    container.addEventListener("harbor:scene-edges", edges);
    return () => {
      stop();
      container.removeEventListener("harbor:scene-edges", edges);
    };
  }, [retained, measureRow, scheduleMeasure]);

  useEffect(() => {
    const container = containerRef.current;
    const track = trackRef.current;
    if (!container || !track) return;
    // One shared ResizeObserver rather than one per row. A view mounts dozens of rows at once, so
    // each private observer was another object created during the click that switched to it — and
    // the entry already carries the width, so the measurement needs no layout read either.
    const stopContainerResize = observeResize(container, (rect) => {
      if (rect.width <= 0) return;
      // Skipped rows never report here, so this height is a real one.
      if (heightKeyRef.current && cellWidthRef.current !== null && shellRef.current) {
        let height = shellRef.current.offsetHeight;
        if (!hasHeaderRef.current) {
          // Only these are padded, and the browser adds the padding to the reserved height itself.
          const { paddingTop, paddingBottom } = getComputedStyle(shellRef.current);
          height -= parseFloat(paddingTop) + parseFloat(paddingBottom);
        }
        rowHeights.set(heightKeyRef.current, height);
        if (rowHeights.size > 24) rowHeights.delete(rowHeights.keys().next().value!);
      }
      if (Math.abs(rect.width - observedWidthRef.current) < 0.5) return;
      observedWidthRef.current = rect.width;
      scheduleMeasure();
    });
    let settleTimer: number | undefined;
    const stopShellResize =
      shellRef.current &&
      observeResize(shellRef.current, (rect) => {
        if (rect.width <= 0) return;
        if (Math.abs(rect.width - shellWidthRef.current) < 0.5) return;
        shellWidthRef.current = rect.width;
        window.clearTimeout(settleTimer);
        // On screen the container measures. The other rows follow once the width has settled.
        if (cellWidthRef.current !== null)
          settleTimer = window.setTimeout(scheduleMeasure, RESIZE_SETTLE_MS);
        else if (nearRef.current) scheduleMeasure();
      });
    let trackWidth = 0;
    const stopTrackResize = observeResize(track, (rect) => {
      if (rect.width <= 0) return;
      if (Math.abs(rect.width - trackWidth) < 0.5) return;
      trackWidth = rect.width;
      scheduleMeasure();
    });
    let saveTimer: number | null = null;
    const cancelSave = () => {
      if (saveTimer != null) window.clearTimeout(saveTimer);
      saveTimer = null;
    };
    const savePlace = () => {
      cancelSave();
      if (memoryKey) rememberRowScroll(memoryKey, ownPlace());
    };
    const onScroll = () => {
      if (phone) lastRowFlick = performance.now();
      readPos(track);
      trackUpdates?.forEach((refresh) => refresh());
      scheduleMeasure();
      if (!memoryKey) return;
      cancelSave();
      saveTimer = window.setTimeout(savePlace, 200);
    };
    track.addEventListener("scroll", onScroll, { passive: true });
    const markInteracted = () => {
      userInteractedRef.current = true;
    };
    let wheelSettle: number | null = null;
    const onWheel = (e: WheelEvent) => {
      // A vertical page scroll must leave a fixed row on its cached
      // geometry path until the viewer actually moves it sideways.
      if (Math.abs(e.deltaX) <= Math.abs(e.deltaY)) return;
      userInteractedRef.current = true;
      if (rafId.current != null && Math.abs(e.deltaX) < 4) return;
      cancelGlide();
      track.style.scrollSnapType = "none";
      track.style.scrollBehavior = "auto";
      if (wheelSettle != null) window.clearTimeout(wheelSettle);
      wheelSettle = window.setTimeout(() => {
        wheelSettle = null;
        const stride = strideRef.current;
        const max = track.scrollWidth - track.clientWidth;
        if (max <= 0 || stride <= 0) {
          track.style.scrollSnapType = "";
          track.style.scrollBehavior = "";
          return;
        }
        const pos = readPos(track);
        const aligned = Math.max(0, Math.min(Math.round(pos / stride) * stride, max));
        const target = max - pos < stride * 0.5 ? max : aligned;
        glideTo(track, target, true);
      }, 200);
    };
    // A row that has not looked for its place yet has none to tell and still looks by itself.
    const hasPlace = () => restoredRef.current && !isCovered(track);
    const onKeepPlaces = (e: Event) => {
      if (!memoryKey || !hasPlace()) return;
      savePlace();
      (e as CustomEvent<Map<string, number>>).detail.set(memoryKey, ownPlace());
    };
    const onFindPlaces = () => {
      if (!memoryKey || !hasPlace()) return;
      const place = recallRowScroll(memoryKey) ?? 0;
      if (Math.abs(place - ownPlace()) < 1) return;
      cancelGlide();
      track.style.scrollSnapType = "";
      track.style.scrollBehavior = "";
      goTo(track, place);
      userInteractedRef.current = place > 0;
    };
    window.addEventListener(KEEP_ROW_PLACES, onKeepPlaces);
    window.addEventListener(FIND_ROW_PLACES, onFindPlaces);
    track.addEventListener("wheel", onWheel, { passive: true });
    track.addEventListener("pointerdown", markInteracted);
    // Not keydown: the app takes the arrow keys before they get here, and a gamepad sends none.
    track.addEventListener("focusin", markInteracted);
    let resetRaf: number | null = null;
    const onReset = (e: Event) => {
      const detail = (e as CustomEvent<{ prefix?: string }>).detail;
      if (!scrollKey) return;
      // The menu forgets every place. A row moved just before must not write its own back when its
      // page goes. Where the page is kept, KEEP_ROW_PLACES comes next and saves it at once.
      cancelSave();
      if (!detail?.prefix || !scrollKey.startsWith(detail.prefix)) return;
      // Deferred by one frame. This fires from the click handler that switches views, and every
      // matching row used to write scrollLeft and then read scrollWidth right there — a forced
      // layout per row, synchronously inside the click. Coalescing the writes into a single frame
      // lets the browser lay out once, after the click has already been handled. The write below
      // still fires the track's own scroll handler, which is what updates the arrows.
      if (resetRaf != null) return;
      resetRaf = requestAnimationFrame(() => {
        resetRaf = null;
        cancelSave();
        if (memoryKey) rememberRowScroll(memoryKey, 0);
        // It cannot be moved while it is covered, and looks for its place once it is seen again.
        if (isCovered(track)) return;
        // Writing even zero can force Blink to lay out an entire hidden
        // TV tab. The scroll handler records movement in either direction.
        if (!isTvBuild() || userInteractedRef.current || lastScrollPosRef.current !== 0)
          writePos(track, 0);
        userInteractedRef.current = false;
        beyondRef.current = null;
      });
    };
    window.addEventListener("harbor:reset-row-scrolls", onReset);
    return () => {
      stopContainerResize();
      stopShellResize?.();
      window.clearTimeout(settleTimer);
      stopTrackResize();
      if (resetRaf != null) cancelAnimationFrame(resetRaf);
      track.removeEventListener("scroll", onScroll);
      track.removeEventListener("wheel", onWheel);
      track.removeEventListener("pointerdown", markInteracted);
      track.removeEventListener("focusin", markInteracted);
      window.removeEventListener("harbor:reset-row-scrolls", onReset);
      window.removeEventListener(KEEP_ROW_PLACES, onKeepPlaces);
      window.removeEventListener(FIND_ROW_PLACES, onFindPlaces);
      if (wheelSettle != null) window.clearTimeout(wheelSettle);
      if (rafId.current != null) cancelAnimationFrame(rafId.current);
      if (saveTimer != null) savePlace();
    };
  }, [
    scrollKey,
    memoryKey,
    recallRowScroll,
    rememberRowScroll,
    scheduleMeasure,
    trackUpdates,
    retained,
  ]);

  const scroll = (dir: -1 | 1) => {
    if (retained) {
      containerRef.current
        ?.querySelector("[data-scene-home]")
        ?.dispatchEvent(new CustomEvent("harbor:scene-page", { detail: dir }));
      return;
    }
    const el = trackRef.current;
    if (!el) return;
    userInteractedRef.current = true;
    cancelGlide();
    const cur = rtl ? -el.scrollLeft : el.scrollLeft;
    const max = el.scrollWidth - el.clientWidth;
    const stride = strideRef.current;
    const raw = cur + dir * el.clientWidth;
    const target = Math.max(0, Math.min(max, Math.round(raw / stride) * stride));
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
      el.scrollLeft = rtl ? -target : target;
      return;
    }
    el.style.scrollSnapType = "none";
    glideTo(el, target, false);
  };

  const rafId = useRef<number | null>(null);
  const strideRef = useRef(effMin + GAP);
  strideRef.current = drawnWidth + GAP;

  const dockFrameRef = useRef<number | null>(null);
  const dockPointerXRef = useRef<number | null>(null);
  const resetPosterDock = useCallback(() => {
    const track = trackRef.current;
    if (track) resetPosterDockItems(track);
  }, []);
  const applyPosterDock = useCallback(() => {
    dockFrameRef.current = null;
    const track = trackRef.current;
    const pointerX = dockPointerXRef.current;
    if (!dockEnabled || !track || pointerX === null) {
      resetPosterDock();
      return;
    }
    updatePosterDock({
      track,
      pointerX,
      cellWidth: drawnWidth,
      gap: GAP,
      scrollPosition: rtl ? -track.scrollLeft : track.scrollLeft,
      rtl,
      transitionMs: settings.posterDockTransitionMs,
    });
  }, [drawnWidth, dockEnabled, resetPosterDock, rtl, settings.posterDockTransitionMs]);
  const schedulePosterDock = useCallback(
    (clientX: number) => {
      dockPointerXRef.current = clientX;
      if (dockFrameRef.current === null) {
        dockFrameRef.current = requestAnimationFrame(applyPosterDock);
      }
    },
    [applyPosterDock],
  );
  useEffect(
    () => () => {
      if (dockFrameRef.current !== null) cancelAnimationFrame(dockFrameRef.current);
      resetPosterDock();
    },
    [resetPosterDock],
  );
  useEffect(() => {
    if (!dockEnabled) resetPosterDock();
  }, [dockEnabled, resetPosterDock]);

  const cancelGlide = () => {
    if (rafId.current != null) {
      cancelAnimationFrame(rafId.current);
      rafId.current = null;
    }
  };

  const glideTo = (el: HTMLDivElement, target: number, snappy = false) => {
    const start = rtl ? -el.scrollLeft : el.scrollLeft;
    const distance = target - start;
    if (Math.abs(distance) < 2) {
      el.style.scrollSnapType = "";
      el.style.scrollBehavior = "";
      return;
    }
    const startTime = performance.now();
    const duration = snappy
      ? Math.max(140, Math.min(300, Math.abs(distance) * 0.9))
      : Math.max(280, Math.min(620, 260 + Math.abs(distance) * 0.45));
    const tick = (now: number) => {
      const t = Math.min(1, (now - startTime) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      const next = start + distance * eased;
      el.scrollLeft = rtl ? -next : next;
      if (t < 1) {
        rafId.current = requestAnimationFrame(tick);
      } else {
        rafId.current = null;
        el.style.scrollSnapType = "";
        el.style.scrollBehavior = "";
      }
    };
    rafId.current = requestAnimationFrame(tick);
  };

  useLayoutEffect(() => {
    const previousAnchor = prevAnchorRef.current;
    const previousMemory = prevMemoryRef.current;
    prevAnchorRef.current = scrollAnchorKey;
    prevMemoryRef.current = memoryKey;
    const track = trackRef.current;
    // The ref is updated during commit, before trackEl catches up. A track
    // replacing a placeholder starts at zero and has its own saved offset.
    if (!track) return;
    if (track !== trackEl) {
      restoredRef.current = false;
      userInteractedRef.current = false;
      lastScrollPosRef.current = 0;
      beyondRef.current = null;
      return;
    }
    if (previousAnchor === scrollAnchorKey) return;
    // The head changing means the previous snapshot is no longer relevant.
    // Clear it so switching back to an old head cannot restore a hidden start.
    if (previousMemory) rememberRowScroll(previousMemory, 0);
    cancelGlide();
    writePos(track, 0);
    if (memoryKey) rememberRowScroll(memoryKey, 0);
    userInteractedRef.current = false;
    beyondRef.current = null;
  }, [scrollAnchorKey, memoryKey, rememberRowScroll, trackEl]);

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    dockPointerXRef.current = null;
    resetPosterDock();
    if (e.button !== 0 || e.pointerType === "touch") return;
    if (!(e.target as Element).closest("button")) return;
    const el = trackRef.current;
    if (!el) return;
    cancelGlide();
    drag.current = {
      active: true,
      moved: false,
      startX: e.clientX,
      startScroll: el.scrollLeft,
      pointerId: e.pointerId,
      lastX: e.clientX,
      lastT: performance.now(),
      vel: 0,
    };
  };

  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dockEnabled && e.pointerType !== "touch" && e.buttons === 0 && !drag.current.active) {
      schedulePosterDock(e.clientX);
    }
    const d = drag.current;
    const el = trackRef.current;
    if (!d.active || !el) return;
    const dx = e.clientX - d.startX;
    if (!d.moved && Math.abs(dx) < 6) return;
    if (!d.moved) {
      d.moved = true;
      el.style.scrollSnapType = "none";
      el.style.scrollBehavior = "auto";
      try {
        el.setPointerCapture(d.pointerId);
      } catch {
        /* ignore */
      }
    }
    const now = performance.now();
    const dt = now - d.lastT;
    if (dt > 0) {
      const instant = (e.clientX - d.lastX) / dt;
      d.vel = d.vel * 0.55 + instant * 0.45;
    }
    d.lastX = e.clientX;
    d.lastT = now;
    el.scrollLeft = d.startScroll - dx;
  };

  const endDrag = (e?: React.PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    const el = trackRef.current;
    d.active = false;
    if (!d.moved || !el) {
      setTimeout(() => {
        drag.current.moved = false;
      }, 0);
      return;
    }
    try {
      if (e) el.releasePointerCapture(d.pointerId);
    } catch {
      /* ignore */
    }

    const friction = 0.004;
    const v = d.vel;
    const projection = -((v * Math.abs(v)) / (2 * friction));
    const projectedRaw = el.scrollLeft + projection;
    const projected = rtl ? -projectedRaw : projectedRaw;
    const stride = drawnWidth + GAP;
    const max = el.scrollWidth - el.clientWidth;
    const targetIdx = Math.round(projected / stride);
    const target = Math.max(0, Math.min(targetIdx * stride, max));
    glideTo(el, target);

    setTimeout(() => {
      drag.current.moved = false;
    }, 0);
  };

  const onClickCapture = (e: React.MouseEvent<HTMLDivElement>) => {
    if (drag.current.moved) {
      e.stopPropagation();
      e.preventDefault();
    }
  };

  const fixedGrid =
    trackUpdates && trackEl?.closest("[data-home-page], .harbor-detail-enter, [data-catalog-page]")
      ? trackUpdates
      : undefined;
  let nextColumn = 0;
  const trackPad = dockEnabled ? "pb-8 pt-14 -mb-8 -mt-14" : "py-5 -my-5 px-2 -mx-2 scroll-px-2";
  const shellRoom = hasHeader ? "" : dockEnabled ? "py-14 -my-14" : "py-5 -my-5";

  return (
    <div
      ref={shellRef}
      data-row-near={near ? "" : undefined}
      data-row-retained={retainWindow ? "" : undefined}
      className={`harbor-row-shell flex min-w-0 flex-col gap-5 ps-[9px] ${shellRoom} ${className}`}
      style={
        reservedHeight
          ? ({ "--harbor-row-height": `${reservedHeight}px` } as React.CSSProperties)
          : undefined
      }
    >
      {hasHeader && (
        <div
          className="relative z-20 flex items-baseline justify-between gap-4 pe-1"
          onPointerEnter={() => {
            if (dockEnabled) {
              dockPointerXRef.current = null;
              resetPosterDock();
            }
          }}
          onPointerMove={() => {
            if (dockEnabled) {
              dockPointerXRef.current = null;
              resetPosterDock();
            }
          }}
        >
          {title && (
            <div className="flex min-w-0 flex-col gap-1">
              <div className="flex min-w-0 items-center gap-2">
                <ShelfHeading
                  title={title}
                  className={`harbor-row-title ${titleClassName}`}
                  size={Math.round(17 * settings.rowTitleScale * titleScale)}
                  scale={settings.rowTitleScale * titleScale}
                />
                {titleExtra}
              </div>
              {headerDescription}
            </div>
          )}
          {(onViewAll || headerRight) && (
            <div className="flex shrink-0 items-center gap-3">
              {headerRight}
              {onViewAll && (
                <button
                  type="button"
                  onClick={onViewAll}
                  className={`group/va inline-flex shrink-0 items-center gap-1 text-[12.5px] font-medium transition-colors ${viewAllClassName}`}
                >
                  {t(viewAllLabel)}
                  <ChevronRight
                    size={14}
                    strokeWidth={2.2}
                    className="dir-icon transition-transform duration-200 group-hover/va:translate-x-0.5"
                  />
                </button>
              )}
            </div>
          )}
        </div>
      )}
      <div ref={containerRef} className="group/row relative min-w-0">
        {placeholder != null ? (
          placeholder
        ) : renderTrack ? (
          cellWidth ? (
            renderTrack(cellWidth, near)
          ) : (
            <div style={{ height: 340 }} />
          )
        ) : (
          <RowTrackContext.Provider value={trackEl}>
            <div
              ref={trackCb}
              data-row-shape={effShape}
              data-row-poster-cards={showsPosterCards(children) ? "" : undefined}
              onPointerDown={onPointerDown}
              onPointerMove={onPointerMove}
              onPointerUp={(event) => {
                endDrag(event);
                if (dockEnabled && event.pointerType !== "touch") schedulePosterDock(event.clientX);
              }}
              onPointerCancel={(event) => {
                endDrag(event);
                dockPointerXRef.current = null;
                resetPosterDock();
              }}
              onPointerLeave={() => {
                dockPointerXRef.current = null;
                resetPosterDock();
              }}
              onClickCapture={onClickCapture}
              onDragStart={(e) => e.preventDefault()}
              className={`harbor-row-track items-start gap-5 overflow-x-auto overflow-y-hidden ${trackPad} ${phone ? "" : "[scroll-snap-type:x_mandatory]"} [&>*]:[scroll-snap-align:start] [&::-webkit-scrollbar]:hidden [-ms-overflow-style:none] [scrollbar-width:none] [overflow-anchor:none] [overscroll-behavior-x:contain] [&_img]:select-none [&_img]:[-webkit-user-drag:none] ${
                expandingCards
                  ? "harbor-expanding-card-scope harbor-expanding-row flex flex-nowrap"
                  : "grid grid-flow-col"
              }`}
              style={
                {
                  "--row-cell-width": `${drawnWidth}px`,
                  "--card-title-scale": settings.cardTitleScale,
                  "--row-caption-height": captionHeight == null ? undefined : `${captionHeight}px`,
                  "--row-placeholder-space": knownGridWidth
                    ? (effShape === "portrait" && !settings.hidePosterTitles) ||
                      effShape === "square"
                      ? "46px"
                      : "0px"
                    : undefined,
                  "--row-placeholder-radius": knownGridWidth
                    ? `${settings.posterRadius}px`
                    : undefined,
                  "--row-poster-height": `${drawnWidth * posterHeightRatio}px`,
                  ...(expandingCards ? {} : { gridAutoColumns: `${drawnWidth}px` }),
                  transform: near ? "var(--harbor-row-track-transform, translateZ(0))" : undefined,
                  contain: expandingCards ? "style" : "layout style",
                } as React.CSSProperties
              }
            >
              {Children.map(children, (child, i) => {
                const span = isValidElement(child)
                  ? (child.props as { style?: { gridColumn?: string } }).style?.gridColumn
                  : undefined;
                const spanCount = columnSpan(span);
                const column = nextColumn;
                nextColumn += spanCount;
                const baseWidth = drawnWidth * spanCount + GAP * (spanCount - 1);
                const expanded = expandedCard?.index === i;
                const desiredExpandedWidth =
                  expanded && expandedCard ? drawnWidth * expandedCard.widthScale : undefined;
                const viewportLimit = Math.max(
                  baseWidth,
                  (observedWidthRef.current || measuredRef.current.width || baseWidth) - GAP * 2,
                );
                const expandedWidth =
                  desiredExpandedWidth === undefined
                    ? undefined
                    : Math.max(baseWidth, Math.min(desiredExpandedWidth, viewportLimit));
                return (
                  <LazyChild
                    eager={alwaysActive || (column < webOsEagerColumns && isTvBuild())}
                    active={
                      fixedGrid && knownGridWidth && cellWidth !== null
                        ? gridActive
                        : alwaysActive || near
                    }
                    measured={cellWidth !== null}
                    reserveSlot={knownGridWidth && !span}
                    trackUpdates={
                      knownGridWidth || (effShape === "portrait" && !expandingCards && !dockEnabled)
                        ? fixedGrid
                        : undefined
                    }
                    column={column}
                    columns={spanCount}
                    shownWidth={shownWidth}
                    isSkipped={isSkipped}
                    rowOnScreen={onScreenRef}
                    phone={phone}
                    shape={effShape}
                    span={span}
                    expansion={
                      expandingCards
                        ? {
                            index: i,
                            baseWidth,
                            expandedWidth,
                            expanded,
                            onExpand: expandRowCard,
                            onCollapse: collapseRowCard,
                          }
                        : undefined
                    }
                  >
                    {child}
                  </LazyChild>
                );
              })}
            </div>
          </RowTrackContext.Provider>
        )}
        {placeholder == null && (
          <>
            <EdgeArrow
              side="left"
              visible={canPrev}
              always={arrowsAlways}
              onClick={() => scroll(-1)}
            />
            <EdgeArrow
              side="right"
              visible={canNext}
              always={arrowsAlways}
              onClick={() => scroll(1)}
            />
          </>
        )}
      </div>
    </div>
  );
}

function EdgeArrow({
  side,
  visible,
  always = false,
  onClick,
}: {
  side: "left" | "right";
  visible: boolean;
  always?: boolean;
  onClick: () => void;
}) {
  const t = useT();
  const { settings } = useSettings();
  // `side` is the start or end of the row. Right-to-left, those are the other way round on screen.
  const points = checkRtl(useUiLanguage()) ? (side === "left" ? "right" : "left") : side;
  const label = t(points === "left" ? "Scroll left" : "Scroll right");
  if (settings.liquidGlass) {
    const sideClass = side === "left" ? "start-0 justify-start" : "end-0 justify-end";
    return (
      <div
        data-row-edge={side}
        className={`pointer-events-none absolute inset-y-0 z-30 flex w-14 items-center ${sideClass} ${
          always ? `transition-opacity duration-200 ${visible ? "opacity-100" : "opacity-0"}` : ""
        }`}
      >
        <ThreeLiquidGlassSurface
          radius="9999px"
          shaderRadius={0.58}
          intensity={0.9}
          interactive={false}
          alwaysActive
          style={{
            boxShadow: "inset 0 1px 0 rgba(255,255,255,0.08), inset 0 -1px 0 rgba(0,0,0,0.04)",
          }}
          className={`h-11 w-11 pointer-events-auto border border-white/[0.06] transition-opacity duration-200 ${
            visible
              ? "opacity-85 group-hover/row:opacity-100 focus-within:opacity-100"
              : "pointer-events-none opacity-0"
          }`}
          contentClassName="flex h-full w-full items-center justify-center"
        >
          <button
            type="button"
            onClick={onClick}
            aria-label={label}
            tabIndex={visible ? 0 : -1}
            data-tv-skip="true"
            className="flex h-full w-full items-center justify-center rounded-full bg-transparent text-ink outline-none"
          >
            {side === "left" ? (
              <ChevronLeft size={22} strokeWidth={2.2} className="dir-icon" />
            ) : (
              <ChevronRight size={22} strokeWidth={2.2} className="dir-icon" />
            )}
          </button>
        </ThreeLiquidGlassSurface>
      </div>
    );
  }
  const enter = points === "left" ? "-translate-x-2.5" : "translate-x-2.5";
  const chev = !visible
    ? "opacity-0"
    : always
      ? "opacity-100"
      : `opacity-0 ${enter} scale-[0.6] group-hover/edge:opacity-100 group-hover/edge:translate-x-0 group-hover/edge:scale-100 group-focus-visible/edge:opacity-100 group-focus-visible/edge:translate-x-0 group-focus-visible/edge:scale-100`;
  return (
    <div
      data-row-edge={side}
      className={`pointer-events-none absolute inset-y-0 z-30 flex w-16 -translate-y-[7%] items-center ${
        side === "left" ? "start-[-40px] justify-start" : "end-[-40px] justify-end"
      }`}
    >
      <button
        type="button"
        onClick={onClick}
        aria-label={label}
        tabIndex={visible ? 0 : -1}
        data-tv-skip="true"
        className={`group/edge grid h-full w-full place-items-center ${
          visible ? "pointer-events-auto" : "pointer-events-none"
        }`}
      >
        <span
          className={`grid place-items-center text-white drop-shadow-[0_2px_14px_rgba(0,0,0,0.95)] transition-all duration-[320ms] ease-[cubic-bezier(0.34,1.45,0.5,1)] group-active/edge:scale-90 ${chev}`}
        >
          <NavChevron dir={side} size={54} />
        </span>
      </button>
    </div>
  );
}
