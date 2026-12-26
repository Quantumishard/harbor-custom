import assert from "node:assert/strict";
import { test } from "node:test";
import {
  christmasPick,
  CHRISTMAS_ADVENT,
  countdownParts,
  daysToChristmas,
  todaysDoor,
} from "../src/lib/christmas.ts";

test("the countdown runs through December to Christmas Day and is quiet otherwise", () => {
  assert.equal(daysToChristmas(new Date(2026, 11, 1, 0, 1)), 24);
  assert.equal(daysToChristmas(new Date(2026, 11, 14, 12)), 11);
  assert.equal(daysToChristmas(new Date(2026, 11, 24, 23, 59)), 1);
  assert.equal(daysToChristmas(new Date(2026, 11, 25, 0, 0)), 0);
  assert.equal(daysToChristmas(new Date(2026, 11, 26, 0, 0)), null);
  assert.equal(daysToChristmas(new Date(2026, 11, 31, 23, 59)), null);
  assert.equal(daysToChristmas(new Date(2026, 10, 30, 23, 59)), null);
  assert.equal(daysToChristmas(new Date(2027, 0, 1)), null);
});

test("the number is cut out of the translated sentence wherever the language puts it", () => {
  assert.deepEqual(countdownParts("11 days to Christmas", 11), ["", " days to Christmas"]);
  assert.deepEqual(countdownParts("クリスマスまであと11日", 11), ["クリスマスまであと", "日"]);
  assert.deepEqual(countdownParts("Noch 11 Tage bis Weihnachten", 11), [
    "Noch ",
    " Tage bis Weihnachten",
  ]);
  // Only the first match: a year or a second number later on stays text.
  assert.deepEqual(countdownParts("2 days to Christmas 2026", 2), ["", " days to Christmas 2026"]);
  // A translation without the number leaves the sentence whole, so nothing is lost.
  assert.equal(countdownParts("Christmas is near", 5), null);
  // "1" must not be found inside "11".
  assert.equal(countdownParts("11 days", 1), null);
});

test("today's door runs from the 1st to Christmas Eve and decides the day's pick", () => {
  assert.equal(todaysDoor(new Date(2026, 10, 30, 12)), 0);
  assert.equal(todaysDoor(new Date(2026, 11, 1, 0, 0)), 1);
  assert.equal(todaysDoor(new Date(2026, 11, 14, 12)), 14);
  assert.equal(todaysDoor(new Date(2026, 11, 24, 23, 59)), 24);
  assert.equal(todaysDoor(new Date(2026, 11, 25, 0, 0)), 0);
  assert.equal(todaysDoor(new Date(2027, 0, 1, 12)), 0);
  for (let day = 1; day <= 24; day++)
    assert.equal(christmasPick(new Date(2026, 11, day, 12)), CHRISTMAS_ADVENT[day - 1]);
  assert.ok(!CHRISTMAS_ADVENT.includes(christmasPick(new Date(2026, 11, 25, 12))));
});
