import assert from "node:assert/strict";
import test from "node:test";
import {
  ANIME_HERO,
  ANIME_PICKS,
  animeMoveRow,
  animePicksIndex,
  animePicksLead,
  EMPTY_ANIME_ROWS,
  withAnimePicks,
} from "../src/lib/anime-customization.ts";

const rows = [ANIME_PICKS, "continueWatching", "awards"].map((key) => ({ key }));

test("Top Picks opens the anime page until it is moved, and comes back", () => {
  assert.ok(animePicksLead(EMPTY_ANIME_ROWS));
  const down = animeMoveRow(EMPTY_ANIME_ROWS, rows, ANIME_PICKS, 1);
  assert.deepEqual(down.order, ["continueWatching", ANIME_PICKS, "awards"]);
  assert.equal(animePicksLead(down), false);
  assert.ok(animePicksLead(animeMoveRow(down, rows, ANIME_PICKS, -1)));
  assert.equal(animePicksLead({ ...EMPTY_ANIME_ROWS, hidden: [ANIME_PICKS] }), false);
});

test("a layout saved before Top Picks could move keeps it on top", () => {
  const saved = { ...EMPTY_ANIME_ROWS, order: ["awards", "continueWatching"] };
  assert.deepEqual(withAnimePicks(saved).order, [ANIME_PICKS, "awards", "continueWatching"]);
  assert.equal(withAnimePicks(withAnimePicks(saved)).order.length, 3);
  assert.equal(withAnimePicks(EMPTY_ANIME_ROWS), EMPTY_ANIME_ROWS);
  assert.ok(animePicksLead(withAnimePicks({ ...saved, hidden: [ANIME_HERO] })));
});

test("the TV page puts Top Picks after the rows it was moved below", () => {
  const custom = { ...EMPTY_ANIME_ROWS, order: ["b", ANIME_PICKS, "a"] };
  assert.equal(animePicksIndex(custom, ["b", "b", "a", "new"]), 2);
  assert.equal(animePicksIndex(EMPTY_ANIME_ROWS, ["a", "b"]), 0);
  assert.equal(animePicksIndex({ ...EMPTY_ANIME_ROWS, order: ["b", "a"] }, ["b", "a"]), 0);
});
