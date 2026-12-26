import assert from "node:assert/strict";
import test from "node:test";
import { evaluateModule } from "./helpers/module-dom.ts";
import { browser, cacheParts, flaky } from "./helpers/flaky-service.ts";

const DAY = 24 * 60 * 60 * 1000;
const refused = (Error: string) => Response.json({ Response: "False", Error }, { status: 401 });
const omdb = (service: ReturnType<typeof flaky>) =>
  evaluateModule("src/lib/providers/omdb.ts", {
    ...cacheParts,
    "../cache": cacheParts["@/lib/cache"],
    "../maintenance": cacheParts["@/lib/maintenance"],
    "@/lib/safe-fetch": { safeFetch: service.fetch },
  });

test("a key that is used up for today works again tomorrow", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: 1_000 });
  browser(t);
  const service = flaky(
    refused("Request limit reached!"),
    refused("Request limit reached!"),
    Response.json({ Response: "True", imdbRating: "8.1" }),
  );
  const { omdbScores, omdbSeasonRatings, omdbBudget, resetOmdbBudget } = omdb(service);
  await omdbSeasonRatings("key", "tt1", 1);
  assert.equal(omdbBudget().keyInvalid, false, "nor when a season is asked for");
  resetOmdbBudget();
  assert.equal(await omdbScores("key", "tt1"), null);
  assert.equal(omdbBudget().keyInvalid, false, "the key is good, only used up");
  assert.equal(omdbBudget().exhausted, true);
  await omdbScores("key", "tt1");
  assert.equal(service.asked.length, 2, "not asked again today");
  t.mock.timers.tick(DAY);
  assert.equal((await omdbScores("key", "tt1"))?.imdbRating, "8.1");
});

test("a wrong key is still called wrong", async (t) => {
  browser(t);
  for (const reply of [refused("Invalid API key!"), new Response("", { status: 401 })]) {
    const { omdbScores, omdbBudget, resetOmdbBudget } = omdb(flaky(reply));
    resetOmdbBudget();
    await omdbScores("key", "tt1");
    assert.equal(omdbBudget().keyInvalid, true);
  }
});
