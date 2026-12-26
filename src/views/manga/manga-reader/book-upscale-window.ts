/** Source-page indices, not physical leaves (a wide source may occupy two). */
export function bookUpscaleWindow(visible: readonly number[], total: number): number[] {
  const current = [
    ...new Set(visible.filter((i) => Number.isInteger(i) && i >= 0 && i < total)),
  ].sort((a, b) => a - b);
  if (!current.length) return [];
  const first = current[0],
    last = current[current.length - 1];
  return [
    ...new Set([...current, last + 1, last + 2, last + 3, last + 4, first - 1, first - 2]),
  ].filter((i) => i >= 0 && i < total);
}
