import assert from "node:assert/strict";
import test from "node:test";
import { evaluateModule } from "./helpers/module-dom.ts";
import { FAILURES, LATER, cacheParts, flaky, json } from "./helpers/flaky-service.ts";

const film = { title: "Metropolis", directors: [] };
const criticism = (service: ReturnType<typeof flaky>) =>
  evaluateModule("src/lib/providers/podcast-criticism/index.ts", {
    ...cacheParts,
    "@/lib/safe-fetch": { safeFetch: service.fetch },
    "./match": { rankEpisodes: (rows: unknown[]) => rows },
  }).fetchCriticism as (query: unknown) => Promise<unknown[]>;

for (const [name, failure] of [
  ...FAILURES,
  ["a web page instead of a list", new Response("<html>", { status: 200 })],
] as const) {
  test(`the podcasts about a title come back after ${name}`, async (t) => {
    t.mock.timers.enable({ apis: ["Date"], now: 1_000 });
    const service = flaky(failure, json({ resultCount: 1, results: [{ id: 1 }] }));
    const load = criticism(service);
    assert.deepEqual(await load(film), []);
    assert.deepEqual(await load(film), []);
    assert.equal(service.asked.length, 1, "once a minute for a title");
    t.mock.timers.tick(LATER);
    assert.deepEqual(await load(film), [{ id: 1 }]);
  });
}

test("a title nobody made a podcast about is not asked for again", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: 1_000 });
  const service = flaky(json({ resultCount: 0, results: [] }));
  const load = criticism(service);
  await load(film);
  t.mock.timers.tick(LATER);
  await load(film);
  assert.equal(service.asked.length, 1);
});
