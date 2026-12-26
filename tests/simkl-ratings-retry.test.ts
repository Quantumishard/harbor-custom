import assert from "node:assert/strict";
import test from "node:test";
import { evaluateModule } from "./helpers/module-dom.ts";
import { FAILURES, LATER, browser, cacheParts, flaky, json } from "./helpers/flaky-service.ts";
import { readFileSync } from "node:fs";

const FILE = "src/lib/simkl/ratings.ts";
const source = `${readFileSync(FILE, "utf8")}\nexport { resolveRatingBySpec };`;
const ratings = (service: ReturnType<typeof flaky>) =>
  evaluateModule(
    FILE,
    {
      ...cacheParts,
      "@/lib/safe-fetch": { safeFetch: service.fetch },
      "@/lib/config/endpoints": { HARBOR_API_BASE: "" },
      "./client": {},
      "./activities": {},
    },
    source,
  ).resolveRatingBySpec as (spec: string) => Promise<number | null>;

for (const [name, failure] of FAILURES) {
  test(`a Simkl score comes back a minute after ${name}`, async (t) => {
    t.mock.timers.enable({ apis: ["Date"], now: 1_000 });
    const page = browser(t);
    const service = flaky(failure, json({ ratings: { "imdb:tt1": { rating: 8.1 } } }));
    const rating = ratings(service);
    const ask = () => {
      const answer = rating("imdb:tt1");
      page.runTimers();
      return answer;
    };
    assert.equal(await ask(), null);
    assert.equal(await ask(), null);
    assert.equal(service.asked.length, 1, "not again within the minute");
    t.mock.timers.tick(LATER);
    assert.equal(await ask(), 8.1);
  });
}

test("a title Simkl has no score for is not asked for again", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: 1_000 });
  const page = browser(t);
  const service = flaky(json({ ratings: { "imdb:tt1": null } }));
  const rating = ratings(service);
  for (let i = 0; i < 2; i++) {
    const answer = rating("imdb:tt1");
    page.runTimers();
    assert.equal(await answer, null);
    t.mock.timers.tick(LATER);
  }
  assert.equal(service.asked.length, 1);
});
