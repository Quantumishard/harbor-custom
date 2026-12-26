import assert from "node:assert/strict";
import test from "node:test";
import { evaluateModule, quietImports } from "./helpers/module-dom.ts";
import { LATER, cacheParts, flaky } from "./helpers/flaky-service.ts";

const NOW = Date.UTC(2026, 9, 10);
const day = "2026-10-12";
const title = (id: string, type: string) => ({ id, type, name: id, mtime: 0, temp: false });
const load = (t: any, parts: Record<string, unknown>) => {
  t.mock.timers.enable({ apis: ["Date"], now: NOW });
  const { resolveSavedCalendar } = evaluateModule(
    "src/lib/calendar-library.ts",
    quietImports({
      "./calendar-time": { localDateTimeFromIso: (iso?: string) => ({ date: iso ?? "" }) },
      "./recent-failures": cacheParts["@/lib/recent-failures"],
      ...parts,
    }),
  );
  return resolveSavedCalendar;
};
const setUp = (t: any, parts: Record<string, unknown>) => {
  const resolveSavedCalendar = load(t, parts);
  return async (id: string, type: string) => {
    let unanswered = 0;
    const onUnanswered = () => (unanswered += 1);
    const items = await resolveSavedCalendar([title(id, type)], 2026, 9, {
      tmdbKey: "key",
      onUnanswered,
    });
    return [items.length, unanswered];
  };
};

test("a series that no service answered for comes back a minute later", async (t) => {
  const videos = [{ season: 1, episode: 1, released: day }];
  const cinemeta = flaky(null, { name: "Show", videos });
  const look = setUp(t, {
    "./cinemeta": { meta: cinemeta.fetch },
    "./providers/tmdb/tmdb-calendar": { tmdbFindByImdb: async () => ({ tvId: null }) },
  });
  assert.deepEqual(await look("tt1", "series"), [0, 1]);
  assert.deepEqual(await look("tt1", "series"), [0, 1]);
  assert.equal(cinemeta.asked.length, 1, "not again within the minute");
  t.mock.timers.tick(LATER);
  assert.deepEqual(await look("tt1", "series"), [1, 0]);
});

test("a film TMDB did not answer for comes back a minute later", async (t) => {
  const tmdb = flaky(null, { name: "Film", releaseDate: day });
  const look = setUp(t, { "./providers/tmdb/tmdb-calendar": { tmdbMovieRelease: tmdb.fetch } });
  assert.deepEqual(await look("tmdb:movie:5", "movie"), [0, 1]);
  assert.deepEqual(await look("tmdb:movie:5", "movie"), [0, 1]);
  assert.equal(tmdb.asked.length, 1, "not again within the minute");
  t.mock.timers.tick(LATER);
  assert.deepEqual(await look("tmdb:movie:5", "movie"), [1, 0]);
});

const list = (type: string, ids: string[]) => ids.map((id) => title(id, type));
const ids = (make: (i: number) => string) => Array.from({ length: 80 }, (_, i) => make(i + 1));

test("a large library does not ask a dead TMDB for every title", async (t) => {
  let up = false;
  let asked = 0;
  const answer = (value: object) => async (_key: string, id: number) => {
    asked += 1;
    return up ? { ...value, name: `Title ${id}` } : null;
  };
  const episodes = [{ season: 1, number: 1, name: "", airDate: day }];
  const resolve = load(t, {
    "./providers/tmdb/tmdb-calendar": {
      tmdbMovieRelease: answer({ releaseDate: day }),
      tmdbTvUpcoming: answer({ episodes }),
    },
  });
  const all = [
    ...list(
      "movie",
      ids((i) => `tmdb:movie:${i}`),
    ),
    ...list(
      "series",
      ids((i) => `tmdb:tv:${i}`),
    ),
  ];
  const look = async () => {
    let unanswered = 0;
    const onUnanswered = () => (unanswered += 1);
    const items = await resolve(all, 2026, 9, { tmdbKey: "key", onUnanswered });
    return [items.length, unanswered];
  };
  assert.deepEqual(await look(), [0, 160], "each title counts as missing");
  assert.ok(asked <= 12, `${asked} questions, 12 at once`);
  up = true;
  t.mock.timers.tick(LATER);
  assert.deepEqual(await look(), [160, 0]);
});

