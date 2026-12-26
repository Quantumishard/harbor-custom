import assert from "node:assert/strict";
import test from "node:test";
import * as React from "react";
import { listPager } from "../src/lib/list-pager.ts";
import * as pageRows from "../src/lib/page-rows.ts";
import * as progressiveRows from "../src/lib/progressive-rows.ts";
import { recentFailures } from "../src/lib/recent-failures.ts";
import { useStateOf } from "../src/lib/use-state-of.ts";
import { evaluateModule, withDomPage } from "./helpers/module-dom.ts";

type Title = { id: string; type: string; name: string; background?: string };
type PageRow = {
  key: string;
  title: string;
  metas: Title[];
  fetcher?: (page: number) => Promise<Title[]>;
};

const titles = (from: number, to: number): Title[] =>
  Array.from({ length: Math.max(0, to - from + 1) }, (_, i) => ({
    id: `tt${from + i}`,
    type: "title",
    name: `Title ${from + i}`,
    background: "picture.jpg",
  }));

// What Cinemeta answers without a TMDB key: fifty titles per list, every genre list the same
// chart cut by genre. The drama list opens with the very titles the first row shows, and drama and
// action together hold all of its fifty.
const CHARTS: Record<string, Title[]> = {
  top: titles(1, 50),
  Drama: [...titles(1, 32), ...titles(101, 118)],
  Action: titles(33, 50),
  Comedy: [...titles(101, 110), ...titles(201, 240)],
};

const noop = () => {};
const nothing = () => null;
const none = () => [];

type Module = Record<string, any>;

type Guest = {
  /** Rows the person has hidden before the page opens, and the order they gave them. */
  hidden?: string[];
  order?: string[];
  /** Rows the person hides while the page is open. */
  hideLater?: string[];
  /** With a TMDB key: the lists the page then asks for. */
  specs?: { key: string; title: string; fetcher: () => Promise<Title[]> }[];
};

/** Draws a page, for a guest without a TMDB key, and answers with the rows it hands on. */
async function guestRows(
  file: string,
  pageOf: (module: Module, show: (rows: PageRow[]) => void) => React.ComponentType,
  { hidden = [], order = [], hideLater, specs }: Guest = {},
): Promise<PageRow[]> {
  let custom: pageRows.PageRowCustomization = { order, hidden, renamed: {} };
  let hide = (_keys: string[]) => {};
  let rows: PageRow[] = [];
  const addRail = (key: string, metas: Title[]) => void rows.push({ key, title: key, metas });
  const show = (next: PageRow[]) => void (rows = next);
  const chart = async (genre?: string) => CHARTS[genre ?? "top"] ?? [];
  const movieSpecs = {
    HERO_POOL_TARGET: 6,
    rotateDaily: (pool: Title[]) => pool.slice(0, 6),
    movieSpecs: () => specs,
    buildMovieHero: async () => [],
  };
  const known: Record<string, unknown> = {
    "@/lib/cinemeta": { topSeries: chart, topMovies: chart },
    "@/lib/cinemeta-catalog": {
      loadCatalogShelves: async (_: string, genres: string[]) => {
        const [top, ...byGenre] = await Promise.all([undefined, ...genres].map(chart));
        return { top, byGenre, failed: false };
      },
    },
    "@/lib/list-pager": { listPager },
    "@/lib/progressive-rows": progressiveRows,
    "@/components/catalog/catalog-rows": {
      MAX_PER_ROW: 30,
      CatalogRows: (props: { rows: PageRow[] }) => {
        show(pageRows.applyPageRows(props.rows, custom, false));
        return null;
      },
    },
    "./mobile-hero": {
      MobileHero: () => {
        rows = [];
        return null;
      },
    },
    "./mobile-rail": {
      MobileRankRail: (props: { title: string; metas: Title[] }) => {
        addRail(props.title, props.metas.slice(0, 10));
        return null;
      },
      MobileRail: (props: { title: string; metas: Title[] }) => {
        addRail(props.title, props.metas);
        return null;
      },
    },
    "@/components/row": {
      Row: nothing,
      ScrollRootContext: React.createContext<HTMLElement | null>(null),
    },
    "@/lib/settings": { useSettings: () => ({ settings: { tmdbKey: specs ? "key" : "" } }) },
    "@/lib/tmdb-page-settings": { useTmdbPageSettings: () => ({ tmdbKey: specs ? "key" : "" }) },
    "@/lib/auth": { useAuth: () => ({ authKey: null }) },
    "@/lib/profiles": {
      useProfiles: () => ({ activeProfile: null, profiles: [] }),
      anyProfileSharesStremioWith: () => false,
    },
    "@/lib/anime-hide": {
      useHideAnimeMetas: (metas: Title[]) => metas,
      useHideAnimeRows: (all: PageRow[]) => all,
    },
    "@/lib/i18n": { useT: () => (text: string) => text },
    "@/lib/view": { useScrollMemory: noop, useView: () => ({ openGrid: noop }) },
    "@/lib/page-rows": {
      ...pageRows,
      loadPageRows: () => custom,
      usePageRows: () => {
        const [now, setNow] = React.useState(custom);
        hide = (keys) => setNow((custom = { ...custom, hidden: keys }));
        return { editMode: false, custom: now, persist: noop, setEditMode: noop };
      },
    },
    "@/lib/page-collection-rows": { useCollectionRowsForPage: none },
    "./home/hooks/use-pinned-rows": { usePinnedCatalogRows: none },
    "@/views/home/hooks/use-pinned-rows": { usePinnedCatalogRows: none },
    "./home/hooks/use-cw-advance": { useCwAdvance: none },
    "@/lib/cw-dismiss": { useCwDismissVersion: () => 0, isCwDismissed: () => false },
    "@/lib/cw-order": { sortCwFinal: (items: unknown[]) => items },
    "@/lib/hover-preview/store": { publishResumeStates: noop },
    "@/lib/stremio": { ANIME_CLOUD_ID: /^$/ },
    "@/lib/local-cw": { listLocalCw: none, localCwVersion: () => 0, subscribeLocalCw: () => noop },
    "@/lib/continue-watching": { localToLibraryItem: nothing },
    "@/lib/manual-watched": {
      manualWatchedLibraryItems: none,
      manualWatchedVersion: () => 0,
      subscribeManualWatched: () => noop,
    },
    "@/lib/playback-history": { recentlyPlayed: () => new Set() },
    "@/lib/recent-failures": { recentFailures },
    "@/lib/use-state-of": { useStateOf },
    "@/lib/black-and-white": { blackAndWhitePage: async () => [] },
    "./movies/movie-specs": movieSpecs,
    "@/views/movies/movie-specs": movieSpecs,
    "./shows/hero-curation": { bucketCopy: () => ({}) },
  };
  // The rest of the page (its picture, its buttons, its cards) plays no part in the rows.
  const decoration = new Proxy({}, { get: () => nothing });
  const mocks = new Proxy(known, {
    has: (_, name) => typeof name === "string" && /^[@.]/.test(name),
    get: (all, name: string) => all[name] ?? decoration,
  });
  const Page = pageOf(evaluateModule(file, mocks), show);
  await withDomPage(async ({ render, act }) => {
    await render(<Page />);
    await act(async () => {
      for (let i = 0; i < 8; i++) await Promise.resolve();
    });
    if (hideLater) await act(() => hide(hideLater));
  });
  return rows;
}

