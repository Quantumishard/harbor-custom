// @ts-expect-error Node test types are intentionally outside the browser-only tsconfig.
import assert from "node:assert/strict";
// @ts-expect-error Node test types are intentionally outside the browser-only tsconfig.
import test from "node:test";
import type { AnimeHit, SearchResults } from "../src/lib/search.ts";
import { mobileResults } from "../src/views/mobile/mobile-search-results.ts";

const title = (id: string) => ({ id, type: "movie" as const, name: id });
const anime = (kitsuId: number | undefined, malId = 0): AnimeHit => ({
  malId,
  kitsuId,
  format: "TV",
  name: `Anime ${kitsuId ?? malId}`,
  year: "2023",
  poster: null,
  background: null,
  overview: "",
  score: 0,
});
const ids = (found: Partial<SearchResults>) =>
  mobileResults({ movies: [], series: [], anime: [], topMatch: null, ...found }).map((m) => m.id);
const first = (id: string) => ({ kind: "series" as const, meta: title(id), popularity: 0 });

test("the anime that were found stand between the films and the series", () => {
  const found = { movies: [title("m1"), title("m2")], series: [title("s1")] };
  assert.deepEqual(ids({ ...found, anime: [anime(1), anime(undefined, 2)] }), [
    "m1",
    "s1",
    "kitsu:1",
    "m2",
    "mal:2",
  ]);
});

test("a title that two lists have found stands there once", () => {
  assert.deepEqual(ids({ movies: [title("m1"), title("m2")], series: [title("m1")] }), [
    "m1",
    "m2",
  ]);
});

test("an anime with the first place comes first, and only once", () => {
  const found = { movies: [title("m1")], anime: [anime(1), anime(2)] };
  assert.deepEqual(ids({ ...found, topMatch: first("kitsu:2") }), ["kitsu:2", "m1", "kitsu:1"]);
});

test("a film or series with the first place stays where its list has it", () => {
  const found = { movies: [title("m1")], series: [title("s1")], topMatch: first("s1") };
  assert.deepEqual(ids(found), ["m1", "s1"]);
});

test("a music video is no card, unless it has the first place", () => {
  const found = { movies: [title("m1")], anime: [{ ...anime(1), format: "Music" }, anime(2)] };
  assert.deepEqual(ids(found), ["m1", "kitsu:2"]);
  assert.deepEqual(ids({ ...found, topMatch: first("kitsu:1") }), ["kitsu:1", "m1", "kitsu:2"]);
});

test("music videos are cards when nothing else was found", () => {
  const videos = [
    { ...anime(1), format: "Music" },
    { ...anime(2), format: "Music" },
  ];
  assert.deepEqual(ids({ anime: videos }), ["kitsu:1", "kitsu:2"]);
  assert.deepEqual(ids({ anime: videos, topMatch: first("kitsu:2") }), ["kitsu:2", "kitsu:1"]);
});

test("an anime without an id is left out, since nothing could open it", () => {
  assert.deepEqual(ids({ anime: [anime(undefined), anime(3)] }), ["kitsu:3"]);
});
