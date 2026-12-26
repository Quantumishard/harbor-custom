function same(a: unknown, b: unknown): boolean {
  return a === b || JSON.stringify(a) === JSON.stringify(b);
}

/**
 * Merges two edits of one record key by key, against the version both started from. A key only
 * this device changed keeps this device's value; everything else takes the account's. Without a
 * base there is no telling who changed what, so the account wins and this device only adds keys
 * the account lacks.
 */
export function mergeRecords(
  base: Record<string, unknown> | null,
  mine: Record<string, unknown>,
  theirs: Record<string, unknown>,
): Record<string, unknown> {
  if (!base) return { ...mine, ...theirs };
  const out: Record<string, unknown> = { ...theirs };
  for (const key of new Set([...Object.keys(base), ...Object.keys(mine)])) {
    const inMine = key in mine;
    if (inMine === key in base && same(mine[key], base[key])) continue;
    if (inMine) out[key] = mine[key];
    else delete out[key];
  }
  return out;
}
