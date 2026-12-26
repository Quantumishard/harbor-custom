import { orderedRowKeys, type PageRowCustomization } from "@/lib/page-rows";

export const CATALOG_REQUEST_TIMEOUT_MS = 5_000;

export function upsertOrdered<T extends { key: string }>(
  rows: T[],
  row: T,
  order: readonly string[],
): T[] {
  const next = rows.filter((item) => item.key !== row.key);
  next.push(row);
  const rank = (key: string) => {
    const index = order.indexOf(key);
    return index < 0 ? Number.MAX_SAFE_INTEGER : index;
  };
  next.sort((a, b) => rank(a.key) - rank(b.key));
  return next;
}

const FEWEST_PER_ROW = 4;

/**
 * Top row first, in the order the person gave them: each row shows what is left over by `above` and
 * by the rows over it, up to its limit. With hardly anything left it shows its own list instead, or
 * it would go away while somebody moves or hides rows. A hidden row stays in the list, for the edit
 * mode, but takes no title from the others.
 */
export function withoutRepeats<R extends { key: string; metas: { id: string }[]; limit?: number }>(
  rows: readonly R[],
  { order, hidden }: Pick<PageRowCustomization, "order" | "hidden">,
  above: readonly { id: string }[],
): R[] {
  const shown = new Set(above.map((item) => item.id));
  const byKey = new Map(rows.map((row) => [row.key, row]));
  const kept: R[] = [];
  for (const key of orderedRowKeys([...byKey.keys()], { order })) {
    const row = byKey.get(key)!;
    const own = [...new Map(row.metas.map((item) => [item.id, item])).values()];
    const left = own.filter((item) => !shown.has(item.id));
    const metas = (left.length < FEWEST_PER_ROW ? own : left).slice(0, row.limit);
    if (metas.length < FEWEST_PER_ROW) continue;
    kept.push({ ...row, metas });
    if (!hidden.includes(key)) for (const item of metas) shown.add(item.id);
  }
  return kept;
}

export function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("Catalog request timed out")), timeoutMs);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}
