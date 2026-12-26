import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";
import {
  playbackParams,
  playbackPersistenceHarness,
} from "./helpers/playback-persistence-harness.ts";

const store = new Map();
globalThis.localStorage = {
  getItem: (key) => (store.has(key) ? store.get(key) : null),
  setItem: (key, value) => void store.set(key, String(value)),
  removeItem: (key) => void store.delete(key),
  key: (index) => [...store.keys()][index] ?? null,
  get length() {
    return store.size;
  },
};

// The real store and reader: a stub that ignores alias ids hides the leaks these tests cover.
const manual = await import("../src/lib/manual-watched.ts");
const progress = await import("../src/lib/episode-progress.ts");
const { buildKitsuEpisodes } = await import("../src/lib/providers/anime-episode-build.ts");
const { animeSeasonKey } = await import("../src/views/detail/anime-episodes/anime-season-key.ts");
const { airedOnly } = await import("../src/views/detail/helpers.ts");
const { spoilerMaskFor } = await import("../src/lib/spoilers.ts");

function load(path, dependencies) {
  const compiled = ts.transpileModule(
    readFileSync(new URL(`../${path}`, import.meta.url), "utf8"),
    { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } },
  ).outputText;
  const exports = {};
  new Function("require", "exports", compiled)((id) => {
    assert.ok(id in dependencies, `Unexpected dependency: ${id}`);
    return dependencies[id];
  }, exports);
  return exports;
}

const { useAnimeProgressMap } = load("src/views/detail/anime-episodes/use-anime-progress-map.ts", {
  react: { useMemo: (fn) => fn() },
  "@/lib/episode-progress": progress,
  "@/lib/watched-threshold": { watchedThreshold: () => 85 },
  "@/lib/spoilers": { spoilerMaskFor },
  "../helpers": { airedOnly },
  "./anime-season-key": { animeSeasonKey },
});

const trackerSyncs = [];
const { useAnimeWatchedRouting } = load(
  "src/views/detail/anime-episodes/use-anime-watched-routing.ts",
  {
    react: { useMemo: (fn) => fn() },
    "@/lib/manual-watched": manual,
    "@/lib/nuvio/nuvio-client": {
      getNuvioAccountId: () => null,
      isNuvioProviderActive: () => false,
    },
    "@/lib/nuvio/nuvio-sync": {},
    "@/lib/cw-dismiss": { undismissCw: () => {} },
    "@/lib/anilist/sync": {
      rewindAnimeProgress: async () => {},
      syncAnimeProgress: async (id, episode) => void trackerSyncs.push([id, episode]),
    },
    "@/lib/mal/sync": { rewindMalProgress: async () => {}, syncMalProgress: async () => {} },
    "@/lib/simkl/anime-marks": { pushSimklAnimeMarks: async () => {} },
    "@/lib/stremio-episode-watched": { syncSeriesWatchedToStremio: async () => true },
    "@/lib/settings": { useSettings: () => ({ settings: { anilistAutoSync: true } }) },
    "../helpers": { airedOnly },
    "./anime-season-key": { animeSeasonKey },
  },
);

function reset() {
  store.clear();
  manual.resetManualWatchedCache();
  trackerSyncs.length = 0;
}

// Jujutsu Kaisen as Kitsu and the anime-kitsu addon describe it: one entry per
// season, every entry numbered from 1 in its own season 1, all mapped to one IMDb show.
const JJK = "tt12343534";
const JJK_S1 = "kitsu:42765";
const JJK_S3 = "kitsu:48363";
// Attack on Titan: The Final Season Part 2 starts in the middle of IMDb season 4.
const AOT = "tt2560140";
const AOT_FINAL_2 = "kitsu:44240";

function rows({ entry, imdb, imdbSeason, count, firstId, tagged = true, offset = 0 }) {
  return Array.from({ length: count }, (_, i) => ({
    id: firstId + i,
    number: i + 1,
    seasonNumber: 1,
    title: `Episode ${i + 1}`,
    synopsis: "",
    thumbnail: null,
    airdate: "2020-10-03",
    length: 24,
    imdbId: imdb,
    imdbSeason,
    imdbEpisode: i + 1 + offset,
    streamId: `${entry}:${i + 1}`,
    ...(tagged ? { sourceMetaId: entry } : {}),
  }));
}

