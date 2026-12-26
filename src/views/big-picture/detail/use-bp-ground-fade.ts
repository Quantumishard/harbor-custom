import { useEffect, useRef, type RefObject } from "react";

// Past the hero the art has scrolled away, so the page settles onto a solid
// ground instead of leaving the backdrop showing behind the rows.
//
// Onto the node, never back into useState: this component renders the hero
// and every rail row, so a ramp in state re-rendered the whole detail tree
// once per frame for the length of every glide. Use whole percents without
// a transition so the fade tracks the glide in both directions.
export function useBpGroundFade(
  scrollRef: RefObject<HTMLDivElement | null>,
  metaId: string | undefined,
): RefObject<HTMLDivElement | null> {
  const groundRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    // Older LG Chromium drops color-mix. Keep the fade on a sibling of
    // the scroller so a fixed descendant cannot promote every clipped tile.
    const mix =
      typeof CSS !== "undefined" &&
      CSS.supports("color", "color-mix(in oklab, black, transparent)");
    let painted = -1;
    const paint = () => {
      const span = Math.max(1, el.clientHeight * 0.45);
      const next = Math.round(Math.min(1, el.scrollTop / span) * 100);
      const ground = groundRef.current;
      if (!ground || next === painted) return;
      if (!mix) {
        // Without a dedicated layer, Blink 87 rasterizes the entire page
        // on each opacity change, including the return trip to the hero.
        if (painted === -1) {
          ground.style.willChange = "opacity";
          ground.style.backgroundColor = "var(--bp-page)";
        }
        ground.style.opacity = String(next / 100);
      } else {
        ground.style.backgroundColor = `color-mix(in oklab, var(--bp-page) ${next}%, transparent)`;
      }
      painted = next;
    };
    const ro = new ResizeObserver(paint);
    // A scroll can coincide with the gallery mounting. Read scrollTop and
    // clientHeight after layout, before paint, even when the size is unchanged.
    const onScroll = () => {
      ro.unobserve(el);
      ro.observe(el);
    };
    ro.observe(el);
    el.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      el.removeEventListener("scroll", onScroll);
      ro.disconnect();
    };
  }, [scrollRef, metaId]);

  return groundRef;
}
