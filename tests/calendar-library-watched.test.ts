// @ts-expect-error Node test types are intentionally outside the browser-only tsconfig.
import assert from "node:assert/strict";
// @ts-expect-error Node test types are intentionally outside the browser-only tsconfig.
import { readFileSync } from "node:fs";
// @ts-expect-error Node test types are intentionally outside the browser-only tsconfig.
import test from "node:test";
import ts from "typescript";
import { localDateTimeFromIso } from "../src/lib/calendar-time.ts";
import { recentFailures } from "../src/lib/recent-failures.ts";

type CalendarRow = {
  id: string;
  name: string;
  releaseDate: string;
  releaseAtMs?: number;
  releaseTime?: string;
};

type Api = {
  fetchLibraryCalendar: (
    authKey: string,
    year: number,
    month: number,
    opts: {
      tmdbKey: string;
      includeTrakt: boolean;
      onProgress?: (items: CalendarRow[]) => void;
    },
  ) => Promise<CalendarRow[]>;
  resolveSavedCalendar: (
    candidates: Array<{
      id: string;
      type: "movie" | "series";
      name: string;
      mtime: number;
      temp: boolean;
    }>,
    year: number,
    month: number,
    opts: {
      tmdbKey: string;
      onProgress?: (items: CalendarRow[]) => void;
      signal?: AbortSignal;
      onCount?: (done: number, total: number) => void;
    },
  ) => Promise<CalendarRow[]>;
};

function load(overrides: Record<string, unknown> = {}): Api {
  const code = ts.transpileModule(
    readFileSync(new URL("../src/lib/calendar-library.ts", import.meta.url), "utf8"),
    { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } },
  ).outputText;
  const mocks: Record<string, unknown> = {
    "./cinemeta": { meta: async () => null },
    "./stremio": { library: async () => [] },
    "./watchlist": { readLocalEntries: () => [] },
    "./local-cw": { listLocalCw: () => [] },
    "./manual-watched": { manualWatchedLibraryItems: () => [] },
    "./trakt/watchlist": { fetchWatchlist: async () => [] },
    "./providers/tvmaze": { tvmazeUpcoming: async () => null },
    "./providers/tmdb/tmdb-calendar": {
      tmdbFindByImdb: async () => ({ tvId: null, movieId: null }),
      tmdbMovieRelease: async () => null,
      tmdbTvPoster: async () => null,
      tmdbTvUpcoming: async () => null,
    },
    "./providers/anizip": {
      aniZipByAnilist: async () => null,
      aniZipByKitsu: async () => null,
      aniZipByMal: async () => null,
      pickEpisodeTitle: () => null,
    },
    "./providers/anime-mapping": {
      imdbToKitsu: async () => null,
      tmdbTvToKitsu: async () => null,
      kitsuToAnilist: async () => null,
    },
    "./anilist/entry": { anilistAnimeEntry: async () => null },
    "./anilist/next-airing": { fetchAnilistAiringSchedule: async () => null },
    "./anime-tracker-entry": { resolveTrackerAnimeEntry: async () => null },
    "./providers/anime-franchise-root": { franchiseRoot: async (id: string) => id },
    "./calendar-time": { localDateTimeFromIso },
    "./recent-failures": { recentFailures },
    ...overrides,
  };
  const exports: Record<string, unknown> = {};
  new Function("require", "exports", code)((id: string) => {
    assert.ok(id in mocks, `Unexpected import ${id}`);
    return mocks[id];
  }, exports);
  return exports as Api;
}