test("of a show that is in the library twice the upper one is shown", async (t) => {
  const videos = [{ season: 1, episode: 1, released: day }];
  const resolve = load(t, {
    "./cinemeta": { meta: async (_type: string, id: string) => ({ name: id.slice(0, 3), videos }) },
  });
  const shown: string[][] = [];
  const onProgress = (items: { id: string }[]) => shown.push(items.map((item) => item.id));
  const all = list("series", ["tt1", "tt2a", "tt2b", "tt3", "tt4", "tt5"]);
  const items = await resolve(all, 2026, 9, { tmdbKey: "", onProgress });
  const expected = ["tt1", "tt2a", "tt3", "tt4", "tt5"].map((id) => `${id}:1:1`);
  assert.deepEqual(
    items.map((item: { id: string }) => item.id),
    expected,
  );
  assert.deepEqual(shown.at(-1), expected);
});

const HALF_AN_HOUR = 30 * 60_000;

test("the newest titles, that no service knows yet, do not make a service look dead", async (t) => {
  const videos = [{ season: 1, episode: 1, released: day }];
  const resolve = load(t, {
    "./cinemeta": {
      meta: async (_type: string, id: string) => (id > "tt106" ? { name: id, videos } : null),
    },
    "./providers/anizip": {
      pickEpisodeTitle: () => null,
      aniZipByKitsu: async (id: number) =>
        id > 6 ? { titles: { en: `Anime ${id}` }, episodes: { 1: { airDate: day } } } : null,
    },
    "./providers/anime-mapping": { kitsuToAnilist: async () => null },
  });
  const shows = list("series", ["tt101", "tt102", "tt103", "tt104", "tt105", "tt106", "tt107"]);
  const anime = list(
    "series",
    ids((i) => `kitsu:${i}`),
  ).slice(0, 40);
  const look = async (all: unknown[]) => (await resolve(all, 2026, 9, { tmdbKey: "" })).length;
  assert.equal(await look(shows), 1);
  assert.equal(await look([...anime, ...shows]), 35);
  t.mock.timers.tick(HALF_AN_HOUR + 1);
  assert.equal(await look([...anime, ...shows]), 35);
});

test("titles nobody knows do not keep the rest of the library out for good", async (t) => {
  const resolve = load(t, {
    "./providers/tmdb/tmdb-calendar": {
      tmdbMovieRelease: async (_key: string, id: number) =>
        id > 78 ? { name: `Film ${id}`, releaseDate: day } : null,
    },
  });
  const all = list(
    "movie",
    ids((i) => `tmdb:movie:${i}`),
  );
  let found = 0;
  for (let visit = 0; visit < 14 && !found; visit += 1) {
    found = (await resolve(all, 2026, 9, { tmdbKey: "key" })).length;
    // As far apart as the looks for new episodes: every pause is over by then.
    t.mock.timers.tick(HALF_AN_HOUR);
  }
  assert.equal(found, 2);
});

test("a TMDB that answered once is asked for the whole library", async (t) => {
  const resolve = load(t, {
    "./providers/tmdb/tmdb-calendar": {
      tmdbMovieRelease: async (_key: string, id: number) =>
        id === 1 || id > 78 ? { name: `Film ${id}`, releaseDate: day } : null,
    },
  });
  const all = list(
    "movie",
    ids((i) => `tmdb:movie:${i}`),
  );
  assert.equal((await resolve(all, 2026, 9, { tmdbKey: "key" })).length, 3);
});

