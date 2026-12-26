/**
 * One shared place for the season a title's page shows and each season's resolved poster.
 *
 * The detail page, the season explorer and the player each see a different copy
 * of a title's metadata. A season poster that one of them resolves can be missing
 * from the snapshot another one holds. Every source writes here, and the Discord
 * card reads from here first, so the cover uses the selected season cover.
 */

export type SeasonPosterMap = Record<string | number, string>;

const MAX_TITLES = 200;
const posters = new Map<string, Map<number, string>>();
const shownSeasons = new Map<string, number>();
const listeners = new Set<() => void>();
let version = 0;

/** The stable key for a meta id: no season or episode suffix. */
export function posterMetaKey(id: string | undefined): string | undefined {
  if (!id) return undefined;
  const value = id.trim();
  if (!value) return undefined;
  if (/^tt\d+/.test(value)) return value.split(":")[0];
  if (/^(kitsu|mal|anilist|anidb):\d+/.test(value)) return value.split(":").slice(0, 2).join(":");
  return value;
}

function notify(): void {
  version += 1;
  for (const fn of listeners) fn();
}

function trim(map: Map<string, unknown>): void {
  while (map.size > MAX_TITLES) map.delete(map.keys().next().value!);
}

/** The season picked on a title's page. */
export function setShownSeason(metaId: string, season: number): void {
  const key = posterMetaKey(metaId);
  if (!key || shownSeasons.get(key) === season) return;
  shownSeasons.delete(key);
  shownSeasons.set(key, season);
  trim(shownSeasons);
  notify();
}

export function shownSeason(metaId: string | undefined): number | undefined {
  const key = posterMetaKey(metaId);
  return key ? shownSeasons.get(key) : undefined;
}

/**
 * Add or update season posters for one title. Missing seasons keep their old value, and
 * `fill` leaves the known ones alone too.
 */
export function registerSeasonPosters(
  metaIds: Array<string | undefined>,
  map: SeasonPosterMap | undefined | null,
  { fill = false }: { fill?: boolean } = {},
): void {
  if (!map) return;
  let changed = false;
  for (const id of metaIds) {
    const key = posterMetaKey(id);
    if (!key) continue;
    for (const [rawSeason, url] of Object.entries(map)) {
      const season = Number(rawSeason);
      if (!Number.isInteger(season) || season < 0) continue;
      if (typeof url !== "string" || !url.trim()) continue;
      let slot = posters.get(key);
      if (!slot) {
        slot = new Map();
        posters.set(key, slot);
        trim(posters);
      }
      if (slot.get(season) !== url && !(fill && slot.has(season))) {
        slot.set(season, url);
        changed = true;
      }
    }
  }
  if (changed) notify();
}

export function registerSeasonPoster(
  metaIds: Array<string | undefined>,
  season: number | null | undefined,
  url: string | null | undefined,
): void {
  if (season == null || !Number.isInteger(season) || season < 0 || !url) return;
  registerSeasonPosters(metaIds, { [season]: url });
}

/** The best known poster for one season, from the first id that has it. */
export function lookupSeasonPoster(
  metaIds: Array<string | undefined>,
  season: number | null | undefined,
): string | undefined {
  if (season == null || !Number.isInteger(season) || season < 0) return undefined;
  for (const id of metaIds) {
    const key = posterMetaKey(id);
    if (!key) continue;
    const hit = posters.get(key)?.get(season);
    if (hit) return hit;
  }
  return undefined;
}

export function subscribeSeasonPosters(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

/** Bump value for React's useSyncExternalStore. */
export function seasonPosterVersion(): number {
  return version;
}