const jjkSeason1 = (firstId = 277464) =>
  rows({ entry: JJK_S1, imdb: JJK, imdbSeason: 1, count: 24, firstId, tagged: false });
const jjkSeason3 = (firstId = 362164) =>
  rows({ entry: JJK_S3, imdb: JJK, imdbSeason: 3, count: 12, firstId });
const aotFinal2 = () =>
  rows({
    entry: AOT_FINAL_2,
    imdb: AOT,
    imdbSeason: 4,
    count: 12,
    firstId: 900001,
    tagged: false,
    offset: 16,
  });

function page(metaId, episodes, displayEpisodes) {
  return useAnimeProgressMap({
    episodes,
    displayEpisodes,
    metaId,
    traktWatched: new Set(),
    mwVersion: manual.manualWatchedVersion(),
    settings: {},
  });
}

const shown = (view, episodes) =>
  episodes.map((ep) => (view.progressFor(ep).watched ? "1" : "0")).join("");

function routingFor(metaId) {
  return useAnimeWatchedRouting({ id: metaId, type: "series", name: "Anime" }, [], metaId);
}

function finishInPlayer(metaId, row) {
  const playback = playbackPersistenceHarness();
  let params = playbackParams(animeSeasonKey(row), row.number);
  params.src.meta = { id: metaId, type: "series", name: "Anime" };
  params.src.episode.imdbSeason = row.imdbSeason;
  params.src.episode.imdbEpisode = row.imdbEpisode;
  playback.render(params);
  params = {
    ...params,
    snap: { ...params.snap, status: "playing", positionSec: 1400, durationSec: 1440 },
  };
  playback.render(params);
  playback.clock(1400);
  playback.tick();
  playback.unmount();
  for (const [id, season, episode, watched] of playback.watched)
    manual.setManualWatched(id, season, episode, watched);
}

test("a show's Season 1 marks under its IMDb id stay off a later season's rows", () => {
  reset();
  for (let n = 1; n <= 24; n++) manual.setManualWatched(JJK, 1, n, true);
  const season1 = jjkSeason1();
  const season3 = jjkSeason3();
  const view = page(JJK_S1, season1, season3);
  assert.equal(shown(view, season3), "0".repeat(12));
  assert.equal(view.allWatched, false);
  assert.equal(shown(page(JJK_S1, season1, season1), season1), "1".repeat(24));
});

test("a later season's marks under the IMDb id still show on that season's rows", () => {
  reset();
  manual.setManualWatched(JJK, 3, 2, true);
  const season3 = jjkSeason3();
  assert.equal(shown(page(JJK_S1, jjkSeason1(), season3), season3), "010000000000");
});

test("a part that continues a season keeps each episode's own mark", () => {
  reset();
  // Twelve episodes that are IMDb season 1 episodes 13 to 24, numbered from 1 in the entry.
  const part2 = rows({
    entry: "kitsu:46540",
    imdb: "tt13706018",
    imdbSeason: 1,
    count: 13,
    firstId: 700001,
    tagged: false,
    offset: 12,
  });
  manual.setManualWatched("kitsu:46540", 1, 13, true);
  assert.equal(shown(page("kitsu:46540", part2, part2), part2), "0000000000001");
});

test("an episode finished in the player shows as watched on a part that starts mid-season", () => {
  reset();
  const episodes = aotFinal2();
  finishInPlayer(AOT_FINAL_2, episodes[2]);
  assert.equal(shown(page(AOT_FINAL_2, episodes, episodes), episodes), "001000000000");
});

test("episodes finished before this fix show as watched too", () => {
  reset();
  // The player used to store only the provider season with the entry's episode number.
  manual.setManualWatched(AOT_FINAL_2, 4, 3, true);
  const episodes = aotFinal2();
  assert.equal(shown(page(AOT_FINAL_2, episodes, episodes), episodes), "001000000000");
});

