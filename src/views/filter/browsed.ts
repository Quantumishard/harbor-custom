import { MOVIE_GENRES, TV_GENRES } from "@/lib/feed/tags";
import type { BrowseId, BrowseKind } from "@/lib/providers/tmdb/tmdb-brands";
import type { MetaFilter } from "@/lib/view";

export type Browsed = MetaFilter & { kind: BrowseKind; name: string };

const countryMovies = { ...MOVIE_GENRES, "TV Movie": 10770 };
const countrySeries = {
  ...TV_GENRES,
  Family: 10751,
  Kids: 10762,
  News: 10763,
  Reality: 10764,
  Soap: 10766,
  Talk: 10767,
  Western: 37,
  "War & Politics": 10768,
};

export function browseGenres(filter: Browsed) {
  const movie = filter.mediaType === "movie";
  if (filter.kind !== "country")
    return Object.entries(movie ? MOVIE_GENRES : TV_GENRES).slice(0, 12);
  const genres = movie ? countryMovies : countrySeries;
  return Object.entries(genres)
    .filter(([name]) => movie || name !== "War")
    .sort(([a], [b]) => a.localeCompare(b, "en"));
}

export function browsedId(filter: Browsed): BrowseId {
  return filter.kind === "country" ? filter.iso : filter.id;
}

export function isBrowsed(filter: MetaFilter): filter is Browsed {
  return filter.kind === "studio" || filter.kind === "network" || filter.kind === "country";
}
