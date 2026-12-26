export type BookLeaf = { page: number | null; part: "full" | "left" | "right" | "blank" };

/** Two physical leaves per logical spread, even for a standalone source page. */
export function buildBookLeaves(
  groups: readonly number[][],
  wide: readonly number[],
  rtl: boolean,
): BookLeaf[] {
  const leaves: BookLeaf[] = [];
  const landscape = new Set(wide);
  for (const group of groups) {
    if (group.length === 2) {
      leaves.push({ page: group[0], part: "full" }, { page: group[1], part: "full" });
    } else if (group.length === 1 && landscape.has(group[0])) {
      leaves.push(
        { page: group[0], part: rtl ? "right" : "left" },
        { page: group[0], part: rtl ? "left" : "right" },
      );
    } else if (group.length === 1) {
      leaves.push({ page: group[0], part: "full" }, { page: null, part: "blank" });
    }
  }
  return leaves;
}

export function bookLeafForPage(leaves: readonly BookLeaf[], page: number): number {
  const index = leaves.findIndex((leaf) => leaf.page === page);
  return index < 0 ? 0 : Math.floor(index / 2) * 2;
}

export function bookPagesForLeaf(leaves: readonly BookLeaf[], leaf: number): number[] {
  const start = Math.floor(Math.max(0, leaf) / 2) * 2;
  return [
    ...new Set(leaves.slice(start, start + 2).flatMap((x) => (x.page === null ? [] : [x.page]))),
  ];
}
