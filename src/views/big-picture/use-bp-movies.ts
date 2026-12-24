import { useMemo } from "react";
import { loadPageRows } from "@/lib/page-rows";
import { useBpCatalogPage, type BpCatalogPage } from "./use-bp-shows";

export type BpMoviesPage = BpCatalogPage & {
  runtimeTitleKeys: ReadonlySet<string>;
};

export function useBpMovies(): BpMoviesPage {
  const page = useBpCatalogPage("movies");
  const custom = useMemo(() => loadPageRows("movies"), []);

  const rows = page.rows;
  const runtimeTitleKeys = useMemo(
    () =>
      new Set(
        rows
          .filter(
            (row) =>
              row.key.startsWith("collection-") ||
              row.sourceRow != null ||
              custom.renamed[row.key] != null,
          )
          .map((row) => row.key),
      ),
    [rows, custom],
  );

  return { ...page, rows, runtimeTitleKeys };
}
