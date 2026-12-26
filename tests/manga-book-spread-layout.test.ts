import assert from "node:assert/strict";
import test from "node:test";
import { buildSpreads, visibleSpreadNumbers } from "../src/lib/manga/spread-layout.ts";
import {
  buildBookLeaves,
  bookLeafForPage,
  bookPagesForLeaf,
} from "../src/lib/manga/book-spread-layout.ts";

test("book leaves preserve source numbering and wide artwork in both directions", () => {
  const groups = buildSpreads(8, [1.4, 1.4, 0.6, 1.4, 1.4, 0.6, 1.4, 1.4]);
  assert.deepEqual(groups, [[0, 1], [2], [3, 4], [5], [6, 7]]);
  for (const rtl of [false, true]) {
    const leaves = buildBookLeaves(groups, [2, 5], rtl);
    assert.equal(leaves.length, 10);
    assert.deepEqual(
      leaves.slice(2, 4).map((x) => x.part),
      rtl ? ["right", "left"] : ["left", "right"],
    );
    for (const group of groups) {
      for (const page of group)
        assert.deepEqual(bookPagesForLeaf(leaves, bookLeafForPage(leaves, page)), group);
    }
  }
});
test("unpaired portrait pages get a blank leaf, never an extra source page", () => {
  const groups = buildSpreads(4, [1.4, 1.4, 1.4, 0.6], true, true);
  const leaves = buildBookLeaves(groups, [3], false);
  assert.deepEqual(groups, [[0], [1, 2], [3]]);
  assert.deepEqual(leaves.slice(0, 2), [
    { page: 0, part: "full" },
    { page: null, part: "blank" },
  ]);
  assert.deepEqual(bookPagesForLeaf(leaves, 1), [0]);
  assert.deepEqual(bookPagesForLeaf(leaves, 5), [3]);
});

test("spread numbers follow physical reading direction and preserve single pages", () => {
  const groups = buildSpreads(6, [1.4, 1.4, 1.4, 0.7, 1.4, 1.4], true, true);
  assert.deepEqual(
    groups.map((g) => visibleSpreadNumbers(g, false, 6)),
    [[1], [2, 3], [4], [5, 6]],
  );
  assert.deepEqual(
    groups.map((g) => visibleSpreadNumbers(g, true, 6)),
    [[1], [3, 2], [4], [6, 5]],
  );
  assert.deepEqual(visibleSpreadNumbers([2, 2, 1, 99, -1], true, 6), [3, 2]);
});

test("unknown dimensions never pair a landscape page with a portrait neighbor", () => {
  assert.deepEqual(buildSpreads(4, []), [[0], [1], [2], [3]]);
  assert.deepEqual(buildSpreads(4, [1.5, 0, 1.5, 1.5]), [[0], [1], [2, 3]]);
  assert.deepEqual(buildSpreads(4, [1.5, 0.75, 1.5, 1.5]), [[0], [1], [2, 3]]);
  assert.deepEqual(buildSpreads(4, [1.5, 1.5, 0, 1.5]), [[0, 1], [2], [3]]);
  assert.deepEqual(buildSpreads(4, [1.5, 1.5, 1.5, 1.5]), [
    [0, 1],
    [2, 3],
  ]);
  assert.deepEqual(buildSpreads(4, [], false), [
    [0, 1],
    [2, 3],
  ]);
});
