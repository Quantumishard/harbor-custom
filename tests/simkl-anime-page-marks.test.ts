import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";
import "./_localstorage-stub.ts";
import { airedOnly } from "../src/views/detail/helpers.ts";
import { animeSeasonKey } from "../src/views/detail/anime-episodes/anime-season-key.ts";
import * as scrobbleBody from "../src/lib/simkl/scrobble-body.ts";

function load(path: string, mocks: Record<string, unknown>) {
  const code = ts.transpileModule(readFileSync(new URL(`../${path}`, import.meta.url), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const exports: any = {};
  new Function("require", "exports", code)((id: string) => {
    assert.ok(id in mocks, `Unexpected import: ${id}`);
    return mocks[id];
  }, exports);
  return exports;
}

function marks(connected = true) {
  const calls: unknown[][] = [];
  const record =
    (name: string) =>
    async (...args: unknown[]) => {
      calls.push([name, ...args]);
      return true;
    };
  const api = load("src/lib/simkl/anime-marks.ts", {
    "./history": {
      markAnimeEpisodesWatched: record("anime+"),
      unmarkAnimeEpisodesWatched: record("anime-"),
      markEpisodesWatched: record("tvdb+"),
      unmarkEpisodesWatched: record("tvdb-"),
    },
    "./scrobble-body": scrobbleBody,
    "./session": { isAuthenticated: () => connected },
  });
  return { push: api.pushSimklAnimeMarks, calls };
}

const row = (number: number, extra: Record<string, unknown> = {}) => ({
  id: number,
  number,
  seasonNumber: 1,
  airdate: "2020-01-01",
  ...extra,
});

test("anime-page marks reach Simkl in each entry's own numbering", async () => {
  const { push, calls } = marks();
  await push("kitsu:11", "kitsu:11", [row(1), row(2), row(3, { sourceMetaId: "kitsu:22" })], true);
  assert.deepEqual(calls, [
    ["anime+", { kitsu: 11 }, [1, 2]],
    ["anime+", { kitsu: 22 }, [3]],
  ]);
});

test("a scoped stream id names the entry and its episode number", async () => {
  const { push, calls } = marks();
  await push(
    "tt1",
    null,
    [row(14, { streamId: "kitsu:33:2", imdbSeason: 2, imdbEpisode: 2 })],
    false,
  );
  assert.deepEqual(calls, [["anime-", { kitsu: 33 }, [2]]]);
});

test("IMDb rows without an entry use the TVDB pair Simkl maps onto its anime entries", async () => {
  const { push, calls } = marks();
  await push(
    "tt1",
    null,
    [row(5, { imdbSeason: 2, imdbEpisode: 5 }), row(-7, { imdbSeason: 2, imdbEpisode: 6 })],
    true,
  );
  assert.deepEqual(calls, [["tvdb+", { imdb: "tt1" }, 2, [5, 6]]]);
});

test("nothing is written without a Simkl session", async () => {
  const { push, calls } = marks(false);
  await push("kitsu:11", "kitsu:11", [row(1)], true);
  assert.deepEqual(calls, []);
});

test("marking a season on the anime page sends its rows to Simkl", () => {
  const sent: unknown[][] = [];
  const { useAnimeWatchedRouting } = load(
    "src/views/detail/anime-episodes/use-anime-watched-routing.ts",
    {
      react: { useMemo: (fn: () => unknown) => fn() },
      "@/lib/manual-watched": {
        recordManualWatchedMeta: () => {},
        setManualWatchedMany: () => {},
      },
      "@/lib/anilist/sync": {},
      "@/lib/mal/sync": {},
      "@/lib/stremio-episode-watched": { syncSeriesWatchedToStremio: async () => true },
      "@/lib/simkl/anime-marks": {
        pushSimklAnimeMarks: (...args: unknown[]) => sent.push(args),
      },
      "@/lib/settings": { useSettings: () => ({ settings: {} }) },
      "@/lib/nuvio/nuvio-client": {
        getNuvioAccountId: () => null,
        isNuvioProviderActive: () => false,
      },
      "@/lib/nuvio/nuvio-sync": {},
      "@/lib/cw-dismiss": { undismissCw: () => {} },
      "../helpers": { airedOnly },
      "./anime-season-key": { animeSeasonKey },
    },
  );
  const rows = [row(1), row(2)];
  useAnimeWatchedRouting({ id: "kitsu:11", type: "series", name: "Show" }, []).markMany(rows, true);
  useAnimeWatchedRouting({ id: "tt1", type: "series", name: "Show" }, [], "kitsu:11").markMany(
    rows,
    false,
  );
  assert.deepEqual(sent, [
    ["kitsu:11", "kitsu:11", rows, true],
    ["tt1", null, rows, false],
  ]);
});