const PAGES = {
  Shows: (guest?: Guest) => guestRows("src/views/shows.tsx", (page) => page.Shows, guest),
  Movies: (guest?: Guest) => guestRows("src/views/movies.tsx", (page) => page.Movies, guest),
  "Shows in Big Picture": (guest?: Guest) => bigPictureRows("shows", guest),
  "Movies in Big Picture": (guest?: Guest) => bigPictureRows("movies", guest),
};

function bigPictureRows(kind: string, guest?: Guest): Promise<PageRow[]> {
  const page = (module: Module, show: (rows: PageRow[]) => void) => () => {
    show(module.useBpCatalogPage(kind).rows);
    return null;
  };
  return guestRows("src/views/big-picture/use-bp-shows.ts", page, guest);
}

// The big picture above the rows of Shows and Movies shows the first six titles already.
const firstLeft = (page: string) => (page.includes("Big Picture") ? 1 : 7);

for (const [page, rowsOf] of Object.entries(PAGES)) {
  test(`${page}: a title stands in one row only, and every genre keeps its row`, async () => {
    const rows = await rowsOf();
    const byKey = new Map(rows.map((row) => [row.key, row]));
    const ids = rows.flatMap((row) => row.metas.map((m) => m.id));
    assert.equal(ids.length, new Set(ids).size, "no title comes twice");
    const first = firstLeft(page);
    assert.deepEqual(
      byKey.get("cinemeta-top")?.metas.map((m) => m.id),
      titles(first, first + 29).map((m) => m.id),
    );
    // The drama list goes on where the first row ends: with 31 and 32, or with 101.
    assert.deepEqual(
      byKey.get("cinemeta-genre-drama")?.metas.map((m) => m.id),
      [...titles(first + 30, 32), ...titles(101, 118)].map((m) => m.id),
    );
    assert.deepEqual(
      byKey.get("cinemeta-genre-comedy")?.metas.map((m) => m.id),
      titles(201, 230).map((m) => m.id),
    );
  });
}

for (const page of ["Shows", "Movies", "Movies in Big Picture"] as const) {
  test(`${page}: "See all" of a genre still leads to its whole list`, async () => {
    const drama = (await PAGES[page]()).find((row) => row.key === "cinemeta-genre-drama");
    const all = [...(await drama!.fetcher!(1)), ...(await drama!.fetcher!(2))];
    assert.deepEqual(all, CHARTS.Drama);
  });
}

