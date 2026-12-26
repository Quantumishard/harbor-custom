import assert from "node:assert/strict";
import test from "node:test";
import { evaluateModule } from "./helpers/module-dom.ts";
import { FAILURES, LATER, cacheParts, down, flaky, json } from "./helpers/flaky-service.ts";

const page = (number: number, more: boolean) =>
  json({ data: [{ mal_id: number, title: "A" }], pagination: { has_next_page: more } });
const titles = (service: ReturnType<typeof flaky>) =>
  evaluateModule("src/lib/providers/mal-episodes.ts", {
    ...cacheParts,
    "@/lib/safe-fetch": { safeFetch: service.fetch },
  }).malEpisodeTitles as (id: number) => Promise<unknown[] | null>;

for (const [name, failure] of FAILURES) {
  test(`episode names from MAL come back after ${name}`, async (t) => {
    t.mock.timers.enable({ apis: ["Date"], now: 1_000 });
    const service = flaky(failure, page(1, false));
    const load = titles(service);
    assert.equal(await load(5), null);
    assert.equal(await load(5), null);
    assert.equal(service.asked.length, 1, "once a minute for an anime");
    t.mock.timers.tick(LATER);
    assert.equal((await load(5))?.length, 1);
  });

  test(`half a list of names is completed after ${name} on its second page`, async (t) => {
    t.mock.timers.enable({ apis: ["Date"], now: 1_000 });
    const load = titles(flaky(page(1, true), failure, page(1, true), page(2, false)));
    assert.equal((await load(5))?.length, 1);
    t.mock.timers.tick(LATER);
    assert.equal((await load(5))?.length, 2);
  });
}

test("an anime MAL does not know is left alone", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: 1_000 });
  const service = flaky(down(404));
  const load = titles(service);
  await load(5);
  t.mock.timers.tick(LATER);
  await load(5);
  assert.equal(service.asked.length, 1);
});
