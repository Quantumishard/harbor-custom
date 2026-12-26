import assert from "node:assert/strict";
import test from "node:test";
import { evaluateModule } from "./helpers/module-dom.ts";
import { LATER, cacheParts, flaky } from "./helpers/flaky-service.ts";

const setUp = (t: any, ...answers: unknown[]) => {
  t.mock.timers.enable({ apis: ["Date"], now: 1_000 });
  const tmdb = flaky(...answers);
  const { enrichVod } = evaluateModule("src/lib/iptv/vod-enrich.ts", {
    ...cacheParts,
    "@/lib/providers/tmdb/tmdb-client": { get: tmdb.fetch, IMG: "img" },
  });
  return { film: () => enrichVod("key", "movie", "Film", 2020), tmdb };
};

for (const [name, failure] of [
  ["no answer", null],
  ["no connection", new Error("offline")],
] as const) {
  test(`the poster of a film from the playlist comes a minute after ${name}`, async (t) => {
    const { film, tmdb } = setUp(t, failure, { results: [{ id: 5, poster_path: "/p.jpg" }] });
    assert.equal(await film(), null);
    assert.equal(await film(), null);
    assert.equal(tmdb.asked.length, 1, "not again within the minute");
    t.mock.timers.tick(LATER);
    assert.equal((await film()).tmdbId, 5);
  });
}

test("a film TMDB does not know is asked for once", async (t) => {
  const { film, tmdb } = setUp(t, { results: [] });
  assert.equal(await film(), null);
  t.mock.timers.tick(LATER);
  assert.equal(await film(), null);
  assert.equal(tmdb.asked.length, 1);
});
