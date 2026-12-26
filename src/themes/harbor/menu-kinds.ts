// The kinds of places, only to know where a gap goes. Order, names and hiding are the menu's own.
const KINDS: readonly (readonly string[])[] = [
  ["home", "discover", "catalogs"],
  ["movies", "shows", "kids", "anime", "live", "sports", "vod"],
  ["plugins", "manga", "ebook", "music", "games"],
  ["calendar", "library", "collections", "downloads", "addons"],
];

/**
 * The shown places that open a new kind and get a gap above them, never the first place.
 * None once the user ordered the places: their order says nothing about kinds.
 */
export function menuKindStarts(ids: readonly string[], ownOrder: boolean): ReadonlySet<string> {
  const starts = new Set<string>();
  if (ownOrder) return starts;
  let current = -1;
  for (const id of ids) {
    const kind = KINDS.findIndex((places) => places.includes(id));
    if (kind < 0 || kind === current) continue;
    if (current >= 0) starts.add(id);
    current = kind;
  }
  return starts;
}
