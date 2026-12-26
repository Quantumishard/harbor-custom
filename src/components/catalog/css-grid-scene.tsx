import { useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { gridTracks, type GridTracks } from "@/lib/scene/css-grid";
import { SceneHome } from "@/views/home/scene-home";
import { gridSceneRows, type GridSection } from "@/views/home/scene-model";

type Props = {
  title: string;
  sections: GridSection[];
  columns: string;
  className?: string;
  gap?: string;
  rowHeight?: string;
  picture?: boolean;
  more?: () => void;
  onBackdrop?: (mounted: boolean) => void;
  children: ReactNode;
  footer?: ReactNode;
};

// Resolve one empty CSS grid at the same width as the original. No card
// elements, layout reads or CSS evaluation during navigation.
export function CssGridScene({
  title,
  sections,
  columns,
  className,
  gap,
  rowHeight,
  picture = false,
  more,
  onBackdrop,
  children,
  footer,
}: Props) {
  const probe = useRef<HTMLDivElement>(null);
  const [tracks, setTracks] = useState<GridTracks | null>();
  useLayoutEffect(() => {
    const el = probe.current;
    if (!el) return;
    // The probe is inserted while the route is still mounting. Resolve
    // its tracks after layout, without forcing a second layout on input.
    const observer = new ResizeObserver(([entry]) => {
      if (!entry?.contentRect.width) return;
      const next = gridTracks(getComputedStyle(el));
      setTracks((old) =>
        old?.columns === next?.columns &&
        old?.gap === next?.gap &&
        old?.rowGap === next?.rowGap &&
        old?.rowHeight === next?.rowHeight &&
        old !== undefined
          ? old
          : next,
      );
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [columns, className, gap, rowHeight]);
  const rows = useMemo(
    () => (tracks ? gridSceneRows(title, sections, tracks, more) : []),
    [title, sections, tracks, more],
  );
  return (
    <>
      <div className="relative h-0 w-full shrink-0" aria-hidden>
        <div
          ref={probe}
          className={className}
          style={{
            display: "grid",
            gridTemplateColumns: columns,
            gridAutoRows: rowHeight,
            gap,
            position: "absolute",
            insetInline: 0,
            width: "100%",
            visibility: "hidden",
            pointerEvents: "none",
          }}
        />
      </div>
      {tracks !== undefined && (
        <SceneHome
          catalog="grid"
          picture={picture}
          rows={rows}
          onBackdrop={onBackdrop}
          gridFooter={footer}
        >
          {children}
        </SceneHome>
      )}
    </>
  );
}