for (const [page, rowsOf] of Object.entries(PAGES)) {
  test(`${page}: what a hidden row holds goes to the rows that are shown`, async () => {
    const rows = await rowsOf({ hidden: ["cinemeta-top"] });
    assert.ok(!rows.some((row) => row.key === "cinemeta-top"));
    const ids = rows.flatMap((row) => row.metas.map((m) => m.id));
    assert.equal(ids.length, new Set(ids).size, "still no title comes twice");
    const drama = rows.find((row) => row.key === "cinemeta-genre-drama");
    assert.deepEqual(
      drama?.metas.map((m) => m.id),
      [...titles(firstLeft(page), 32), ...titles(101, 118)].slice(0, 30).map((m) => m.id),
    );
  });
}

for (const [page, rowsOf] of Object.entries(PAGES)) {
  test(`${page}: a row moved to the top opens with the first titles of its list`, async () => {
    const below = ["cinemeta-top", "cinemeta-genre-drama", "cinemeta-genre-action"];
    const rows = await rowsOf({ order: ["cinemeta-genre-comedy", ...below] });
    assert.deepEqual(
      rows.map((row) => row.key),
      ["cinemeta-genre-comedy", ...below],
    );
    assert.deepEqual(rows[0].metas, CHARTS.Comedy.slice(0, 30));
    const ids = rows.flatMap((row) => row.metas.map((m) => m.id));
    assert.equal(ids.length, new Set(ids).size, "still no title comes twice");
  });

  test(`${page}: a row moved below all of its titles keeps its list and does not go away`, async () => {
    const above = ["cinemeta-genre-drama", "cinemeta-genre-action", "cinemeta-genre-comedy"];
    const rows = await rowsOf({ order: [...above, "cinemeta-top"] });
    assert.deepEqual(
      rows.map((row) => row.key),
      [...above, "cinemeta-top"],
    );
    assert.deepEqual(rows[3].metas, titles(1, 30));
  });
}

for (const [file, name, top] of [
  ["mobile-shows", "MobileShows", "Top 10 Series Today"],
  ["mobile-movies", "MobileMovies", "Top 10 Movies Today"],
]) {
  test(`${name}: a title stands in one row only, and only the ten that are shown count`, async () => {
    const rows = await guestRows(`src/views/mobile/${file}.tsx`, (module) => module[name]);
    const ids = rows.flatMap((row) => row.metas.map((m) => m.id));
    assert.equal(ids.length, new Set(ids).size, "no title comes twice");
    const row = (key: string) => rows.find((r) => r.key === key)?.metas.map((m) => m.id);
    const idsOf = (list: Title[]) => list.map((m) => m.id);
    assert.deepEqual(row(top), idsOf(titles(1, 10)));
    assert.deepEqual(row("Top Drama"), idsOf(titles(11, 28)));
    assert.deepEqual(row("Top Comedy"), idsOf([...titles(101, 110), ...titles(201, 208)]));
  });
}

for (const page of ["Shows", "Movies"] as const) {
  test(`${page}: hiding a row while the page is open gives its titles to the others`, async () => {
    const shown = async (guest: Guest) =>
      (await PAGES[page](guest)).map((row) => [row.key, row.metas]);
    const hiddenBefore = await shown({ hidden: ["cinemeta-top"] });
    assert.deepEqual(await shown({ hideLater: ["cinemeta-top"] }), hiddenBefore);
  });
}

test("Movies with a TMDB key: the ten of a hidden Top 10 stay in the other rows", async () => {
  const list = (key: string, metas: Title[]) => ({ key, title: key, fetcher: async () => metas });
  const specs = [list("trending", titles(1, 12)), list("critics-acclaim", titles(1, 20))];
  const acclaim = async (hidden: string[]) =>
    (await PAGES.Movies({ specs, hidden })).find((row) => row.key === "critics-acclaim")?.metas;
  assert.deepEqual(await acclaim([]), titles(11, 20));
  assert.deepEqual(await acclaim(["top10"]), titles(1, 20));
});

test("a row with fewer than four titles left shows its own list, a list of three is no row", () => {
  const rows = [
    { key: "a", metas: titles(1, 5) },
    { key: "b", metas: titles(1, 8) },
    { key: "c", metas: [...titles(6, 12), ...titles(12, 12)] },
    { key: "d", metas: titles(20, 22) },
  ];
  const kept = progressiveRows.withoutRepeats(rows, { order: [], hidden: [] }, titles(1, 1));
  assert.deepEqual(
    kept.map((row) => [row.key, row.metas]),
    [
      ["a", titles(2, 5)],
      ["b", titles(1, 8)],
      ["c", titles(9, 12)],
    ],
  );
});
