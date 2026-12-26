import {
  createContext,
  memo,
  useDeferredValue,
  useEffect,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";
import { isTvBuild } from "@/lib/platform";
import { PosterScene } from "@/components/poster-scene";
import type { BpBandId } from "./use-bp-sections";

export type BpRailEntry = { key: string; band?: BpBandId; node: ReactNode; catalogCards?: boolean };

export const BpRowWindow = createContext<"ready" | "parked" | null>(null);
const WINDOW_ROWS = 6;
const RETAIN_ROWS = 2;
const MAX_RESIDENT = 2 * (WINDOW_ROWS + RETAIN_ROWS);

// Count actual catalogs, not empty slots (live, collections, hidden rows).
// The same window bounds mounted tiles and their initial artwork. Give LG
// enough runway to decode the incoming row over several remote presses.
export function bpCatalogWindow(
  entries: readonly BpRailEntry[],
  active: number,
  restore: number,
  previous?: ReadonlySet<number> | null,
) {
  const keep = new Set<number>([active, restore]);
  // When the entire feed fits the existing retention budget, reversing at
  // either end should never have to rebuild rows already prepared there.
  const catalogs = entries.flatMap((entry, i) => (entry.catalogCards ? [i] : []));
  if (catalogs.length <= MAX_RESIDENT) {
    for (const index of catalogs) keep.add(index);
    return keep;
  }
  for (const step of [-1, 1]) {
    let remaining = WINDOW_ROWS + RETAIN_ROWS;
    for (let i = active + step; i >= 0 && i < entries.length && remaining; i += step) {
      if (entries[i].catalogCards) {
        // Reversing a single step should not discard and rebuild ten posters.
        if (remaining > RETAIN_ROWS || previous?.has(i)) keep.add(i);
        remaining--;
      }
    }
  }
  return keep;
}

// One expression of the number, which is the whole point of the token. The
// non-TV half used to be a parallel clamp, which is exactly the bug class
// --bp-page-top was created to end: at a 1080 tall window --bp-bar-h resolves to
// 97.2px and --bp-page-top to 112.3px while that clamp resolved to 79.9px, so
// the page padded 17px LESS than the bar is tall and the first row sat under it.
// Android TV never caught it because both halves land on 82px at 641px of
// height. If desktop ever wants a shorter offset, redefine --bp-page-top under a
// media query in bp-tokens rather than restating it here.
export const BP_PAGE_TOP = "pt-[var(--bp-page-top)]";

const BP_RAIL_LEAD = 6;
const BP_RAIL_FILL = 4;
const BP_RAIL_FILL_MS = 220;

export function BpRail({
  railRef,
  entries,
  activeRow,
  railShift,
  restoreIndex,
  lookahead = WINDOW_ROWS,
  independentFocus = false,
}: {
  restoreIndex?: number;
  lookahead?: number;
  independentFocus?: boolean;
  railRef: RefObject<HTMLDivElement | null>;
  entries: readonly BpRailEntry[];
  activeRow: number;
  railShift: number;
}) {
  // Keep the tracks for scroll position and paging, but drop distant cards.
  const nativeScroll = isTvBuild();
  const demand = restoreIndex !== undefined;
  // Keep the slide urgent. Mounting the next batch of posters can yield
  // to another remote press unless the ring has outrun its neighbours.
  const deferredRow = useDeferredValue(demand ? activeRow : 0);
  const center = Math.abs(deferredRow - activeRow) <= 1 ? deferredRow : activeRow;
  const lastWindow = useRef<Set<number> | null>(null);
  const nearby = demand ? bpCatalogWindow(entries, center, restoreIndex, lastWindow.current) : null;
  useEffect(() => {
    lastWindow.current = nearby;
  }, [nearby]);
  const lastPrepared = nearby ? Math.max(...nearby) : -1;
  const start = demand ? Math.max(lookahead - 2, restoreIndex + 1) : BP_RAIL_LEAD;
  const [reach, setReach] = useState(start);
  const reachRef = useRef(start);
  const totalRef = useRef(entries.length);
  totalRef.current = entries.length;

  useEffect(() => {
    if (demand) {
      const rail = railRef.current;
      if (!rail || reach >= entries.length - 1) return;
      // Hidden services, live and empty catalogs can leave gaps in the rail.
      // Count real destinations so a run of empty rows cannot trap Down.
      let ahead = 0;
      for (let i = activeRow + 1; i <= reach; i++) {
        if (rail.children[i]?.querySelector("[data-bp-focusable]") && ++ahead >= lookahead) break;
      }
      if (ahead >= lookahead && reach >= lastPrepared) return;
      const timer = window.setTimeout(
        () => setReach((r) => Math.max(start, r + 1)),
        ahead >= lookahead ? 320 : ahead ? 160 : 0,
      );
      return () => window.clearTimeout(timer);
    }
    if (reachRef.current < activeRow + BP_RAIL_LEAD) reachRef.current = activeRow + BP_RAIL_LEAD;
    setReach((r) => (r < reachRef.current ? reachRef.current : r));
  }, [activeRow, demand, reach, start, entries.length, railRef, lastPrepared, lookahead]);

  useEffect(() => {
    if (demand) return;
    let id = 0;
    const step = () => {
      if (reachRef.current >= totalRef.current) return;
      reachRef.current += BP_RAIL_FILL;
      setReach(reachRef.current);
      id = window.setTimeout(step, BP_RAIL_FILL_MS);
    };
    id = window.setTimeout(step, BP_RAIL_FILL_MS);
    return () => window.clearTimeout(id);
  }, [entries.length, demand]);

  const mounted = demand
    ? Math.max(start, reach, center + 1)
    : Math.max(reach, activeRow + BP_RAIL_LEAD);
  const resident =
    independentFocus &&
    nativeScroll &&
    nearby &&
    reach >= entries.length - 1 &&
    entries.every((entry, index) => !entry.catalogCards || nearby.has(index));

  return (
    <div
      data-bp-viewport={nativeScroll || undefined}
      className="relative min-h-0 flex-1 overflow-hidden"
    >
      {nativeScroll && <PosterScene />}
      <div
        ref={railRef}
        data-bp-scroll-y
        data-bp-windowed={demand || undefined}
        data-bp-resident={resident || undefined}
        className="absolute inset-x-0 top-0 flex flex-col gap-[var(--bp-row-gap)] transition-transform duration-[240ms] ease-[var(--bp-ease)] will-change-transform motion-reduce:transition-none"
        style={nativeScroll ? undefined : { transform: `translate3d(0, ${-railShift}px, 0)` }}
      >
        {entries.map((entry, i) => (
          <BpRailRow
            key={entry.key}
            index={i}
            // The native viewport already clips past rows. Changing pointer
            // events here would restyle every descendant on each press.
            above={!nativeScroll && i < activeRow}
            windowState={nearby && entry.catalogCards ? (nearby.has(i) ? "ready" : "parked") : null}
            band={entry.band}
            lead={i > 0 && entries[i - 1].band !== entry.band}
          >
            {i <= mounted ? entry.node : null}
          </BpRailRow>
        ))}
      </div>
    </div>
  );
}

const BpRailRow = memo(function BpRailRow({
  index,
  above,
  windowState,
  band,
  lead,
  children,
}: {
  index: number;
  above: boolean;
  windowState: "ready" | "parked" | null;
  band?: BpBandId;
  lead: boolean;
  children: ReactNode;
}) {
  return (
    // Faded, never hidden: rows above the active one stay reachable by Up, and
    // aria-hidden or visibility would make the engine focus something it cannot.
    <div
      data-bp-rail-row={index}
      data-bp-band={band}
      data-bp-band-lead={lead ? "true" : undefined}
      className={`ease-[var(--bp-ease)] empty:hidden motion-reduce:transition-none ${
        lead ? "mt-[clamp(10px,1.4vh,24px)] " : ""
      }${
        above
          ? "pointer-events-none opacity-0 transition-opacity duration-[var(--bp-dur-fast)]"
          : "opacity-100 transition-opacity duration-[var(--bp-dur)]"
      }`}
    >
      <BpRowWindow.Provider value={windowState}>{children}</BpRowWindow.Provider>
    </div>
  );
});
