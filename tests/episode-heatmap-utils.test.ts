// @ts-expect-error Node test types are intentionally outside the browser-only tsconfig.
import assert from "node:assert/strict";
// @ts-expect-error Node test types are intentionally outside the browser-only tsconfig.
import test from "node:test";
import {
  animeWatchedImdbKeys,
  firstKnownRuntime,
  formatRating,
  formatReleaseDate,
  formatRuntime,
  isolateLtr,
  meetsRatingFilter,
  parseRatings,
  ratingThresholds,
  type AnimeWatchedRow,
  type ManualWatchedKeys,
} from "../src/views/detail/episode-heatmap-utils.ts";
import { heatmapTargetSelector } from "../src/views/detail/episode-heatmap-jump.ts";

test("parseRatings drops malformed coordinates and out-of-range ratings, then sorts", () => {
  const parsed = parseRatings(
    new Map([
      ["2:1", 8],
      ["1:2", 7.5],
      ["1:1", 0],
      ["1:0", 9],
      ["x:1", 5],
      ["-1:1", 5],
      ["1:1.5", 5],
      ["1:3", 11],
      ["0:1", 6.5],
    ]),
  );
  assert.deepEqual(parsed, [
    { season: 0, episode: 1, rating: 6.5 },
    { season: 1, episode: 2, rating: 7.5 },
    { season: 2, episode: 1, rating: 8 },
  ]);
});

test("formatRuntime reads minutes and h/m text", () => {
  assert.equal(formatRuntime(45), "45m");
  assert.equal(formatRuntime(90), "1h 30m");
  assert.equal(formatRuntime(60), "1h");
  assert.equal(formatRuntime(44.6), "45m");
  assert.equal(formatRuntime("24"), "24m");
  assert.equal(formatRuntime("90 min"), "1h 30m");
  assert.equal(formatRuntime("1h 30m"), "1h 30m");
  assert.equal(formatRuntime("1h30m"), "1h 30m");
  assert.equal(formatRuntime("2h"), "2h");
  assert.equal(formatRuntime("1 h 5 min"), "1h 5m");
});

test("formatRuntime writes the units in the UI language", () => {
  assert.equal(formatRuntime(90, "en"), "1h 30m");
  assert.equal(formatRuntime(90, "ar"), "1 س 30 د");
  assert.equal(formatRuntime(90, "not a locale"), "1h 30m");
  assert.equal(formatRuntime("1h30m", "ar"), formatRuntime(90, "ar"));
});

test("formatRuntime rejects missing or non-positive runtimes", () => {
  for (const value of [0, -5, Number.NaN, "abc", "", null, undefined]) {
    assert.equal(formatRuntime(value), null);
  }
});

test("firstKnownRuntime skips unusable candidates", () => {
  assert.equal(firstKnownRuntime(null, 0, "abc", undefined, 42, 50), 42);
  assert.equal(firstKnownRuntime(null, undefined), null);
});

test("ratingThresholds uses the 25th and 75th percentile with safe defaults", () => {
  assert.deepEqual(ratingThresholds([]), { low: 0, high: 10 });
  assert.deepEqual(ratingThresholds([7]), { low: 7, high: 7 });
  assert.deepEqual(ratingThresholds([5, 6, 7, 8, 9]), { low: 6, high: 8 });
  assert.deepEqual(ratingThresholds([9, 5, 8, 6, 7]), { low: 6, high: 8 });
});

test("meetsRatingFilter treats the thresholds as inclusive", () => {
  const thresholds = { low: 6, high: 8 };
  assert.equal(meetsRatingFilter(1, "all", thresholds), true);
  assert.equal(meetsRatingFilter(8, "high", thresholds), true);
  assert.equal(meetsRatingFilter(7.9, "high", thresholds), false);
  assert.equal(meetsRatingFilter(6, "low", thresholds), true);
  assert.equal(meetsRatingFilter(6.1, "low", thresholds), false);
});

const keys = (watched: string[], unwatched: string[] = []): ManualWatchedKeys => ({
  watched: new Set(watched),
  unwatched: new Set(unwatched),
});

