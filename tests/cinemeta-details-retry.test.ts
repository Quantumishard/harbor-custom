import assert from "node:assert/strict";
import test from "node:test";
import { evaluateModule } from "./helpers/module-dom.ts";
import { LATER, cacheParts, down, flaky, json } from "./helpers/flaky-service.ts";

const film = { id: "tt1", type: "movie", name: "Metropolis" };
const answer = json({ meta: { name: "Metropolis", description: "A city.", genre: ["Drama"] } });

function details(service: ReturnType<typeof flaky>, topMovies = async () => [{ id: "tt2" }]) {
  return evaluateModule("src/lib/providers/cinemeta-details.ts", {
    ...cacheParts,
    "@/lib/safe-fetch": { safeFetch: service.fetch },
    "@/lib/metadata-policy": { addonOnlyMetadata: () => false },
    "@/lib/meta-resource": { preferCustomMeta: () => false },
    "@/lib/auth": {},
    "@/lib/cinemeta": { topMovies, topSeries: topMovies },
    "@/lib/season-name": { isGenericSeasonName: () => false },
  }).cinemetaDetails as (meta: unknown) => Promise<{ overview: string; similar: unknown[] } | null>;
}

for (const [name, failure] of [
  ["no connection", new Error("offline")],
  ["a 503", down()],
  ["a 429", down(429)],
] as const) {
  test(`a title's details come back after ${name}`, async (t) => {
    t.mock.timers.enable({ apis: ["Date"], now: 1_000 });
    const service = flaky(failure, answer);
    const load = details(service);
    assert.equal(await load(film), null);
    assert.equal(await load(film), null);
    assert.equal(service.asked.length, 1, "a dead Cinemeta is asked once a minute for a title");
    t.mock.timers.tick(LATER);
    assert.equal((await load(film))?.overview, "A city.");
  });
}

test("a title Cinemeta does not know is not asked for again every minute", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: 1_000 });
  const service = flaky(json({}));
  const load = details(service);
  assert.equal(await load(film), null);
  t.mock.timers.tick(LATER);
  assert.equal(await load(film), null);
  assert.equal(service.asked.length, 1);
});

test("details without their similar titles are completed later", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: 1_000 });
  const similar = flaky([], [{ id: "tt2" }]);
  const load = details(flaky(answer), () => similar.fetch("top"));
  assert.equal((await load(film))?.similar.length, 0);
  t.mock.timers.tick(LATER);
  assert.equal((await load(film))?.similar.length, 1);
});
