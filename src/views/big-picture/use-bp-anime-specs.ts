import { useCallback, useEffect, useRef, useState } from "react";
import { initialAnimeRows, loadAnimeRows } from "@/views/anime/load-anime-rows";
import { sceneHomeEnabled } from "@/lib/scene/scene-page";
import { ROW_MAX_PAGES, ROW_MIN_VISIBLE, SPECS, type RowState } from "@/views/anime/anime-rows";

const MAX_ITEMS = 80;

export type BpAnimeSpecs = {
  rowsByKey: Record<string, RowState>;
  loadMore: (key: string) => void;
  readyCount: number;
  itemCount: number;
};

export function useBpAnimeSpecs(): BpAnimeSpecs {
  const [rowsByKey, setRowsByKey] = useState(() => initialAnimeRows(SPECS, sceneHomeEnabled()));
  const rowsRef = useRef(rowsByKey);
  const loadingRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    rowsRef.current = rowsByKey;
  }, [rowsByKey]);

  useEffect(
    () =>
      loadAnimeRows(
        SPECS.filter((s) => !rowsRef.current[s.key].ready),
        (incoming) => setRowsByKey((prev) => ({ ...prev, ...incoming })),
        sceneHomeEnabled() ? "scene" : "immediate",
        window,
      ),
    [],
  );

  const loadMore = useCallback((key: string) => {
    if (loadingRef.current.has(key)) return;
    const spec = SPECS.find((s) => s.key === key);
    const row = rowsRef.current[key];
    if (!spec || !row || !row.hasMore || row.page >= ROW_MAX_PAGES) return;
    if (row.metas.length >= MAX_ITEMS) return;
    loadingRef.current.add(key);
    const next = row.page + 1;
    spec
      .fetcher(next)
      .then((more) => {
        setRowsByKey((prev) => {
          const cur = prev[key];
          if (!cur) return prev;
          const ids = new Set(cur.metas.map((m) => m.id));
          const fresh = more.filter((m) => !ids.has(m.id));
          return {
            ...prev,
            [key]: {
              ...cur,
              metas: [...cur.metas, ...fresh],
              page: next,
              hasMore:
                more.length >= ROW_MIN_VISIBLE && cur.metas.length + fresh.length < MAX_ITEMS,
            },
          };
        });
      })
      .catch(() => {})
      .finally(() => {
        loadingRef.current.delete(key);
      });
  }, []);

  let readyCount = 0;
  let itemCount = 0;
  for (const s of SPECS) {
    const r = rowsByKey[s.key];
    if (!r) continue;
    if (r.ready) readyCount += 1;
    itemCount += r.metas.length;
  }

  return { rowsByKey, loadMore, readyCount, itemCount };
}
