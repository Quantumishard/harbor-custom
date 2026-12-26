import assert from "node:assert/strict";
import test from "node:test";
import { bpShortDate } from "../src/views/big-picture/detail/bp-detail-chrome";

test("Big Picture preserves release days and displays timed premieres locally", () => {
  const options = { year: "numeric", month: "short", day: "numeric" } as const;
  const instant = new Date("2020-01-01T00:00:00Z");
  const calendar = new Intl.DateTimeFormat(undefined, { ...options, timeZone: "UTC" });
  assert.equal(bpShortDate("2020-01-01"), calendar.format(instant));
  assert.equal(
    bpShortDate(instant.toISOString()),
    new Intl.DateTimeFormat(undefined, options).format(instant),
  );
  assert.equal(bpShortDate(undefined), "");
  assert.equal(bpShortDate("2020-99-99"), "2020-99-99");
});
