import { CATALOG_REQUEST_TIMEOUT_MS, withTimeout } from "./progressive-rows";
import { loadAddonCatalogPage } from "./addons";
import { CINEMETA, type Meta } from "./cinemeta";
import { addonOnlyMetadata } from "./metadata-policy";

/** How many titles the server sends at a time. */
export const CINEMETA_PAGE_SIZE = 50;

/** Like topMovies and topSeries, but fails when the server does. */
export async function loadTopCatalog(
  type: "movie" | "series",
  genre?: string,
  skip = 0,
): Promise<Meta[]> {
  if (addonOnlyMetadata()) return [];
  const extras = genre ? [{ name: "genre", value: genre }] : undefined;
  const { metas, failed } = await loadAddonCatalogPage(CINEMETA, type, "top", skip, extras);
  if (failed) throw new Error("Cinemeta catalog unavailable");
  return metas;
}

export async function loadCatalogShelves(type: "movie" | "series", genres: string[]) {
  const results = await Promise.allSettled(
    [undefined, ...genres].map((genre) =>
      withTimeout(loadTopCatalog(type, genre), CATALOG_REQUEST_TIMEOUT_MS),
    ),
  );
  const lists = results.map((result) => (result.status === "fulfilled" ? result.value : []));
  const failed =
    results.some((result) => result.status === "rejected") && !lists.some((list) => list.length);
  const [top, ...byGenre] = lists;
  return { top, byGenre, failed };
}
