import assert from "node:assert/strict";
import test from "node:test";
import { evaluateModule } from "./helpers/module-dom.ts";
import { FAILURES, LATER, cacheParts, down, flaky } from "./helpers/flaky-service.ts";

const film = { title: "Metropolis" };
const facts = (service: ReturnType<typeof flaky>) =>
  evaluateModule("src/lib/providers/shotonwhat.ts", {
    "../cache": cacheParts["@/lib/cache"],
    "../recent-failures": cacheParts["@/lib/recent-failures"],
    "../safe-fetch": { safeFetch: service.fetch },
    "./shotonwhat-parser": {
      productionSlug: (title: string) => title,
      productionSlugs: () => ["metropolis"],
      verifyProductionPage: () => true,
      parseProductionFacts: () => ({ camera: "Debrie" }),
    },
  }).fetchProductionFacts as (request: unknown) => Promise<unknown>;

for (const [name, failure] of FAILURES) {
  test(`how a film was shot is asked for again after ${name}`, async (t) => {
    t.mock.timers.enable({ apis: ["Date"], now: 1_000 });
    const page = new Response("", { headers: { "content-type": "text/html" } });
    const service = flaky(failure, page);
    const load = facts(service);
    assert.equal(await load(film), null);
    assert.equal(await load(film), null);
    assert.equal(service.asked.length, 1, "once a minute for a title");
    t.mock.timers.tick(LATER);
    assert.deepEqual(await load(film), { camera: "Debrie" });
  });
}

test("a film the site does not know is not asked for again", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: 1_000 });
  const service = flaky(down(404));
  const load = facts(service);
  await load(film);
  t.mock.timers.tick(LATER);
  await load(film);
  assert.equal(service.asked.length, 1);
});