test("a dead TMDB does not keep the titles away that Cinemeta knows", async (t) => {
  const videos = [{ season: 1, episode: 1, released: day }];
  const resolve = load(t, {
    "./cinemeta": {
      meta: async (_type: string, id: string) => (id > "tt40" ? { name: id, videos } : null),
    },
    "./providers/tmdb/tmdb-calendar": { tmdbFindByImdb: async () => ({ tvId: null }) },
  });
  const all = list("series", ["tt11", "tt12", "tt13", "tt14", "tt15", "tt16", "tt41", "tt42"]);
  let found = 0;
  for (let visit = 0; visit < 2 && found < 2; visit += 1)
    found = (await resolve(all, 2026, 9, { tmdbKey: "key" })).length;
  assert.equal(found, 2);
});

for (const [when, pause] of [
  ["at once", 0],
  ["much later", HALF_AN_HOUR + 1],
] as const)
  test(`a show that Cinemeta was not asked about is there from the next look on, ${when}`, async (t) => {
    const resolve = load(t, {
      "./cinemeta": {
        meta: async (_type: string, id: string) =>
          id === "tt7" ? { name: id, videos: [{ season: 1, episode: 1, released: day }] } : null,
      },
      "./providers/tmdb/tmdb-calendar": {
        tmdbFindByImdb: async (_key: string, id: string) => ({
          tvId: id === "tt7" ? null : Number(id.slice(2)),
        }),
        tmdbTvUpcoming: async (_key: string, id: number) => ({
          name: `Show ${id}`,
          episodes: [{ season: 1, number: 1, name: "", airDate: day }],
        }),
      },
    });
    // The first six that are asked about are unknown to Cinemeta, which makes it look dead.
    const all = list("series", ["tt1", "tt2", "tt3", "tt7", "tt4", "tt5", "tt6"]);
    const look = async () => (await resolve(all, 2026, 9, { tmdbKey: "key" })).length;
    assert.equal(await look(), 6);
    t.mock.timers.tick(pause);
    assert.equal(await look(), 7);
    t.mock.timers.tick(HALF_AN_HOUR + 1);
    assert.equal(await look(), 7);
  });

test("a title there is no question for does not count as missing", async (t) => {
  const aniZip = flaky({ mappings: {} });
  const resolve = load(t, { "./providers/anizip": { aniZipByKitsu: aniZip.fetch } });
  const all = [
    title("tmdb:tv:5", "series"),
    title("tmdb:movie:5", "movie"),
    title("mal:5", "movie"),
    title("kitsu:5", "series"),
  ];
  let unanswered = 0;
  const onUnanswered = () => (unanswered += 1);
  const look = () => resolve(all, 2026, 9, { tmdbKey: "", onUnanswered });
  assert.deepEqual(await look(), []);
  t.mock.timers.tick(LATER);
  await look();
  assert.equal(unanswered, 0);
  assert.equal(aniZip.asked.length, 1, "an anime without episodes is an answer");
});

test("a TMDB key that was added later is used at once", async (t) => {
  const look = load(t, {
    "./providers/tmdb/tmdb-calendar": {
      tmdbMovieRelease: async () => ({ name: "Film", releaseDate: day }),
      tmdbTvUpcoming: async () => ({
        name: "Show",
        episodes: [{ season: 1, number: 1, name: "", airDate: day }],
      }),
    },
  });
  const all = [title("tmdb:tv:5", "series"), title("tmdb:movie:5", "movie")];
  assert.equal((await look(all, 2026, 9, { tmdbKey: "" })).length, 0);
  assert.equal((await look(all, 2026, 9, { tmdbKey: "key" })).length, 2);
});

test("a film that is long out is not asked for every minute", async (t) => {
  const tmdb = flaky({ name: "Film", releaseDate: "1999-01-01" });
  const look = setUp(t, { "./providers/tmdb/tmdb-calendar": { tmdbMovieRelease: tmdb.fetch } });
  assert.deepEqual(await look("tmdb:movie:5", "movie"), [0, 0]);
  t.mock.timers.tick(LATER);
  assert.deepEqual(await look("tmdb:movie:5", "movie"), [0, 0]);
  assert.equal(tmdb.asked.length, 1);
});
