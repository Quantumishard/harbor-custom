import assert from "node:assert/strict";
import test from "node:test";
import { visitPickLists, type PickSource } from "../src/lib/anime-top-picks-utils";
import type { Meta } from "../src/lib/cinemeta";

function list(...names: string[]): Meta[] {
  return names.map((name) => ({ id: name, name, type: "series" }));
}

test("slicing cached anime picks preserves scoring order and recommendation weights", async () => {
  const groups: [PickSource, Meta[][]][] = [
    ["rec", [list("A", "B")]],
    ["genre", [list("C", "D"), list("E"), []]],
    ["new", [[]]],
    ["airing", [list("F")]],
    ["top", [list("G", "H")]],
    ["top", [list("I", "J")]],
  ];
  for (const budget of [Infinity, 0]) {
    const seen: string[] = [];
    await visitPickLists(
      groups,
      (meta, source, index, len) => {
        seen.push(source === "rec" ? meta.name + index + "/" + len : meta.name);
      },
      () => false,
      budget,
    );
    assert.deepEqual(seen, ["A0/2", "B1/2", "C", "E", "D", "F", "G", "H", "I", "J"]);
  }
});

test("leaving Anime during a yield stops the old pass before the next candidate", async () => {
  const seen: string[] = [];
  let cancelled = false;
  await visitPickLists(
    [
      ["new", [list("A", "B")]],
      ["airing", [list("C")]],
    ],
    (m) => {
      seen.push(m.name);
      queueMicrotask(() => {
        cancelled = true;
      });
    },
    () => cancelled,
    0,
  );
  assert.deepEqual(seen, ["A"]);
});
