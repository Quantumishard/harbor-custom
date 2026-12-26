/** A spread is an ordered group of one or two source image indices. */
export function buildSpreads(
  count: number,
  aspects: readonly number[] = [],
  smart = true,
  cover = false,
): number[][] {
  const groups: number[][] = [];
  // Unknown or failed measurements are not evidence that an image is portrait.
  // Only pair two pages whose original dimensions have actually been measured.
  const solo = (i: number) => smart && !(aspects[i] > 0.95 && Number.isFinite(aspects[i]));
  for (let i = 0; i < count;) {
    if ((cover && i === 0) || solo(i) || i + 1 >= count || solo(i + 1)) {
      groups.push([i++]);
    } else {
      groups.push([i, i + 1]);
      i += 2;
    }
  }
  return groups;
}

export function spreadAt(groups: readonly number[][], page: number): number[] {
  return groups.find((g) => g.includes(page)) ?? [page];
}

/** Convert source indices to physical left-to-right page numbers. A wide
 * source image or a cover remains a single number, never a synthetic leaf. */
export function visibleSpreadNumbers(
  indices: readonly number[],
  rtl: boolean,
  total: number,
): number[] {
  const nums = [...new Set(indices.filter((i) => Number.isInteger(i) && i >= 0 && i < total))]
    .sort((a, b) => a - b)
    .map((i) => i + 1);
  return rtl ? nums.reverse() : nums;
}

export function adjacentSpread(
  groups: readonly number[][],
  page: number,
  dir: "next" | "prev",
): number {
  const pos = groups.findIndex((g) => g.includes(page));
  if (pos < 0) return dir === "prev" ? (groups.at(-1)?.[0] ?? -1) : page + 1;
  const target = groups[pos + (dir === "next" ? 1 : -1)];
  return target?.[0] ?? (dir === "next" ? (groups.at(-1)?.at(-1) ?? -1) + 1 : -1);
}
