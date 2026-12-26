// @ts-expect-error Node test types are intentionally outside the browser-only tsconfig.
import assert from "node:assert/strict";
// @ts-expect-error Node test types are intentionally outside the browser-only tsconfig.
import test from "node:test";
import { nextEpisodeAfter, nextUnwatchedAfter } from "../src/lib/series-episodes";
import type { PlayEpisode } from "../src/lib/view";

// PlayEpisode carries `name`, not `title`; only the coordinates drive the helpers.
const ep = (season: number, episode: number): PlayEpisode => ({
  season,
  episode,
  name: `S${season}E${episode}`,
});

const coords = (e: PlayEpisode | null): number[] | null => (e ? [e.season, e.episode] : null);

const seasonOne = (count: number): PlayEpisode[] =>
  Array.from({ length: count }, (_, i) => ep(1, i + 1));

test("the episode after the current one is the following coordinate", () => {
  const eps = seasonOne(10);
  assert.deepEqual(coords(nextEpisodeAfter(eps, { season: 1, episode: 9 })), [1, 10]);
});

test("the last episode of a season has no next episode", () => {
  const eps = seasonOne(10);
  assert.equal(nextEpisodeAfter(eps, { season: 1, episode: 10 }), null);
});

test("an anchor that is not in the list resolves to the next coordinate", () => {
  const eps = [ep(1, 1), ep(1, 2), ep(1, 5), ep(1, 6)];
  assert.deepEqual(coords(nextEpisodeAfter(eps, { season: 1, episode: 4 })), [1, 5]);
});

test("the next episode crosses into the following season", () => {
  const eps = [...seasonOne(10), ep(2, 1)];
  assert.deepEqual(coords(nextEpisodeAfter(eps, { season: 1, episode: 10 })), [2, 1]);
});

test("an anchor past the last episode has no next episode", () => {
  const eps = seasonOne(10);
  assert.equal(nextEpisodeAfter(eps, { season: 1, episode: 99 }), null);
  assert.equal(nextEpisodeAfter(eps, { season: 2, episode: 1 }), null);
});

test("an unsorted list with duplicates resolves in canonical order", () => {
  const eps = [ep(1, 5), ep(1, 1), ep(1, 3), ep(1, 2), ep(1, 2), ep(2, 1)];
  assert.deepEqual(coords(nextEpisodeAfter(eps, { season: 1, episode: 1 })), [1, 2]);
  assert.deepEqual(coords(nextEpisodeAfter(eps, { season: 1, episode: 2 })), [1, 3]);
  assert.deepEqual(coords(nextEpisodeAfter(eps, { season: 1, episode: 3 })), [1, 5]);
  assert.deepEqual(coords(nextEpisodeAfter(eps, { season: 1, episode: 5 })), [2, 1]);
});

test("specials are not part of the next episode order", () => {
  const eps = [ep(0, 1), ep(0, 2), ep(1, 1), ep(1, 2)];
  assert.deepEqual(coords(nextEpisodeAfter(eps, { season: 1, episode: 1 })), [1, 2]);
  assert.deepEqual(coords(nextEpisodeAfter(eps, { season: 0, episode: 2 })), [1, 1]);
  assert.equal(nextEpisodeAfter([ep(0, 1), ep(0, 2)], { season: 0, episode: 2 }), null);
});

test("the episode list is not mutated while resolving the next episode", () => {
  const eps = [ep(1, 3), ep(1, 1), ep(1, 2), ep(2, 1)];
  const before = eps.map((e) => [e.season, e.episode]);
  nextEpisodeAfter(eps, { season: 1, episode: 1 });
  assert.equal(eps.length, 4);
  assert.deepEqual(
    eps.map((e) => [e.season, e.episode]),
    before,
  );
});

test("an empty list has no next episode", () => {
  assert.equal(nextEpisodeAfter([], { season: 1, episode: 1 }), null);
  assert.equal(
    nextUnwatchedAfter([], { season: 1, episode: 1 }, () => false),
    null,
  );
});

test("the anchor itself stays a candidate when it exists in the list", () => {
  const eps = seasonOne(10);
  const next = nextUnwatchedAfter(eps, { season: 1, episode: 3 }, () => false);
  assert.deepEqual(coords(next), [1, 3]);
});

test("a watched anchor moves on to the next unwatched episode", () => {
  const eps = seasonOne(10);
  const watched = (season: number, episode: number) => season === 1 && episode <= 4;
  const next = nextUnwatchedAfter(eps, { season: 1, episode: 3 }, watched);
  assert.deepEqual(coords(next), [1, 5]);
});

test("the next unwatched episode crosses into the following season", () => {
  const eps = [...seasonOne(10), ep(2, 1), ep(2, 2)];
  const watched = (season: number) => season === 1;
  const next = nextUnwatchedAfter(eps, { season: 1, episode: 9 }, watched);
  assert.deepEqual(coords(next), [2, 1]);
});

test("a missing anchor falls back to the first unwatched episode", () => {
  const eps = seasonOne(10);
  assert.deepEqual(
    coords(nextUnwatchedAfter(eps, { season: 1, episode: 99 }, () => false)),
    [1, 1],
    "provider numbering can differ from the tracker; keep the historical fallback",
  );
  assert.equal(
    nextUnwatchedAfter(eps, { season: 1, episode: 99 }, () => true),
    null,
  );
});

test("an anchor ahead of the provider list still advances (Simkl numbering)", () => {
  // Simkl can report a season the flattened provider list does not use; the first unwatched provider episode is the next target.
  const eps = seasonOne(3);
  const next = nextUnwatchedAfter(eps, { season: 2, episode: 1 }, () => false);
  assert.deepEqual(coords(next), [1, 1]);
});

test("skipped episodes are ignored when the anchor exists", () => {
  const eps = seasonOne(10);
  const watched = (season: number, episode: number) => season === 1 && episode <= 3;
  const skip = (season: number, episode: number) => season === 1 && episode === 4;
  const next = nextUnwatchedAfter(eps, { season: 1, episode: 2 }, watched, skip);
  assert.deepEqual(coords(next), [1, 5]);
});

test("skipped episodes are ignored when the anchor is missing", () => {
  const eps = [ep(1, 1), ep(1, 2), ep(1, 5), ep(1, 6)];
  const skip = (season: number, episode: number) => season === 1 && episode === 1;
  const next = nextUnwatchedAfter(eps, { season: 1, episode: 4 }, () => false, skip);
  assert.deepEqual(coords(next), [1, 2]);
});

test("watched and skipped episodes leave no next episode", () => {
  const eps = seasonOne(10);
  assert.equal(
    nextUnwatchedAfter(eps, { season: 1, episode: 1 }, () => true),
    null,
  );
  assert.equal(
    nextUnwatchedAfter(
      eps,
      { season: 1, episode: 1 },
      () => false,
      () => true,
    ),
    null,
  );
});

test("a special anchor falls through to the regular episodes", () => {
  const eps = [ep(0, 1), ep(1, 1), ep(1, 2)];
  const next = nextUnwatchedAfter(eps, { season: 0, episode: 1 }, () => false);
  assert.deepEqual(coords(next), [1, 1]);
});
