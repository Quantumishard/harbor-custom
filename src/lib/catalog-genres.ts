import type { Meta } from "./cinemeta";

export function catalogGenres(meta: Meta & { genre?: string | string[] }): string[] {
  const values = [
    meta.genres,
    meta.genre,
    meta.links?.filter((link) => /^genres?$/i.test(link.category)).map((link) => link.name),
  ];
  return values
    .flatMap((value) => (Array.isArray(value) ? value : [value]))
    .filter((item): item is string => typeof item === "string")
    .flatMap((item) => item.split(/[,|]/))
    .map((item) => item.trim())
    .filter(Boolean);
}

export function genreChoices(metas: Meta[]) {
  const labels = new Map<string, string>();
  for (const genre of [
    ...metas.flatMap(catalogGenres),
    "Action",
    "Adventure",
    "Animation",
    "Comedy",
    "Crime",
    "Documentary",
    "Drama",
    "Family",
    "Fantasy",
    "History",
    "Horror",
    "Music",
    "Mystery",
    "Romance",
    "Science Fiction",
    "Thriller",
    "TV Movie",
    "War",
    "Western",
  ]) {
    labels.set(genre.toLowerCase(), genre);
  }
  return [...labels.values()].sort((a, b) => a.localeCompare(b));
}
