import { useLayoutEffect, useMemo, useRef, useState } from "react";
import type { Meta } from "@/lib/cinemeta";
import type { HomeRow } from "@/views/home/home-types";

type Row = Pick<HomeRow, "key" | "metas"> & Partial<Pick<HomeRow, "page" | "hasMore" | "fetcher">>;
type Page = {
  key: string;
  fetcher: NonNullable<Row["fetcher"]>;
  first: Meta | undefined;
  base: number;
  page: number;
  extra: Meta[];
  exhausted: boolean;
};

// The catalog keeps its first page when a detail takes over the screen.
// Let the same provider restore its continuation without retaining the
// provider after its catalog is discarded. Never cache a failed first request.
const continuations = new WeakMap<NonNullable<Row["fetcher"]>, Page>();

function matches(page: Page, row: Row) {
  return (
    page.key === row.key &&
    page.first === row.metas[0] &&
    page.fetcher === row.fetcher &&
    page.base === (row.page ?? 1) &&
    row.hasMore
  );
}

function fresh(existing: Meta[], incoming: Meta[]) {
  const seen = new Set(existing.map((m) => m.id));
  return incoming.filter((m) => {
    if (seen.has(m.id)) return false;
    seen.add(m.id);
    return true;
  });
}

// The DOM scroll listener and the WebGL cursor use the same request and
// deduplication rules. Only rows which reach the lookahead need page state.
export function useBpRowPages<T extends Row>(rows: readonly T[], ranks?: ReadonlySet<string>) {
  const [pages, setPages] = useState(() => new Map<string, Page>());
  const pending = useRef(new Map<string, Page>());
  useLayoutEffect(() => {
    const live = (key: string, page: Page) =>
      rows.some((row) => row.key === key && matches(page, row));
    for (const [key, page] of pending.current)
      if (pages.get(key) === page || !live(key, page)) pending.current.delete(key);
    if (pages.size) {
      const stale = Array.from(pages).filter(([key, page]) => !live(key, page));
      if (stale.length)
        setPages((prev) => {
          const next = new Map(prev);
          for (const [key, page] of stale) if (next.get(key) === page) next.delete(key);
          return next;
        });
    }
  }, [rows, pages]);
  useLayoutEffect(
    () => () => {
      pending.current.clear();
    },
    [],
  );
  return useMemo(
    () =>
      rows.map((row): T & { onEndReached?: () => void } => {
        const { key, fetcher } = row;
        if (!fetcher || !row.hasMore || ranks?.has(key)) return row;
        const saved = pages.get(key) ?? continuations.get(fetcher);
        const prior = saved && matches(saved, row) ? saved : undefined;
        const metas = prior?.extra.length
          ? row.metas.concat(fresh(row.metas, prior.extra))
          : row.metas;
        if (prior?.exhausted) return { ...row, metas };
        const more = async () => {
          if (pending.current.has(key)) return;
          const base = row.page ?? 1;
          const next: Page = {
            base,
            first: row.metas[0],
            key,
            fetcher,
            page: (prior?.page ?? base) + 1,
            extra: prior?.extra ?? [],
            exhausted: false,
          };
          pending.current.set(key, next);
          try {
            const added = fresh(metas, await next.fetcher(next.page));
            if (added.length) next.extra = next.extra.concat(added);
            else next.exhausted = true;
          } catch {
            next.exhausted = true;
          }
          if (pending.current.get(key) !== next) return;
          if (next.extra.length) continuations.set(fetcher, next);
          setPages((prev) => new Map(prev).set(key, next));
        };
        return { ...row, metas, onEndReached: more };
      }),
    [rows, ranks, pages],
  );
}
