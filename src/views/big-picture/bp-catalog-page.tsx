import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { BpRail, type BpRailEntry } from "./bp-rail";
import { useBpRail } from "./use-bp-rail";
import { useBpLayoutReflow } from "./use-bp-row-layout";

export type BpPagePhase = "nav" | "hero" | "row";

export type BpHeroState = { phase: BpPagePhase };

function bpRootAboveThePage(page: HTMLElement): HTMLElement {
  return page.closest<HTMLElement>("[data-bp-root]") ?? page;
}

function bpPhaseOf(target: Element | null): BpPagePhase | null {
  if (!target || target === document.body) return null;
  if (target.closest("[data-bp-dialog]")) return null;
  if (target.closest("[data-bp-top-bar]")) return "nav";
  if (target.closest("[data-bp-hero]")) return "hero";
  return "row";
}

export function useBpPagePhase(ref: RefObject<HTMLElement | null>): BpPagePhase {
  const [phase, setPhase] = useState<BpPagePhase>("hero");
  useEffect(() => {
    const page = ref.current;
    if (!page) return;
    const host = bpRootAboveThePage(page);
    const seeded = bpPhaseOf(document.activeElement);
    if (seeded) setPhase(seeded);
    const onFocus = (e: FocusEvent) => {
      const next = bpPhaseOf(e.target instanceof HTMLElement ? e.target : null);
      if (next) setPhase(next);
    };
    host.addEventListener("focusin", onFocus);
    return () => host.removeEventListener("focusin", onFocus);
  }, [ref]);
  return phase;
}

// Moving between rows should update the rail without rebuilding the hero
// or the catalog's entry nodes and callbacks.
export function BpCatalogRail({
  routeKey,
  signature,
  entries,
}: {
  routeKey: string;
  signature: string;
  entries: readonly BpRailEntry[];
}) {
  const { railRef, activeRow, railShift } = useBpRail(signature);
  useBpLayoutReflow({ railRef, signature, routeKey });
  return <BpRail railRef={railRef} entries={entries} activeRow={activeRow} railShift={railShift} />;
}

export function BpCatalogPage({
  routeKey,
  signature,
  entries,
  hero,
  renderRail,
  skeleton,
}: {
  routeKey: string;
  signature: string;
  entries: readonly BpRailEntry[];
  hero: (state: BpHeroState) => ReactNode;
  renderRail?: (rail: ReactNode) => ReactNode;
  skeleton?: ReactNode;
}) {
  const pageRef = useRef<HTMLDivElement | null>(null);
  const phase = useBpPagePhase(pageRef);
  const rail = <BpCatalogRail routeKey={routeKey} signature={signature} entries={entries} />;

  return (
    <div ref={pageRef} className="relative flex h-full flex-col">
      <div data-bp-hero className="relative z-20 shrink-0">
        {hero({ phase })}
      </div>
      {skeleton && entries.length === 0 ? (
        <div className="relative min-h-0 flex-1 overflow-hidden">{skeleton}</div>
      ) : renderRail ? (
        renderRail(rail)
      ) : (
        rail
      )}
    </div>
  );
}
