import type { Meta } from "@/lib/cinemeta";
import { rankedPeople, type PeopleDept } from "@/lib/harbor-rank";
import { knownToMeta, titleToMeta } from "../people/people-utils";

export type RankedPerson = {
  name: string;
  profilePath: string | null;
  department: PeopleDept;
  titles: Meta[];
};

/**
 * The person as the ranking with the most titles that can be opened knows them. Without a TMDB key
 * the page of a title finds nothing for a TMDB id.
 */
export function rankedPerson(id: number, tmdbKey: string): RankedPerson | null {
  let best: RankedPerson | null = null;
  for (const entry of rankedPeople(id)) {
    const metas =
      "topTitles" in entry
        ? (entry.topTitles ?? []).map(titleToMeta)
        : (entry.knownFor ?? []).map(knownToMeta);
    const titles = metas.filter((meta) => (tmdbKey ? meta.id : /^tt\d/.test(meta.id)));
    if (best && titles.length <= best.titles.length) continue;
    best = {
      name: entry.name,
      profilePath: entry.profilePath,
      department: entry.department,
      titles,
    };
  }
  return best;
}
