// Computed grid-template-columns expands repeat(auto-fill, ...) and resolves
// viewport clamps, font units, theme variables and media queries. The retained
// grid needs equal tracks. Leave asymmetric or named tracks to the DOM.
export type GridTracks = { columns: number; gap: number; rowGap: number; rowHeight?: number };

export function gridTracks(
  style: Pick<CSSStyleDeclaration, "gridTemplateColumns" | "columnGap" | "rowGap"> &
    Partial<Pick<CSSStyleDeclaration, "gridAutoRows">>,
): GridTracks | null {
  const lengths = style.gridTemplateColumns.trim().split(/\s+/);
  const pixels = (value: string) => (/^\d+(?:\.\d+)?px$/.test(value) ? parseFloat(value) : NaN);
  const width = pixels(lengths[0]);
  if (!(width > 0) || !lengths.every((value) => Math.abs(pixels(value) - width) < 1)) return null;
  const gap = pixels(style.columnGap);
  const rowGap = pixels(style.rowGap);
  if (!Number.isFinite(gap) || !Number.isFinite(rowGap)) return null;
  if (style.gridAutoRows && style.gridAutoRows !== "auto") {
    const rowHeight = pixels(style.gridAutoRows);
    if (!(rowHeight > 0)) return null;
    return { columns: lengths.length, gap, rowGap, rowHeight };
  }
  return { columns: lengths.length, gap, rowGap };
}
