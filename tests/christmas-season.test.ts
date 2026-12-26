import assert from "node:assert/strict";
import { test } from "node:test";
import "./_localstorage-stub.ts";
import { isChristmasSeason } from "../src/lib/christmas-season.ts";
import { parseStoredSettings } from "../src/lib/settings/load.ts";
import { isSpooktoberSeason } from "../src/lib/spooktober-season.ts";

test("Christmas runs through December of every year", () => {
  for (const year of [2026, 2027, 2030]) {
    assert.equal(isChristmasSeason(new Date(year, 10, 30, 23, 59, 59)), false);
    assert.equal(isChristmasSeason(new Date(year, 11, 1)), true);
    assert.equal(isChristmasSeason(new Date(year, 11, 25, 12)), true);
    assert.equal(isChristmasSeason(new Date(year, 11, 31, 23, 59, 59)), true);
    assert.equal(isChristmasSeason(new Date(year + 1, 0, 1)), false);
    assert.equal(isChristmasSeason(new Date(year, 9, 15)), false);
  }
});

test("Christmas and Spooktober never share a day, so Home shows one invitation", () => {
  for (let day = 0; day < 366; day += 1) {
    const date = new Date(2027, 0, 1 + day, 12);
    assert.equal(isChristmasSeason(date) && isSpooktoberSeason(date), false, date.toDateString());
  }
});

test("a stored Christmas banner choice loads only when it is one of the three", () => {
  const load = (value: unknown) =>
    parseStoredSettings(JSON.stringify({ christmasBanner: value })).settings.christmasBanner;
  for (const value of ["disabled", "small", "below-hero"]) assert.equal(load(value), value);
  for (const value of ["junk", "", 1, true, null, ["small"], { small: true }])
    assert.equal(load(value), undefined, JSON.stringify(value));
  assert.equal(parseStoredSettings("{}").settings.christmasBanner, undefined);
});
