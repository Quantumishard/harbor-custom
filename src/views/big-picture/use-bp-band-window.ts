import { useState, type FocusEvent, type UIEvent } from "react";
import { isTvBuild } from "@/lib/platform";
import { readBpPosition } from "./bp-restore";

// Leave every button in the focus map, including the far end of a track.
// Mount its contents in batches ahead of both D-pad and pointer scrolling.
// Once prepared, reversing direction costs nothing.
export function useBpBandWindow({
  row,
  count,
  page,
}: {
  row: string;
  count: number;
  page: number;
}) {
  // Crossing a row remembers its first button. Only the actual return target
  // needs a deep restore. Other rows expand on focus before they scroll.
  const [end, setEnd] = useState(() =>
    !isTvBuild() || readBpPosition("discover")?.rowKey === row ? Infinity : page + 3,
  );
  if (end >= count) return { end, track: undefined };
  const extend = (first: number) => {
    const ahead = first + page;
    if (ahead + 2 >= end) setEnd((prev) => Math.max(prev, ahead + Math.ceil(page / 2) + 2));
  };
  return {
    end,
    track: {
      onFocusCapture(event: FocusEvent<HTMLDivElement>) {
        extend(Array.prototype.indexOf.call(event.currentTarget.children, event.target));
      },
      onScroll(event: UIEvent<HTMLDivElement>) {
        const track = event.currentTarget;
        if (track.clientWidth)
          extend(Math.ceil((Math.abs(track.scrollLeft) * page) / track.clientWidth));
      },
    },
  };
}
