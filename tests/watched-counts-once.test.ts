import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import "./_localstorage-stub.ts";
import { computeWatchedBreakdown } from "../src/lib/social/watched-breakdown.ts";
import { movieWatchedIds, setMovieWatchedLocal } from "../src/lib/movie-watched.ts";
import { setWatchedFlag, watchedFlagIds } from "../src/lib/watched-flag.ts";
import { rememberTmdbImdbPair } from "../src/lib/providers/tmdb/tmdb-imdb-resolve.ts";

// A film that is marked as seen is kept in several spellings, so that each page finds it. The
// numbers of the profile, which also go to the Harbor account, count films and not spellings.

const counts = async () => {
  const { watched, moviesWatched } = (await computeWatchedBreakdown(null))!;
  return { watched, moviesWatched };
};
beforeEach(() => {
  for (const id of movieWatchedIds()) setMovieWatchedLocal(id, false);
  for (const id of watchedFlagIds()) setWatchedFlag(id, false);
  localStorage.clear();
});

test("one film counts as one, whichever id it has", async () => {
  setMovieWatchedLocal("tt0000001", true);
  assert.deepEqual(await counts(), { watched: 1, moviesWatched: 1 });
  setMovieWatchedLocal("tmdb:movie:2", true);
  assert.deepEqual(await counts(), { watched: 2, moviesWatched: 2 });
  setMovieWatchedLocal("kitsu:3", true);
  assert.deepEqual(await counts(), { watched: 3, moviesWatched: 3 });
  setMovieWatchedLocal("tmdb:4", true);
  assert.deepEqual(await counts(), { watched: 4, moviesWatched: 4 });
});

test("a film marked with both of its ids counts once", async () => {
  rememberTmdbImdbPair("tmdb:movie:40", "tt0000040");
  for (const id of ["tmdb:movie:40", "tt0000040"]) {
    setMovieWatchedLocal(id, true);
    setWatchedFlag(id, true);
  }
  assert.deepEqual(await counts(), { watched: 1, moviesWatched: 1 });
});

test("a series and a film with the same number are two titles", async () => {
  setMovieWatchedLocal("tmdb:movie:5", true);
  setWatchedFlag("tmdb:tv:5", true);
  assert.deepEqual(await counts(), { watched: 2, moviesWatched: 1 });
  rememberTmdbImdbPair("tmdb:tv:5", "tt0000005");
  setWatchedFlag("tt0000005", true);
  assert.deepEqual(await counts(), { watched: 2, moviesWatched: 1 });
});

test("every page still finds the film under each of its spellings", async () => {
  setMovieWatchedLocal("tmdb:movie:6", true);
  await counts();
  assert.deepEqual([...movieWatchedIds()].sort(), ["movie:6", "movie:movie:6", "tmdb:movie:6"]);
});
