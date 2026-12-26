import type { SearchResults } from "./search";
import { normalizeSearchQuery } from "./search-query.ts";

export type SearchDisplayState = {
  currentResults: SearchResults | null;
  hasResults: boolean;
  /** The same without music, eBooks and sports: Big Picture has rows for the first two at most. */
  hasTitleResults: boolean;
  noResults: boolean;
  tmdbUnavailable: boolean;
};

export function getSearchDisplayState(
  results: SearchResults | null,
  query: string,
  status: "idle" | "typing" | "loading" | "done",
): SearchDisplayState {
  const normalizedQuery = normalizeSearchQuery(query);
  const currentResults =
    normalizedQuery && results && normalizeSearchQuery(results.query) === normalizedQuery
      ? results
      : null;
  const hasTitleResults = !!(
    currentResults &&
    (currentResults.topMatch ||
      currentResults.people.length ||
      currentResults.movies.length ||
      currentResults.series.length ||
      currentResults.liveTv.length ||
      currentResults.anime.length ||
      currentResults.manga.length ||
      currentResults.characters.length ||
      currentResults.addons.length ||
      currentResults.addonGroups.length)
  );
  const hasResults =
    hasTitleResults ||
    !!(
      currentResults?.music.length ||
      currentResults?.ebooks.length ||
      currentResults?.sports.length
    );
  const tmdbUnavailable = !!currentResults?.tmdbUnavailable;

  return {
    currentResults,
    hasResults,
    hasTitleResults,
    noResults: !!currentResults && status === "done" && !hasResults && !tmdbUnavailable,
    tmdbUnavailable,
  };
}