// The library calendar drops episodes over 31 days old; behind UTC the 1st can be that old on the 31st, so fixtures avoid it.
const now = new Date();
const CURRENT_YEAR = now.getFullYear();
const CURRENT_MONTH = now.getMonth();
const monthDay = (day: number) =>
  `${CURRENT_YEAR}-${String(CURRENT_MONTH + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;

const TOUGEN_S2 = {
  titles: { en: "Tougen Anki: Nikko Kegon Falls Arc" },
  mappings: {},
  episodes: {
    "1": { episode: "1", airdate: monthDay(10) },
    "2": { episode: "2", airdate: monthDay(11) },
  },
};

test("a locally started anime reaches the library calendar without a Stremio entry", async () => {
  const api = load({
    "./local-cw": {
      listLocalCw: () => [{ id: "mal:63181", type: "series", name: "Tougen Anki", t: Date.now() }],
    },
    "./providers/anizip": {
      aniZipByAnilist: async () => null,
      aniZipByKitsu: async () => null,
      aniZipByMal: async (id: number) => (id === 63181 ? TOUGEN_S2 : null),
      pickEpisodeTitle: () => null,
    },
  });
  const out = await api.fetchLibraryCalendar("key", CURRENT_YEAR, CURRENT_MONTH, {
    tmdbKey: "",
    includeTrakt: false,
  });
  assert.equal(out.length, 2);
  assert.equal(out[0].id, "mal:63181:1:1");
  assert.equal(out[0].releaseDate, monthDay(10));
});

test("manual-watched anime also becomes a candidate", async () => {
  const api = load({
    "./manual-watched": {
      manualWatchedLibraryItems: () => [
        {
          _id: "kitsu:51018",
          type: "series",
          name: "Tougen Anki",
          _mtime: new Date().toISOString(),
        },
      ],
    },
    "./providers/anizip": {
      aniZipByAnilist: async () => null,
      aniZipByKitsu: async (id: number) => (id === 51018 ? TOUGEN_S2 : null),
      aniZipByMal: async () => null,
      pickEpisodeTitle: () => null,
    },
  });
  const out = await api.fetchLibraryCalendar("key", CURRENT_YEAR, CURRENT_MONTH, {
    tmdbKey: "",
    includeTrakt: false,
  });
  assert.equal(out.length, 2);
  assert.equal(out[0].id, "kitsu:51018:1:1");
});

test("a merged parent-season episode does not duplicate the real sequel airing", async () => {
  const api = load({
    "./stremio": {
      library: async () => [
        {
          _id: "tt33258199",
          type: "series",
          name: "A Wild Last Boss Appeared!",
          removed: false,
          temp: false,
          _mtime: new Date().toISOString(),
        },
      ],
    },
    // TMDB merges the sequel into the parent season: the same airing is reported
    // as both S1E14 and S2E03.
    "./providers/tmdb/tmdb-calendar": {
      tmdbFindByImdb: async () => ({ tvId: 280042, movieId: null }),
      tmdbTvUpcoming: async () => ({
        name: "A Wild Last Boss Appeared!",
        poster: null,
        isAnime: true,
        episodes: [
          {
            season: 1,
            number: 14,
            name: "Episode 14",
            airDate: "2026-10-10",
            image: null,
            overview: "",
            voteAverage: 0,
          },
          {
            season: 2,
            number: 3,
            name: "Episode 3",
            airDate: "2026-10-10",
            image: null,
            overview: "",
            voteAverage: 0,
          },
        ],
      }),
      tmdbMovieRelease: async () => null,
      tmdbTvPoster: async () => null,
    },
  });
  const out = await api.fetchLibraryCalendar("key", 2026, 9, { tmdbKey: "k", includeTrakt: false });
  assert.equal(out.length, 1, "the merged S1 label must not survive");
  assert.match(out[0].name, /S02E03/);
});

test("a catalog row in the same franchise as an anime row is dropped", async () => {
  const api = load({
    "./local-cw": {
      listLocalCw: () => [
        {
          id: "kitsu:49444",
          type: "series",
          name: "Bleach: Thousand-Year Blood War - The Calamity",
          t: Date.now(),
        },
        { id: "tmdb:tv:30984", type: "series", name: "Bleach", t: Date.now() },
      ],
    },
    "./providers/anime-franchise-root": { franchiseRoot: async () => "kitsu:244" },
    "./providers/anime-mapping": {
      imdbToKitsu: async () => null,
      tmdbTvToKitsu: async (id: number) => (id === 30984 ? 244 : null),
      kitsuToAnilist: async () => null,
    },
    "./providers/anizip": {
      aniZipByAnilist: async () => null,
      aniZipByKitsu: async (id: number) =>
        id === 49444
          ? {
              titles: { en: "Bleach: Thousand-Year Blood War - The Calamity" },
              mappings: {},
              episodes: {
                "9": { episode: "9", seasonNumber: 17, episodeNumber: 49, airdate: monthDay(10) },
              },
            }
          : null,
      aniZipByMal: async () => null,
      pickEpisodeTitle: () => null,
    },
    "./providers/tmdb/tmdb-calendar": {
      tmdbFindByImdb: async () => ({ tvId: 30984, movieId: null }),
      tmdbTvUpcoming: async () => ({
        name: "Bleach",
        poster: null,
        isAnime: true,
        episodes: [
          {
            season: 2,
            number: 49,
            name: "THE BLADE",
            airDate: monthDay(11),
            image: null,
            overview: "",
            voteAverage: 0,
          },
        ],
      }),
      tmdbMovieRelease: async () => null,
      tmdbTvPoster: async () => null,
    },
  });
  const out = await api.fetchLibraryCalendar("key", CURRENT_YEAR, CURRENT_MONTH, {
    tmdbKey: "k",
    includeTrakt: false,
  });
  assert.equal(out.length, 1, "the catalog duplicate must be dropped");
  assert.equal(out[0].releaseDate, monthDay(10));
  assert.match(out[0].name, /S17E49/);
});

test("duplicate detection skips movies and resolves catalog series roots concurrently", async () => {
  let active = 0;
  let maxActive = 0;
  let imdbAnimeLookups = 0;
  const tvLookups: number[] = [];
  const api = load({
    "./local-cw": {
      listLocalCw: () => [
        { id: "kitsu:1", type: "series", name: "Anime", t: 10 },
        ...Array.from({ length: 7 }, (_, i) => ({
          id: `tmdb:tv:${100 + i}`,
          type: "series",
          name: `Catalog ${i}`,
          t: 9 - i,
        })),
        { id: "tt9999999", type: "movie", name: "Movie", t: 1 },
      ],
    },
    "./providers/anime-franchise-root": {
      franchiseRoot: async (id: string) => (id === "kitsu:1" ? "root:anime" : id),
    },
    "./providers/anime-mapping": {
      imdbToKitsu: async () => {
        imdbAnimeLookups++;
        return null;
      },
      tmdbTvToKitsu: async (id: number) => {
        tvLookups.push(id);
        active++;
        maxActive = Math.max(maxActive, active);
        await new Promise((resolve) => setTimeout(resolve, 10));
        active--;
        return id === 100 ? 1 : id + 1000;
      },
    },
  });

  await api.fetchLibraryCalendar("key", 2026, 9, { tmdbKey: "", includeTrakt: false });
  assert.equal(imdbAnimeLookups, 0, "movies must not enter anime-root duplicate resolution");
  assert.deepEqual(
    tvLookups.sort((a, b) => a - b),
    [100, 101, 102, 103, 104, 105, 106],
  );
  assert.ok(maxActive > 1, "catalog series roots should resolve concurrently");
  assert.ok(maxActive <= 6, "root lookup concurrency should stay bounded");
});

test("series and movie enrichment start in parallel", async () => {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  let seriesStarted!: () => void;
  let movieStarted!: () => void;
  const seriesStart = new Promise<void>((resolve) => {
    seriesStarted = resolve;
  });
  const movieStart = new Promise<void>((resolve) => {
    movieStarted = resolve;
  });
  const api = load({
    "./cinemeta": {
      meta: async (type: string) => {
        if (type === "series") {
          seriesStarted();
          await gate;
          return {
            name: "Series",
            genres: [],
            videos: [{ season: 1, episode: 1, released: monthDay(10), name: "Episode" }],
          };
        }
        movieStarted();
        await gate;
        return {
          id: "tt200",
          name: "Movie",
          releaseDate: monthDay(11),
          genres: [],
          description: "",
          imdbRating: "0",
        };
      },
    },
  });

  const pending = api.resolveSavedCalendar(
    [
      { id: "tt100", type: "series", name: "Series", mtime: 2, temp: false },
      { id: "tt200", type: "movie", name: "Movie", mtime: 1, temp: false },
    ],
    CURRENT_YEAR,
    CURRENT_MONTH,
    { tmdbKey: "" },
  );
  await Promise.all([seriesStart, movieStart]);
  release();
  const rows = await pending;
  assert.equal(rows.length, 2);
});

test("library resolution publishes partial rows before the slowest batch finishes", async () => {
  let releaseMovie!: () => void;
  const movieGate = new Promise<void>((resolve) => {
    releaseMovie = resolve;
  });
  let finished = false;
  let progressResolve!: (rows: CalendarRow[]) => void;
  const firstProgress = new Promise<CalendarRow[]>((resolve) => {
    progressResolve = resolve;
  });
  const api = load({
    "./cinemeta": {
      meta: async (type: string) => {
        if (type === "series") {
          return {
            name: "Series",
            genres: [],
            videos: [{ season: 1, episode: 1, released: monthDay(10), name: "Episode" }],
          };
        }
        await movieGate;
        return {
          id: "tt400",
          name: "Movie",
          releaseDate: monthDay(11),
          genres: [],
          description: "",
          imdbRating: "0",
        };
      },
    },
  });

  const pending = api
    .resolveSavedCalendar(
      [
        { id: "tt300", type: "series", name: "Series", mtime: 2, temp: false },
        { id: "tt400", type: "movie", name: "Movie", mtime: 1, temp: false },
      ],
      CURRENT_YEAR,
      CURRENT_MONTH,
      {
        tmdbKey: "",
        onProgress: (rows) => {
          if (rows.length > 0) progressResolve(rows);
        },
      },
    )
    .finally(() => {
      finished = true;
    });

  const partial = await firstProgress;
  assert.equal(finished, false, "partial rows should arrive while slower work is still pending");
  assert.ok(partial.some((row) => row.id === "tt300:1:1"));
  releaseMovie();
  const final = await pending;
  assert.equal(final.length, 2);
});

test("leaving the calendar stops subsequent lookup batches", async () => {
  const api = load();
  const controller = new AbortController();
  const candidates = Array.from({ length: 24 }, (_, i) => ({
    id: "tt" + (510 + i),
    type: "series" as const,
    name: "Test",
    mtime: i,
    temp: false,
  }));
  let resolved = 0;
  await assert.rejects(
    api.resolveSavedCalendar(candidates, CURRENT_YEAR, CURRENT_MONTH, {
      tmdbKey: "",
      signal: controller.signal,
      onCount: (done) => {
        resolved = done;
      },
      onProgress: () => controller.abort(),
    }),
    { name: "AbortError" },
  );
  assert.ok(resolved > 0 && resolved < candidates.length);
});

test("library resolution counts every saved title it checks", async () => {
  const api = load();
  const counts: Array<[number, number]> = [];
  await api.resolveSavedCalendar(
    [
      { id: "tt500", type: "series", name: "Series", mtime: 3, temp: false },
      { id: "tt501", type: "series", name: "Other series", mtime: 2, temp: false },
      { id: "tt502", type: "movie", name: "Movie", mtime: 1, temp: false },
    ],
    CURRENT_YEAR,
    CURRENT_MONTH,
    { tmdbKey: "", onCount: (done, total) => counts.push([done, total]) },
  );
  assert.deepEqual(counts[0], [0, 3]);
  assert.deepEqual(
    counts.map(([done]) => done),
    [0, 1, 2, 3],
  );
  assert.ok(counts.every(([, total]) => total === 3));
});

test("library anime dates follow the exact second-season AniList schedule", async () => {
  // Provider IDs and dates are synthetic fixtures, not live release metadata.
  const correctAt = Math.floor(Date.now() / 1000) * 1000 + 864e5;
  const releaseDay = new Date(correctAt);
  const api = load({
    "./providers/anizip": {
      aniZipByAnilist: async () => null,
      aniZipByKitsu: async () => null,
      aniZipByMal: async () => ({
        titles: { en: "A Wild Last Boss Appeared! Season 2" },
        episodes: {
          "9": {
            seasonNumber: 1,
            episodeNumber: 9,
            airDateUtc: new Date(correctAt + 7 * 864e5).toISOString(),
          },
        },
      }),
      pickEpisodeTitle: () => null,
    },
    "./anilist/entry": { anilistAnimeEntry: async () => ({ id: 990389 }) },
    "./anilist/next-airing": { fetchAnilistAiringSchedule: async () => ({ 9: correctAt / 1000 }) },
  });
  const rows = await api.resolveSavedCalendar(
    [
      {
        id: "mal:990181",
        type: "series",
        name: "A Wild Last Boss Appeared! Season 2",
        mtime: 1,
        temp: false,
      },
    ],
    releaseDay.getFullYear(),
    releaseDay.getMonth(),
    { tmdbKey: "" },
  );
  assert.equal(rows.length, 1);
  assert.equal(rows[0].id, "mal:990181:1:9");
  assert.equal(rows[0].releaseAtMs, correctAt);
  assert.equal(rows[0].releaseDate, localDateTimeFromIso(new Date(correctAt).toISOString()).date);
});

test("catalog anime calendar uses the sequel owner and drops stale parent-season proxy", async () => {
  const correctAt = Date.parse("2026-11-21T13:30:00.000Z");
  const api = load({
    "./providers/tmdb/tmdb-calendar": {
      tmdbFindByImdb: async () => ({ tvId: 280042, movieId: null }),
      tmdbTvUpcoming: async () => ({
        name: "A Wild Last Boss Appeared!",
        poster: null,
        isAnime: true,
        episodes: [
          {
            season: 1,
            number: 21,
            name: "Old parent alias",
            airDate: "2026-11-28",
            image: null,
            overview: "",
            voteAverage: 0,
          },
          {
            season: 2,
            number: 9,
            name: "Episode 9",
            airDate: "2026-11-28",
            image: null,
            overview: "",
            voteAverage: 0,
          },
        ],
      }),
    },
    "./anime-tracker-entry": {
      resolveTrackerAnimeEntry: async (_id: string, coords: { season: number }) =>
        coords.season === 2 ? { id: "anilist:990389", episode: 9 } : null,
    },
    "./anilist/next-airing": { fetchAnilistAiringSchedule: async () => ({ 9: correctAt / 1000 }) },
  });
  const rows = await api.resolveSavedCalendar(
    [
      {
        id: "tt33258199",
        type: "series",
        name: "A Wild Last Boss Appeared!",
        mtime: 1,
        temp: false,
      },
    ],
    2026,
    10,
    { tmdbKey: "k" },
  );
  assert.equal(rows.length, 1);
  assert.equal(rows[0].id, "tt33258199:2:9");
  assert.equal(rows[0].releaseAtMs, correctAt);
});
