// @ts-expect-error Node test types are intentionally outside the browser-only tsconfig.
import assert from "node:assert/strict";
// @ts-expect-error Node test types are intentionally outside the browser-only tsconfig.
import test, { mock } from "node:test";
import * as React from "react";
import { withDomPage } from "./helpers/module-dom.ts";

// What an earlier start has left behind: ids, and "none" for titles and names asked for in a bad minute.
const disk = new Map<string, string>([
  ["harbor.tmdb.imdb.v1", JSON.stringify({ "tmdb:movie:101": "tt101", "tmdb:movie:102": null })],
  ["harbor.imdb.tmdb.v1", JSON.stringify({ tt103: "tmdb:movie:103", tt104: null })],
  ["harbor.tmdb.personName.v1", JSON.stringify({ "known name": 105, "lost name": null })],
]);
Object.defineProperty(globalThis, "localStorage", {
  configurable: true,
  value: {
    getItem: (key: string) => disk.get(key) ?? null,
    setItem: (key: string, value: string) => disk.set(key, value),
    removeItem: (key: string) => disk.delete(key),
  },
});
Object.assign(globalThis, { window: { setTimeout: () => 0, addEventListener: () => {} } });

// Before the imports, since the durable cache below the look-ups takes its clock when it is loaded.
mock.timers.enable({ apis: ["Date"], now: Date.UTC(2026, 11, 24) });
const MINUTE = 60_000;

type Answers = Record<string, unknown>;
/** What TMDB answers, by path. Null is a refusal, of one path or of every request. */
let tmdb: Answers | null = null;
const asked: string[] = [];
globalThis.fetch = (async (url: string) => {
  const path = new URL(url).pathname.slice("/3/".length);
  asked.push(path);
  const answer = tmdb && (path in tmdb ? tmdb[path] : {});
  return answer ? Response.json(answer) : new Response("", { status: 401 });
}) as unknown as typeof fetch;

const ids = await import("@/lib/providers/tmdb/tmdb-imdb-resolve");
const people = await import("@/lib/providers/tmdb/tmdb-people");
const companies = await import("@/lib/providers/tmdb/tmdb-companies");
const { tmdbKeywordIdByName } = await import("@/lib/providers/tmdb/tmdb-keywords");
const groups = await import("@/lib/providers/tmdb/tmdb-episode-groups");
const { tmdbDefaultPoster } = await import("@/lib/providers/tmdb/tmdb-images");
const { tmdbLiteMeta } = await import("@/lib/providers/tmdb/tmdb-lite");
const { tmdbTitleCredits } = await import("@/lib/providers/tmdb/tmdb-title-credits");
const { tmdbCriticData } = await import("@/lib/providers/tmdb/tmdb-critic");
const { useTmdbVote } = await import("@/lib/providers/tmdb/tmdb-vote");
const { watchlistImdbId } = await import("@/lib/watchlist-cloud-id");
const { setTmdbKey } = await import("@/lib/settings/tmdb-key");