const row = (overrides: Partial<AnimeWatchedRow>): AnimeWatchedRow => ({
  owner: "kitsu:3",
  season: 1,
  episode: 1,
  imdbSeason: 3,
  imdbEpisode: 1,
  imdbMapped: true,
  ...overrides,
});

test("a watched later-season episode lights its IMDb cell, not IMDb season 1", () => {
  // Marking writes the provider key, the IMDb key and the `1:<number>` compatibility key.
  const manual = new Map([["kitsu:3", keys(["1:1", "3:1", "1:1"])]]);
  const watched = animeWatchedImdbKeys(
    [row({ season: 3, episode: 1, imdbSeason: 3, imdbEpisode: 1 })],
    manual,
  );
  assert.deepEqual([...watched], ["3:1"]);
});

test("the compatibility key of another season never marks an unwatched episode", () => {
  const manual = new Map([["kitsu:1", keys(["1:1"])]]);
  const watched = animeWatchedImdbKeys(
    [
      row({ owner: "kitsu:1", season: 1, episode: 1, imdbSeason: 1, imdbEpisode: 1 }),
      row({ owner: "kitsu:3", season: 3, episode: 1, imdbSeason: 3, imdbEpisode: 1 }),
    ],
    manual,
  );
  assert.deepEqual([...watched], ["1:1"]);
});

test("provider numbering that differs from IMDb is translated", () => {
  const manual = new Map([["kitsu:9", keys(["1:14"])]]);
  const watched = animeWatchedImdbKeys(
    [row({ owner: "kitsu:9", season: 1, episode: 14, imdbSeason: 2, imdbEpisode: 2 })],
    manual,
  );
  assert.deepEqual([...watched], ["2:2"]);
});

test("an unwatched mark wins over a watched key", () => {
  const manual = new Map([["kitsu:3", keys(["3:1"], ["3:1"])]]);
  const watched = animeWatchedImdbKeys([row({ season: 3, episode: 1 })], manual);
  assert.equal(watched.size, 0);
});

test("an explicit IMDb key is used when the provider key has no state", () => {
  const manual = new Map([["kitsu:3", keys(["3:1"])]]);
  const mapped = animeWatchedImdbKeys([row({ season: 1, episode: 1 })], manual);
  assert.deepEqual([...mapped], ["3:1"]);
  const unmapped = animeWatchedImdbKeys(
    [row({ season: 1, episode: 1, imdbMapped: false })],
    manual,
  );
  assert.equal(unmapped.size, 0);
});

test("rows whose owner has no manual keys stay unwatched", () => {
  assert.equal(animeWatchedImdbKeys([row({})], new Map()).size, 0);
});

test("formatRating and formatReleaseDate follow the UI language", () => {
  assert.equal(formatRating(8.5, "en"), "8.5");
  assert.equal(formatRating(8.5, "de"), "8,5");
  assert.equal(formatRating(8.5, "fr"), "8,5");
  assert.equal(formatRating(10, "en"), "10.0");
  assert.equal(formatRating(8.5, "not a locale"), "8.5");
  assert.equal(formatReleaseDate("2024-01-05", "en-US"), "01/05/2024");
  assert.equal(formatReleaseDate("2024-01-05T23:30:00Z", "de"), "05.01.2024");
  assert.equal(formatReleaseDate("soon", "en"), "soon");
  assert.equal(formatReleaseDate(null, "en"), null);
});

test("isolateLtr wraps values in a left-to-right isolate and leaves empty ones alone", () => {
  assert.equal(isolateLtr("08/08/2011"), "\u206608/08/2011\u2069");
  assert.equal(isolateLtr("8.5-"), "\u20668.5-\u2069");
  assert.equal(isolateLtr(null), null);
  assert.equal(isolateLtr(undefined), undefined);
  assert.equal(isolateLtr(""), "");
});

test("heatmapTargetSelector addresses one IMDb coordinate", () => {
  assert.equal(
    heatmapTargetSelector(3, 12),
    '[data-heatmap-season="3"][data-heatmap-episode="12"]',
  );
});
