import type { ReaderMode } from "./reader-types";

export type ReaderKeyAction =
  | { kind: "turn"; dir: "next" | "prev" }
  | { kind: "scroll"; axis: "x" | "y"; direction: -1 | 1 };

/** Physical arrow directions follow the strip axis; discrete turns follow the page buttons. */
export function readerKeyAction(
  key: string,
  mode: ReaderMode,
  nextLeft: boolean,
  verticalOverflow: boolean,
): ReaderKeyAction | undefined {
  const turn = (next: boolean): ReaderKeyAction => ({ kind: "turn", dir: next ? "next" : "prev" });
  const scroll = (axis: "x" | "y", direction: -1 | 1): ReaderKeyAction => ({
    kind: "scroll",
    axis,
    direction,
  });
  if (key === " ") return turn(true);
  if (key === "ArrowUp" || key === "ArrowDown") {
    const down = key === "ArrowDown";
    if (
      mode === "long" ||
      ((mode === "paged" || mode === "double" || mode === "long-h") && verticalOverflow)
    )
      return scroll("y", down ? 1 : -1);
    return turn(down);
  }
  if (key === "ArrowLeft" || key === "ArrowRight") {
    const right = key === "ArrowRight";
    if (mode === "long-h") return scroll("x", right ? 1 : -1);
    return turn(right !== nextLeft);
  }
  return undefined;
}

/** Accumulate repeated keys against the intended smooth-scroll destination,
 * rather than the intermediate scroll position. Clamp signed RTL scrollLeft. */
export function readerScrollTarget(
  position: number,
  pending: number | undefined,
  viewport: number,
  extent: number,
  axis: "x" | "y",
  rtl: boolean,
  direction: -1 | 1,
): number {
  const max = Math.max(0, extent - viewport),
    negative = axis === "x" && rtl;
  return Math.min(
    negative ? 0 : max,
    Math.max(
      negative ? -max : 0,
      (pending ?? position) + direction * Math.min(240, Math.max(64, Math.round(viewport * 0.18))),
    ),
  );
}
