import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";
import { animeSeasonKey } from "../src/views/detail/anime-episodes/anime-season-key.ts";
import { airedOnly } from "../src/views/detail/helpers.ts";
import { spoilerMaskFor } from "../src/lib/spoilers.ts";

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

const { simklAnimeWatchedBySource } = load(
  "src/views/detail/anime-episodes/use-simkl-anime-watched.ts",
  {
    react: { useEffect() {}, useMemo() {}, useRef() {}, useState() {} },
    "@/lib/providers/anime-mapping": { kitsuToMal: async () => null },
    "@/lib/simkl/provider": { useSimkl() {} },
    "@/lib/simkl/list-status": { loadSimklWatchedMap: async () => new Map() },
    "./anime-season-key": { animeSeasonKey },
  },
);

const row = (number: number, extra: Record<string, unknown> = {}) => ({
  id: number,
  number,
  seasonNumber: 1,
  airdate: "2020-01-01",
  length: 24,
  ...extra,
});

test("Simkl anime history marks the page's rows by entry number", () => {
  const watched = new Map([["kitsu:11", new Set(["1:1", "1:2"])]]);
  const out = simklAnimeWatchedBySource(watched, [row(1), row(2), row(3)], "kitsu:11", null);
  assert.deepEqual([...out.get("")!], ["1:1", "1:2"]);
});

test("franchise rows read their own entry, a MAL alias and TVDB pairs under the IMDb id", () => {
  const watched = new Map([
    ["mal:500", new Set(["1:3"])],
    ["tt1", new Set(["2:4"])],
  ]);
  const rows = [
    row(3, { sourceMetaId: "kitsu:22" }),
    row(4, { sourceMetaId: "kitsu:22", imdbSeason: 2, imdbEpisode: 4 }),
    row(5, { sourceMetaId: "kitsu:22", imdbSeason: 2, imdbEpisode: 5 }),
  ];
  const out = simklAnimeWatchedBySource(
    watched,
    rows,
    null,
    "tt1",
    new Map([["kitsu:22", ["mal:500"]]]),
  );
  assert.deepEqual([...out.get("kitsu:22")!], ["1:3", "1:4"]);
  assert.equal(out.has(""), false);
});

test("a synthetic TVDB slot never reads the page entry's own numbering", () => {
  const watched = new Map([["kitsu:11", new Set(["1:7"])]]);
  const slot = row(-7, { number: 7, imdbSeason: 2, imdbEpisode: 7 });
  assert.equal(simklAnimeWatchedBySource(watched, [slot], "kitsu:11", null).size, 0);
});

test("the anime episode list shows rows Simkl has as watched", () => {
  const manualWatchedState = () => undefined;
  const progress = load("src/lib/episode-progress.ts", {
    "@/lib/watched-threshold": { watchedThresholdForId: () => 85 },
    "@/lib/manual-watched": {
      manualWatchedState,
      createManualWatchedReader: () => manualWatchedState,
    },
    "@/lib/publicmetadb/watched-order": { pmdbUsesAbsoluteOrder: () => false },
    "@/lib/resume": {
      lastPlayedEpisode: () => null,
      readResumeEntry: () => null,
      createResumeReader: () => () => null,
    },
    "@/lib/watched-threshold": {
      watchedThresholdForId: (_id: string, _anime: unknown, defaultPct: number) => defaultPct,
    },
  });
  const { useAnimeProgressMap } = load(
    "src/views/detail/anime-episodes/use-anime-progress-map.ts",
    {
      react: { useMemo: (fn: () => unknown) => fn() },
      "@/lib/watched-threshold": {
        watchedThreshold: (_settings: unknown, _anime: boolean, defaultPct: number) => defaultPct,
      },
      "@/lib/episode-progress": progress,
      "@/lib/spoilers": { spoilerMaskFor },
      "../helpers": { airedOnly },
      "./anime-season-key": { animeSeasonKey },
    },
  );
  const own = row(1);
  const sequel = row(1, { id: 101, sourceMetaId: "kitsu:22" });
  const episodes = [own, row(2), sequel];
  const map = useAnimeProgressMap({
    episodes,
    displayEpisodes: episodes,
    metaId: "kitsu:11",
    traktWatched: new Set(),
    simklBySource: new Map([
      ["", new Set(["1:1"])],
      ["kitsu:22", new Set(["1:1"])],
    ]),
    mwVersion: 0,
    settings: {},
  });
  assert.equal(map.progressFor(own).watched, true);
  assert.equal(map.progressFor(row(2)).watched, false);
  assert.equal(map.progressFor(sequel).watched, true);
});

test("a Simkl mark on a row mapped to other IMDb coordinates still shows as watched", () => {
  const progress = load("src/lib/episode-progress.ts", {
    "@/lib/watched-threshold": { watchedThresholdForId: () => 85 },
    "@/lib/manual-watched": {
      manualWatchedState: () => undefined,
      createManualWatchedReader: () => () => undefined,
    },
    "@/lib/publicmetadb/watched-order": { pmdbUsesAbsoluteOrder: () => false },
    "@/lib/resume": {
      lastPlayedEpisode: () => null,
      readResumeEntry: () => null,
      createResumeReader: () => () => null,
    },
    "@/lib/watched-threshold": {
      watchedThresholdForId: (_id: string, _anime: unknown, defaultPct: number) => defaultPct,
    },
  });
  const result = progress.getEpisodeProgress(
    "kitsu:11",
    1,
    7,
    null,
    "tt1",
    new Set(),
    undefined,
    undefined,
    new Set(["1:7"]),
    undefined,
    2,
    3,
  );
  assert.equal(result.watched, true);
});
