import { safeFetch as fetch } from "@/lib/safe-fetch";
import type { CalendarItem } from "@/lib/calendar";
import { SIMKL_APP_NAME, SIMKL_APP_VERSION, SIMKL_CLIENT_ID } from "./config";
import { parseSimklCalendar, type SimklCdnItem } from "./calendar-data";
export type { SimklCdnItem } from "./calendar-data";

const UA = `${SIMKL_APP_NAME}/${SIMKL_APP_VERSION}`;

function cdnUrl(path: string): string {
  return `https://data.simkl.in/calendar/v2/${path}?client_id=${SIMKL_CLIENT_ID}&app-name=${SIMKL_APP_NAME}&app-version=${SIMKL_APP_VERSION}`;
}

function pad(n: number): string {
  return String(n).padStart(2, "0");
}

function mapCdnItem(item: SimklCdnItem, type: "tv" | "movie", isAnime: boolean): CalendarItem {
  const tmdbId = item.ids?.tmdb ? String(item.ids.tmdb) : null;
  const id =
    item.ids?.imdb ??
    (tmdbId
      ? type === "movie"
        ? `tmdb:movie:${tmdbId}`
        : `tmdb:tv:${tmdbId}`
      : `simkl:${item.ids?.simkl_id}`);

  let name = item.title;
  if (type === "tv" && item.episode?.season !== undefined && item.episode?.episode !== undefined) {
    name = `${item.title} S${pad(item.episode.season)}E${pad(item.episode.episode)}`;
  }

  const poster = item.poster
    ? `https://wsrv.nl/?url=https://simkl.in/posters/${item.poster}_m.webp&q=90`
    : null;

  return {
    id,
    imdbId: item.ids?.imdb ?? null,
    type,
    name,
    poster,
    background: null,
    releaseDate: (item.date ?? "").slice(0, 10),
    isAnime,
    overview: "",
    voteAverage: item.ratings?.simkl?.rating ?? 0,
  };
}

type Catalog = "tv" | "anime" | "movie";

async function readCatalog(folder: string, catalog: Catalog): Promise<CalendarItem[]> {
  const filename = catalog === "movie" ? "movie_release.json" : `${catalog}.json`;
  const res = await fetch(cdnUrl(`${folder}${filename}`), { headers: { "User-Agent": UA } });
  // A month Simkl has no file for is an answer.
  if (res.status === 404) return [];
  if (!res.ok) throw new Error(`Simkl calendar: ${res.status}`);
  const data = parseSimklCalendar(await res.json());
  const type = catalog === "movie" ? "movie" : "tv";
  return data.map((item) => mapCdnItem(item, type, catalog === "anime"));
}

export async function fetchSimklCdnRolling(catalog: Catalog): Promise<CalendarItem[]> {
  return readCatalog("", catalog).catch(() => []);
}

export async function fetchSimklCdnArchive(
  year: number,
  month: number,
  catalog: Catalog,
): Promise<CalendarItem[]> {
  return readCatalog(`${year}/${month + 1}/`, catalog).catch(() => []);
}

export type SimklMonth = { items: CalendarItem[]; complete: boolean };
const calendarCache = new Map<string, Promise<SimklMonth>>();

/** A month that is not `complete` misses what Simkl did not answer for, and is not kept. */
export function fetchSimklCdnCalendar(year: number, month: number): Promise<SimklMonth> {
  const cacheKey = `${year}-${month}`;
  let p = calendarCache.get(cacheKey);
  if (!p) {
    const folder = `${year}/${month + 1}/`;
    p = Promise.allSettled([
      readCatalog(folder, "tv"),
      readCatalog(folder, "anime"),
      readCatalog(folder, "movie"),
    ]).then((parts) => {
      const items = parts.flatMap((part) => (part.status === "fulfilled" ? part.value : []));
      items.sort((a, b) => a.releaseDate.localeCompare(b.releaseDate));
      const complete = parts.every((part) => part.status === "fulfilled");
      if (!complete) calendarCache.delete(cacheKey);
      return { items, complete };
    });
    calendarCache.set(cacheKey, p);
  }
  return p;
}

export function clearCalendarCache() {
  calendarCache.clear();
}
