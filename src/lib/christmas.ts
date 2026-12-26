import raw from "@/data/christmas.json";
import type { Meta } from "@/lib/cinemeta";
import type { Settings } from "@/lib/settings/types";
import type { HomeRow } from "@/views/home/home-types";
import { isChristmasSeason } from "./christmas-season";

type ChristmasItem = {
  imdb: string;
  title: string;
  year: number;
  type?: "series";
};

type ChristmasIndex = {
  builtAt: string;
  /** One title per door, in door order. Every id is also listed in a row. */
  advent: string[];
  /** Today's pick from the 25th to the 31st, in day order. Every id is also listed in a row. */
  afterChristmas: string[];
  /** The titles of the Christmas row on Home. */
  home: string[];
  rows: { id: string; items: ChristmasItem[] }[];
};

export type ChristmasRow = {
  id: string;
  /** Translation key of the row's title. */
  title: string;
  metas: Meta[];
};

const index = raw as ChristmasIndex;
const PAGE_SIZE = 40;

// The list ships with the app, so the page works without a TMDB key or an addon catalog.
function toMeta(item: ChristmasItem): Meta {
  return {
    id: item.imdb,
    type: item.type ?? "movie",
    name: item.title,
    poster: `https://images.metahub.space/poster/small/${item.imdb}/img`,
    background: `https://images.metahub.space/background/medium/${item.imdb}/img`,
    releaseInfo: String(item.year),
  };
}

export const CHRISTMAS_ROWS: readonly ChristmasRow[] = index.rows.map((row) => ({
  id: row.id,
  title: `christmas.row.${row.id}`,
  metas: row.items.map(toMeta),
}));

const byId = new Map(CHRISTMAS_ROWS.flatMap((row) => row.metas).map((meta) => [meta.id, meta]));

export const CHRISTMAS_ADVENT: readonly Meta[] = index.advent.flatMap((id) => byId.get(id) ?? []);

export const CHRISTMAS_HOME_PICKS: readonly Meta[] = index.home.flatMap((id) => byId.get(id) ?? []);

const NO_ROWS: HomeRow[] = [];
const HOME_ROWS: HomeRow[] = [
  {
    key: "christmas-picks",
    type: "movie",
    name: "Christmas Picks",
    metas: [...CHRISTMAS_HOME_PICKS],
    page: 1,
    hasMore: false,
    noDedup: true,
  },
];

export function christmasHomeRows(date: Date, banner?: Settings["christmasBanner"]): HomeRow[] {
  return isChristmasSeason(date) && banner !== "disabled" ? HOME_ROWS : NO_ROWS;
}

export const CHRISTMAS_AFTER: readonly Meta[] = index.afterChristmas.flatMap(
  (id) => byId.get(id) ?? [],
);

/** Doors open so far: one more each December day, all of them from Christmas Eve on. */
export function adventDoorsOpen(date = new Date()): number {
  return date.getMonth() === 11 ? Math.min(date.getDate(), CHRISTMAS_ADVENT.length) : 0;
}

/** Days left until Christmas Day: 24 on 1 December, 0 on the day itself, null outside 1-25 December. */
export function daysToChristmas(date = new Date()): number | null {
  return date.getMonth() === 11 && date.getDate() <= 25 ? 25 - date.getDate() : null;
}

/**
 * Splits a translated countdown around its number, so the number can be drawn large while the
 * words stay in the language's own order. Each part keeps the spaces next to the number, so the
 * caller can tell whether the language puts a space there. Null when the sentence lacks the number.
 */
export function countdownParts(text: string, count: number): [string, string] | null {
  const match = new RegExp(`(^|\\D)(${count})(?!\\d)`).exec(text);
  if (!match) return null;
  const start = match.index + match[1].length;
  return [text.slice(0, start), text.slice(start + match[2].length)];
}

/** Today's advent door, from 1 to 24, or 0 on a day that has none. */
export function todaysDoor(date = new Date()): number {
  const door = adventDoorsOpen(date);
  return door > 0 && date.getDate() === door ? door : 0;
}

/** For December: today's door while the calendar runs, then one listed title for each day after. */
export function christmasPick(date = new Date()): Meta {
  const door = todaysDoor(date);
  if (door > 0) return CHRISTMAS_ADVENT[door - 1];
  return CHRISTMAS_AFTER[Math.max(0, date.getDate() - 25) % CHRISTMAS_AFTER.length];
}

export function christmasRowPage(rowId: string, page: number): Promise<Meta[]> {
  const metas = CHRISTMAS_ROWS.find((row) => row.id === rowId)?.metas ?? [];
  const start = (page - 1) * PAGE_SIZE;
  if (start < 0 || start >= metas.length) return Promise.resolve([]);
  return Promise.resolve(metas.slice(start, start + PAGE_SIZE));
}
