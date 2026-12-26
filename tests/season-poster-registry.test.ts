import assert from "node:assert/strict";
import test from "node:test";
import {
  lookupSeasonPoster,
  registerSeasonPosters,
  seasonPosterVersion,
  setShownSeason,
  shownSeason,
} from "../src/lib/season-poster-registry.ts";

test("season posters are found under any id of the title", () => {
  registerSeasonPosters(["tt1:2:3", "tmdb:tv:9"], { 1: "one", 2: "two" });
  assert.equal(lookupSeasonPoster([undefined, "tt1"], 2), "two");
  assert.equal(lookupSeasonPoster(["tmdb:tv:9"], 1), "one");
  assert.equal(lookupSeasonPoster(["tt1"], 3), undefined);
});

test("filling in keeps a poster that is already known", () => {
  registerSeasonPosters(["tt2"], { 1: "picked" });
  registerSeasonPosters(["tt2"], { 1: "other", 2: "new" }, { fill: true });
  assert.equal(lookupSeasonPoster(["tt2"], 1), "picked");
  assert.equal(lookupSeasonPoster(["tt2"], 2), "new");
});

test("the picked season belongs to its own title and only a change is announced", () => {
  setShownSeason("kitsu:5", 3);
  const version = seasonPosterVersion();
  setShownSeason("kitsu:5", 3);
  assert.equal(seasonPosterVersion(), version);
  assert.equal(shownSeason("kitsu:5:12"), 3);
  assert.equal(shownSeason("kitsu:6"), undefined);
});
