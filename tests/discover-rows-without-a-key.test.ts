// @ts-expect-error Node test types are intentionally outside the browser-only tsconfig.
import assert from "node:assert/strict";
// @ts-expect-error Node test types are intentionally outside the browser-only tsconfig.
import test from "node:test";
import { rowCanBeOpened } from "../src/views/discover/keyed-rows.ts";

test("without a TMDB key no row is offered whose page can only ask for one", () => {
  for (const row of ["languages", "collections", "studios", "countries", "networks"]) {
    assert.equal(rowCanBeOpened(`special:${row}`, ""), false, row);
    assert.equal(rowCanBeOpened(`special:${row}`, "key"), true, row);
  }
});

test("a row that works without a key stays", () => {
  for (const row of ["special:genres", "special:awards", "special:canon", "award_winning:_"])
    assert.equal(rowCanBeOpened(row, ""), true, row);
});
