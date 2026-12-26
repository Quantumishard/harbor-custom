const NEEDS_TMDB_KEY = new Set([
  "special:languages",
  "special:collections",
  "special:studios",
  "special:countries",
  "special:networks",
]);

/** Whether the tiles of a row lead anywhere: the pages behind some of them only work with a key. */
export function rowCanBeOpened(key: string, tmdbKey: string): boolean {
  return !!tmdbKey || !NEEDS_TMDB_KEY.has(key);
}