type Lookup = { ask: () => Promise<any>; atFirst?: Answers; knows: Answers; gives: unknown };
const LOOKUPS: Record<string, Lookup> = {
  "a title's IMDb id": {
    ask: () => ids.tmdbImdbId("key", "tmdb:movie:1"),
    knows: { "movie/1/external_ids": { imdb_id: "tt1" } },
    gives: "tt1",
  },
  "the id the watchlist saves a title under": {
    ask: () => {
      setTmdbKey("key");
      return watchlistImdbId("tmdb:tv:1");
    },
    knows: { "tv/1/external_ids": { imdb_id: "tt1" } },
    gives: "tt1",
  },
  "a title's TMDB id": {
    ask: () => ids.tmdbIdFromImdb("key", "tt2"),
    knows: { "find/tt2": { movie_results: [{ id: 2 }] } },
    gives: "tmdb:movie:2",
  },
  "a person's name": {
    ask: () => people.tmdbPersonIdByName("key", "Some Name"),
    knows: { "search/person": { results: [{ id: 3 }] } },
    gives: 3,
  },
  "a studio's name": {
    ask: () => companies.tmdbCompanyIdByName("key", "Some Studio"),
    knows: { "search/company": { results: [{ id: 4, name: "Some Studio" }] } },
    gives: 4,
  },
  "a studio's title count": {
    ask: async () => (await companies.tmdbCompanyArt("key", 5, "movie")).count,
    atFirst: { "discover/movie": null },
    knows: { "discover/movie": { total_results: 50 } },
    gives: 50,
  },
  "a studio's logo": {
    ask: async () => (await companies.tmdbCompanyArt("key", 5, "tv")).logo?.endsWith("/5.png"),
    atFirst: { "company/5/images": null },
    knows: { "company/5/images": { logos: [{ file_path: "/5.png" }] } },
    gives: true,
  },
  "a keyword": {
    ask: () => tmdbKeywordIdByName("key", "heist"),
    knows: { "search/keyword": { results: [{ id: 6, name: "heist" }] } },
    gives: 6,
  },
  "a series' story arcs": {
    ask: () => groups.tmdbEpisodeGroups("key", 7),
    knows: { "tv/7/episode_groups": { results: [{ id: "g", name: "Arcs", type: 5 }] } },
    gives: { id: "g", name: "Arcs" },
  },
  "the episodes of the arcs": {
    ask: async () => (await groups.tmdbEpisodeGroup("key", "g")).length,
    knows: {
      "tv/episode_group/g": {
        groups: [{ id: "a", name: "Arc", episodes: [{ season_number: 1, episode_number: 1 }] }],
      },
    },
    gives: 1,
  },
  "a title's own poster": {
    ask: async () => (await tmdbDefaultPoster("key", "tmdb:movie:8"))?.endsWith("/8.jpg"),
    knows: { "movie/8/images": { posters: [{ file_path: "/8.jpg", iso_639_1: "en" }] } },
    gives: true,
  },
  "a title's name": {
    ask: async () => (await tmdbLiteMeta("key", "tmdb:movie:9"))?.name,
    knows: { "movie/9": { title: "Nine", original_title: "Nine", original_language: "en" } },
    gives: "Nine",
  },
  "a title's cast": {
    ask: async () => (await tmdbTitleCredits("key", "movie", 10))?.cast.length,
    knows: { "movie/10/credits": { cast: [{ id: 1, name: "Some Name" }], crew: [] } },
    gives: 1,
  },
  "a title's reviews": {
    ask: async () => (await tmdbCriticData("key", "tt11", "movie"))?.tagline,
    knows: { "find/tt11": { movie_results: [{ id: 11 }] }, "movie/11": { tagline: "Eleven" } },
    gives: "Eleven",
  },
};

for (const [what, { ask, atFirst = null, knows, gives }] of Object.entries(LOOKUPS)) {
  test(`${what} that TMDB would not give is there a minute later`, async () => {
    tmdb = atFirst;
    assert.notDeepEqual(await ask(), gives);
    tmdb = knows;
    mock.timers.tick(MINUTE);
    assert.deepEqual(await ask(), gives);
  });
}

test("a title without an answer is asked for once a minute at most", async () => {
  tmdb = null;
  asked.length = 0;
  for (const wait of [0, MINUTE - 1]) {
    mock.timers.tick(wait);
    assert.equal(await ids.tmdbImdbId("key", "tmdb:movie:21"), null);
    assert.equal(await ids.tmdbIdFromImdb("key", "tt21"), null);
  }
  assert.deepEqual(asked, ["movie/21/external_ids", "find/tt21"]);
});

test("a corrected key is tried at once", async () => {
  tmdb = null;
  assert.equal(await ids.tmdbImdbId("wrong key", "tmdb:movie:25"), null);
  assert.equal(await ids.tmdbIdFromImdb("wrong key", "tt25"), null);
  tmdb = {
    "movie/25/external_ids": { imdb_id: "tt25" },
    "find/tt25": { movie_results: [{ id: 25 }] },
  };
  assert.equal(await ids.tmdbImdbId("key", "tmdb:movie:25"), "tt25");
  assert.equal(await ids.tmdbIdFromImdb("key", "tt25"), "tmdb:movie:25");
});

