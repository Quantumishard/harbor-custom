// A Standard catalog occupies a sticky viewport. Short runs between
// controls use individual tracks to avoid reserving an empty screen.
export function catalogRuns<T extends { key: string; catalog?: { metas: readonly unknown[] } }>(
  entries: readonly T[],
) {
  const runs: { start: number; end: number; scope?: string }[] = [];
  let start = 0;
  while (start < entries.length) {
    if (!entries[start].catalog) {
      start++;
      continue;
    }
    let end = start;
    let ready = 0;
    while (end < entries.length && entries[end].catalog) {
      if (entries[end].catalog!.metas.length) ready++;
      end++;
    }
    if (ready && (end === entries.length || ready >= 4)) {
      // Keep the first surface mounted when a later shelf fails. Later
      // groups are anchored to the intervening control, not a page index.
      runs.push({ start, end, scope: runs.length ? entries[start - 1].key : undefined });
    }
    start = end;
  }
  return runs;
}
