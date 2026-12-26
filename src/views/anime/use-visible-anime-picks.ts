import { useEffect, useMemo, useState } from "react";
import { animeFilter, enrichAnimeCountry, type AnimeFilterOpts } from "@/lib/anime-filter";
import type { Meta } from "@/lib/cinemeta";

/** `ended`: no more picks come, so that the hosted titles may stand in for an empty row. */
export function useVisibleAnimePicks(
  raw: Meta[],
  hero: Meta[],
  hosted: Meta[] | null,
  filters: AnimeFilterOpts,
  ended = true,
) {
  const [enriched, setEnriched] = useState<{ source: Meta[]; items: Meta[] } | null>(null);
  useEffect(() => {
    if (!raw.length) return;
    let cancelled = false;
    void enrichAnimeCountry(raw).then((items) => {
      // The common cache hit returns the original list. Replacing it even
      // once forces the billboard and every deduplicated shelf to update.
      if (!cancelled && items !== raw) setEnriched({ source: raw, items });
    });
    return () => {
      cancelled = true;
    };
  }, [raw]);

  // Cached countries belong to the exact recommendation set that supplied
  // the IDs. A refresh must display the new titles while its lookup runs.
  const base = enriched?.source === raw ? enriched.items : raw;
  return useMemo(() => {
    const keep = animeFilter(filters);
    const filtered = base.filter(keep);
    if (filtered.length || !ended || !hosted?.length)
      return filtered.length === base.length ? base : filtered;
    const billboard = new Set(hero.map((m) => m.id));
    return hosted.filter((m) => !billboard.has(m.id) && keep(m)).slice(0, 20);
  }, [base, filters, hero, hosted, ended]);
}