test("marking one episode of an uneven part leaves the others alone", () => {
  reset();
  // Thirteen episodes that are IMDb season 2 episodes 13 to 25.
  const entry = "kitsu:47694";
  const episodes = rows({
    entry,
    imdb: "tt13293588",
    imdbSeason: 2,
    count: 13,
    firstId: 800001,
    tagged: false,
    offset: 12,
  });
  routingFor(entry).markMany([episodes[0]], true);
  assert.equal(shown(page(entry, episodes, episodes), episodes), "1000000000000");
  reset();
  finishInPlayer(entry, episodes[12]);
  assert.equal(shown(page(entry, episodes, episodes), episodes), "0000000000001");
});

test("the season button on provider-only rows leaves Season 1 alone", () => {
  reset();
  const season1 = jjkSeason1();
  for (let n = 1; n <= 24; n++) manual.setManualWatched(JJK_S1, 1, n, true);
  // Rows the season panel makes up from TVDB while the season has no entry of its own.
  const season3 = Array.from({ length: 12 }, (_, i) => ({
    id: -(11441213 + i),
    number: i + 1,
    seasonNumber: 3,
    title: "",
    synopsis: "",
    thumbnail: null,
    airdate: "2026-01-08",
    length: 24,
    imdbSeason: 3,
    imdbEpisode: i + 1,
  }));
  const routing = routingFor(JJK_S1);
  routing.markMany(season3, false);
  assert.equal(shown(page(JJK_S1, season1, season1), season1), "1".repeat(24));

  reset();
  routing.markMany(season3, true);
  assert.equal(shown(page(JJK_S1, season1, season3), season3), "1".repeat(12));
  assert.equal(shown(page(JJK_S1, season1, season1), season1), "0".repeat(24));
});

test("marking a part that starts mid-season sends the tracker the entry's own episode count", () => {
  reset();
  routingFor(AOT_FINAL_2).markMany(aotFinal2(), true);
  assert.deepEqual(trackerSyncs, [[AOT_FINAL_2, 12]]);
});

test("rows that share a fallback id read and clear their own entry's marks", () => {
  reset();
  // Without Kitsu's episode list every entry's rows are numbered 1, 2, 3...
  const season1 = jjkSeason1(1);
  const season3 = jjkSeason3(1);
  for (let n = 1; n <= 24; n++) manual.setManualWatched(JJK_S1, 1, n, true);
  assert.equal(shown(page(JJK_S1, season1, season3), season3), "0".repeat(12));

  for (let n = 1; n <= 12; n++) manual.setManualWatched(JJK_S3, 1, n, true);
  let view = page(JJK_S1, season1, season3);
  assert.equal(view.allWatched, true);
  routingFor(JJK_S1).markMany(season3, false, {
    rows: [...season1, ...season3],
    isWatched: (ep) => view.progressFor(ep).watched,
  });
  view = page(JJK_S1, season1, season3);
  assert.equal(shown(view, season3), "0".repeat(12));
  assert.equal(view.allWatched, false);
  assert.equal(shown(page(JJK_S1, season1, season1), season1), "1".repeat(24));
});

test("episode rows built without Kitsu's episode list get ids no other entry shares", () => {
  const addon = (kitsuId, count) => ({
    id: `kitsu:${kitsuId}`,
    type: "series",
    name: "Anime",
    videos: Array.from({ length: count }, (_, i) => ({
      id: `kitsu:${kitsuId}:${i + 1}`,
      title: "",
      season: 1,
      episode: i + 1,
    })),
  });
  const first = buildKitsuEpisodes(addon(42765, 24), []);
  const third = buildKitsuEpisodes(addon(48363, 12), []);
  const ids = [...first, ...third].map((ep) => ep.id);
  assert.equal(new Set(ids).size, ids.length);
  assert.ok(ids.every((id) => Number.isSafeInteger(id) && id > 0));
  assert.deepEqual(
    buildKitsuEpisodes(addon(48363, 12), []).map((ep) => ep.id),
    third.map((ep) => ep.id),
  );
});