test("what TMDB does not know is asked for once", async () => {
  tmdb = {};
  asked.length = 0;
  for (let i = 0; i < 2; i++) {
    assert.equal(await ids.tmdbImdbId("key", "tmdb:movie:22"), null);
    assert.equal(await ids.tmdbIdFromImdb("key", "tt22"), null);
    assert.equal(await people.tmdbPersonIdByName("key", "Nobody"), null);
    mock.timers.tick(MINUTE);
  }
  assert.deepEqual(asked, ["movie/22/external_ids", "find/tt22", "search/person"]);
  assert.equal(ids.tmdbImdbCached("tmdb:movie:22"), null);
  assert.equal(ids.tmdbFromImdbCached("tt22"), null);
});

test("a country, which has no logo, is asked about once", async () => {
  tmdb = { "discover/tv": { total_results: 12 } };
  asked.length = 0;
  for (let i = 0; i < 2; i++) {
    assert.equal((await companies.tmdbCompanyArt("key", "SE", "tv", "country")).count, 12);
    // Longer than the shared catalogue cache below keeps the same answer.
    mock.timers.tick(60 * MINUTE);
  }
  assert.deepEqual(asked, ["discover/tv"]);
});

test("after a restart the ids are still known, and every none is asked for again", async () => {
  tmdb = {
    "movie/102/external_ids": { imdb_id: "tt102" },
    "find/tt104": { movie_results: [{ id: 104 }] },
    "search/person": { results: [{ id: 106 }] },
  };
  asked.length = 0;
  assert.equal(await ids.tmdbImdbId("key", "tmdb:movie:101"), "tt101");
  assert.equal(await ids.tmdbIdFromImdb("key", "tt103"), "tmdb:movie:103");
  assert.equal(await people.tmdbPersonIdByName("key", "Known Name"), 105);
  assert.deepEqual(asked, []);
  assert.equal(await ids.tmdbImdbId("key", "tmdb:movie:102"), "tt102");
  assert.equal(await ids.tmdbIdFromImdb("key", "tt104"), "tmdb:movie:104");
  assert.equal(await people.tmdbPersonIdByName("key", "Lost Name"), 106);
});

/** What a hook returned in each frame, up to its answer. Undefined is what it shows until then. */
async function frames<T>(hook: () => T, run: () => Promise<void> = async () => {}) {
  const shown: T[] = [];
  await withDomPage(async ({ render, act }) => {
    await render(
      React.createElement(function Reader() {
        shown.push(hook());
        return null;
      }),
    );
    await act(run);
    for (let turn = 0; turn < 1000 && shown.at(-1) === undefined; turn++) {
      await act(() => new Promise((resolve) => setImmediate(resolve)));
    }
  });
  return shown;
}

test("a poster waits for a title's id until TMDB fails to answer, and never again", async () => {
  tmdb = null;
  const imdb = () => ids.useTmdbImdbId("tmdb:movie:23");
  const fail = async () => void (await ids.tmdbImdbId("key", "tmdb:movie:23"));
  assert.deepEqual(await frames(imdb, fail), [undefined, null]);
  const tmdbId = () => ids.useTmdbIdFromImdb("tt23");
  const failToo = async () => void (await ids.tmdbIdFromImdb("key", "tt23"));
  assert.deepEqual(await frames(tmdbId, failToo), [undefined, null]);
  mock.timers.tick(MINUTE);
  assert.deepEqual(await frames(imdb), [null]);
  assert.deepEqual(await frames(tmdbId), [null]);
});

test("TMDB's own score of a title without an answer is asked for by the next card", async () => {
  const card = () => useTmdbVote("tt24", "movie", "key");
  tmdb = null;
  assert.equal((await frames(card)).at(-1), null);
  tmdb = {
    "find/tt24": { movie_results: [{ id: 24 }] },
    "movie/24": { vote_average: 7.1, vote_count: 9 },
  };
  mock.timers.tick(MINUTE);
  assert.equal((await frames(card)).at(-1), "7.1");
});
