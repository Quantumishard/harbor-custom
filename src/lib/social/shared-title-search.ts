import { metadataAddons } from "@/lib/meta-resource";
import { metadataAddonKey } from "@/lib/metadata-addons";
import { addonKeyFromSource } from "@/lib/metadata-sources";
import { createAddonSearchCatalogReader, searchAddonCatalogs } from "@/lib/search-addons";
import { searchAll, searchAnime, searchCinemeta } from "@/lib/search";
import { searchManga } from "@/lib/manga/api";
import type { Meta } from "@/lib/cinemeta";

export async function searchSharedTitles(
  query: string,
  options: { authKey: string | null; tmdbKey: string; order?: string[]; signal: AbortSignal },
) {
  const { signal } = options;
  const extras = Promise.all([
    searchAnime(query, 6, signal).catch(() => []),
    searchManga(query).catch(() => []),
  ]);
  const addons = await metadataAddons(options.authKey);
  signal.throwIfAborted();
  const byKey = new Map(addons.map((addon) => [metadataAddonKey(addon), addon]));
  const order = [
    ...new Set([
      ...(options.order ?? []),
      ...addons.map((addon) => "addon:" + metadataAddonKey(addon)),
      "cinemeta",
      ...(options.tmdbKey ? ["tmdb"] : []),
    ]),
  ];
  let titles: { movies: Meta[]; series: Meta[] } = { movies: [], series: [] };
  for (const id of order) {
    signal.throwIfAborted();
    const timeout = AbortSignal.any([signal, AbortSignal.timeout(5000)]);
    try {
      const key = addonKeyFromSource(id);
      const addon = key ? byKey.get(key) : undefined;
      if (addon)
        titles = await searchAddonCatalogs([addon], query, createAddonSearchCatalogReader(timeout));
      else if (id === "cinemeta") titles = await searchCinemeta(query, timeout);
      else if (id === "tmdb" && options.tmdbKey)
        titles = await searchAll(options.tmdbKey, query, { signal: timeout });
      else continue;
      if (titles.movies.length || titles.series.length) break;
    } catch {
      signal.throwIfAborted();
    }
  }
  const [anime, manga] = await extras;
  signal.throwIfAborted();
  return { ...titles, anime, manga };
}
