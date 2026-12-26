import assert from "node:assert/strict";
import test from "node:test";
import { evaluateModule } from "./helpers/module-dom.ts";
import { LATER, down, flaky, json } from "./helpers/flaky-service.ts";

const airing = (id: number) => ({
  calendar: [{ simkl_id: id, date: "2026-10-05" }],
  metadata: { [id]: { title: `Title ${id}` } },
});
const { parseSimklCalendar } = evaluateModule("src/lib/simkl/calendar-data.ts", {});
const config = { SIMKL_APP_NAME: "", SIMKL_APP_VERSION: "", SIMKL_CLIENT_ID: "" };

test("a month of which a part did not come is read again, a whole one is kept", async () => {
  const cdn = flaky(
    json(airing(1)),
    down(),
    json(airing(3)),
    json(airing(1)),
    down(404),
    down(404),
  );
  const { fetchSimklCdnCalendar } = evaluateModule("src/lib/simkl/calendar.ts", {
    "@/lib/safe-fetch": { safeFetch: cdn.fetch },
    "./config": config,
    "./calendar-data": { parseSimklCalendar },
  });
  const part = await fetchSimklCdnCalendar(2026, 9);
  assert.equal(part.items.length, 2);
  assert.equal(part.complete, false);
  const whole = await fetchSimklCdnCalendar(2026, 9);
  assert.equal(whole.items.length, 1);
  assert.equal(whole.complete, true, "a month without a file is an answer");
  await fetchSimklCdnCalendar(2026, 9);
  assert.equal(cdn.asked.length, 6);
});

test("the shows that air next come back a minute after a failure", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: 1_000 });
  const cdn = flaky(down(), down(), json(airing(1)), json(airing(2)), down());
  const { fetchCdnCalendarCombined } = evaluateModule("src/lib/simkl/home-rails/cdn.ts", {
    "@/lib/safe-fetch": { safeFetch: cdn.fetch },
    "../config": config,
    "../calendar-data": { parseSimklCalendar },
  });
  const count = async () => (await fetchCdnCalendarCombined()).length;
  assert.equal(await count(), 0);
  assert.equal(await count(), 0);
  assert.equal(cdn.asked.length, 2, "not again within the minute");
  t.mock.timers.tick(LATER);
  assert.equal(await count(), 2);
  t.mock.timers.tick(31 * LATER);
  assert.equal(await count(), 2, "a failure later on does not empty the row");
});
