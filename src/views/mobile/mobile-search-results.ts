import type { Meta } from "@/lib/cinemeta";
import type { SearchResults } from "@/lib/search";
import { animeHitMeta, isMusicVideo } from "@/lib/search-top-match";

/** One of each list in turn, no title twice. */
export function interleave(...lists: Meta[][]): Meta[] {
  const out: Meta[] = [];
  const seen = new Set<string>();
  const n = Math.max(...lists.map((list) => list.length));
  for (let i = 0; i < n; i++) {
    for (const m of lists.map((list) => list[i])) {
      if (m && !seen.has(m.id)) {
        seen.add(m.id);
        out.push(m);
      }
    }
  }
  return out;
}

/**
 * The phone page is one grid without headings, so the anime stand among the films and series.
 * Music videos would fill it: they come only when nothing else was found.
 */
export function mobileResults({
  movies,
  series,
  anime,
  topMatch,
}: Pick<SearchResults, "movies" | "series" | "anime" | "topMatch">): Meta[] {
  const cards = (hits: typeof anime) => hits.flatMap((hit) => animeHitMeta(hit) ?? []);
  const others = interleave(movies, series, cards(anime.filter((hit) => !isMusicVideo(hit))));
  const found = others.length > 0 ? others : cards(anime);
  const top = topMatch?.meta;
  if (!top || [...movies, ...series].some((m) => m.id === top.id)) return found;
  return [top, ...found.filter((m) => m.id !== top.id)];
}
