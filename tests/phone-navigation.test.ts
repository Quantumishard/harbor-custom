import assert from "node:assert/strict";
import test from "node:test";
import { movePhoneSection, splitPhoneNavigation } from "../src/chrome/navigation-policy.ts";

const entries = (ids: string[]) => ids.map((id) => ({ item: { id } }));
const names = (split: ReturnType<typeof splitPhoneNavigation>) => [
  split.bar.map(({ item }) => item.id),
  split.more.map(({ item }) => item.id),
];
const all = ["home", "discover", "movies", "manga", "ebook", "music", "library"];

test("the default phone bar keeps its four sections and the rest go behind More", () => {
  assert.deepEqual(names(splitPhoneNavigation(entries(all), [])), [
    ["home", "manga", "ebook", "music"],
    ["discover", "movies", "library"],
  ]);
});

test("switching a section off does not promote another one into the default bar", () => {
  assert.deepEqual(names(splitPhoneNavigation(entries(["home", "movies", "music"]), [])), [
    ["home", "music"],
    ["movies"],
  ]);
});

test("a custom order fills the bar first and leaves new sections reachable", () => {
  const order = ["movies", "home", "gone", "library", "movies"];
  assert.deepEqual(names(splitPhoneNavigation(entries(all), order)), [
    ["movies", "home", "library", "discover"],
    ["manga", "ebook", "music"],
  ]);
});

test("moving a section swaps it with its neighbour and stops at the ends", () => {
  assert.deepEqual(movePhoneSection(["a", "b", "c"], [], "b", -1), ["b", "a", "c"]);
  assert.deepEqual(movePhoneSection(["a", "b", "c"], ["a", "b", "c"], "a", -1), ["a", "b", "c"]);
  assert.deepEqual(movePhoneSection(["a", "b", "c"], ["a", "b", "c"], "c", 1), ["a", "b", "c"]);
});

test("a section that is switched off keeps its place while others move", () => {
  assert.deepEqual(movePhoneSection(["a", "b", "c"], ["a", "hidden", "b", "c"], "b", -1), [
    "b",
    "hidden",
    "a",
    "c",
  ]);
});
