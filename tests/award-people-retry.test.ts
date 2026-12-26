import assert from "node:assert/strict";
import test from "node:test";
import { evaluateModule } from "./helpers/module-dom.ts";
import { LATER, browser, cacheParts, flaky } from "./helpers/flaky-service.ts";

const winners = [
  {
    category: { key: "best_actor", name: "Best Actor" },
    entries: [
      { workTitle: "Film", year: 2024, recipients: ["Ann Lee"] },
      { workTitle: "Film", year: 2023, recipients: ["Bo Kim"] },
    ],
  },
];
const found = (id: number, name: string) => ({ results: [{ id, name }] });
const people = (tmdb: ReturnType<typeof flaky>) =>
  evaluateModule("src/lib/awards/award-page.ts", {
    ...cacheParts,
    "@/lib/cinemeta": { meta: async () => null },
    "@/lib/awards-catalog": { AWARD_CATALOG: { oscar: { categories: [] } } },
    "@/lib/awards-history": { readAwardHistory: () => winners },
    "@/lib/providers/tmdb/tmdb-client": { get: tmdb.fetch, IMG: "" },
  }).loadAwardPeople as (key: string, type: string) => Promise<{ actors: unknown[] }>;

test("winners TMDB did not answer for come back, and half a list is not saved", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: 1_000 });
  const page = browser(t, { "harbor.award.people.v1.oscar": { actors: [], directors: [{}] } });
  const tmdb = flaky(found(1, "Ann Lee"), null, found(1, "Ann Lee"), found(2, "Bo Kim"));
  const load = people(tmdb);
  assert.equal((await load("key", "oscar")).actors.length, 1);
  assert.equal((await load("key", "oscar")).actors.length, 1);
  assert.equal(tmdb.asked.length, 2, "once a minute for an award");
  assert.equal(page.disk("harbor.award.people.v2.oscar"), null);
  t.mock.timers.tick(LATER);
  assert.equal((await load("key", "oscar")).actors.length, 2);
  assert.equal(page.disk("harbor.award.people.v2.oscar").actors.length, 2);
  await load("key", "oscar");
  assert.equal(tmdb.asked.length, 4);
});
