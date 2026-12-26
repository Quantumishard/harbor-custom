/**
 * Lists, collections and reading progress travel as records keyed by id. `partial` marks a copy
 * that left records out to fit the section, so a missing record there is not a deleted one.
 */
export type RecordDoc<T> = { v: 1; items: Record<string, T>; partial?: true };

export type MergeItem<T> = (base: T | undefined, mine: T, theirs: T) => T;

export function parseRecordDoc<T>(raw: unknown): RecordDoc<T> | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const { items, partial } = raw as { items?: unknown; partial?: unknown };
  if (!items || typeof items !== "object" || Array.isArray(items)) return null;
  return {
    v: 1,
    items: items as Record<string, T>,
    ...(partial === true ? { partial: true as const } : {}),
  };
}

function same(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

export function mergeRecordDocs<T>(
  base: RecordDoc<T> | null,
  mine: RecordDoc<T> | null,
  theirs: RecordDoc<T>,
  mergeItem: MergeItem<T>,
): RecordDoc<T> {
  if (!mine) return theirs;
  const items: Record<string, T> = {};
  for (const id of new Set([...Object.keys(theirs.items), ...Object.keys(mine.items)])) {
    const was = base?.items[id];
    const a = mine.items[id];
    const b = theirs.items[id];
    if (a !== undefined && b !== undefined) {
      if (same(a, b) || (was !== undefined && same(a, was))) items[id] = b;
      else if (was !== undefined && same(b, was)) items[id] = a;
      else items[id] = mergeItem(was, a, b);
    } else if (a !== undefined) {
      // Deleted elsewhere, unless it was edited here since or that copy is known to be partial.
      if (was === undefined || theirs.partial || !same(a, was)) items[id] = a;
    } else if (b !== undefined) {
      if (was === undefined || mine.partial || !same(b, was)) items[id] = b;
    }
  }
  const partial = mine.partial || theirs.partial;
  return { v: 1, items, ...(partial ? { partial: true as const } : {}) };
}

/** Merges two orders of the same kind of id: additions and removals from both sides survive. */
export function mergeById<T>(
  base: T[] | undefined,
  newer: T[],
  older: T[],
  idOf: (item: T) => string,
): T[] {
  const was = new Set((base ?? []).map(idOf));
  const inNewer = new Set(newer.map(idOf));
  const inOlder = new Set(older.map(idOf));
  const kept = newer.filter((item) => inOlder.has(idOf(item)) || !was.has(idOf(item)));
  const added = older.filter((item) => !inNewer.has(idOf(item)) && !was.has(idOf(item)));
  return [...kept, ...added];
}

/** Drops the oldest records until the document fits. */
export function fitRecordDoc<T>(
  doc: RecordDoc<T>,
  maxChars: number,
  ageOf: (item: T) => number,
): RecordDoc<T> {
  let size = JSON.stringify(doc).length;
  if (size <= maxChars) return doc;
  const oldest = Object.entries(doc.items).sort((a, b) => ageOf(a[1]) - ageOf(b[1]));
  const items = { ...doc.items };
  for (const [id, item] of oldest) {
    if (size <= maxChars) break;
    size -= JSON.stringify(item).length + id.length + 4;
    delete items[id];
  }
  return { v: 1, items, partial: true };
}
