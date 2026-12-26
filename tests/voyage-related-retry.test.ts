import assert from "node:assert/strict";
import test from "node:test";
import { evaluateModule } from "./helpers/module-dom.ts";
import { LATER, cacheParts, flaky } from "./helpers/flaky-service.ts";

for (const [name, failure] of [
  ["TMDB gave nothing", null],
  ["there was no connection", new Error("offline")],
] as const)
  test(`the titles near a voyage's pick come a minute after ${name}`, async (t) => {
    t.mock.timers.enable({ apis: ["Date"], now: 1_000 });
    const near = { id: "tt2", name: "Near", poster: "p" };
    const tmdb = flaky(failure, { recommendations: [near], similar: [] });
    const { ensureRelated, prefetchRelated, relatedResolved } = evaluateModule(
      "src/lib/voyage/affinity.ts",
      { ...cacheParts, "@/lib/providers/tmdb/tmdb-details": { tmdbDetails: tmdb.fetch } },
    );
    const pick = { id: "tt1" };
    assert.deepEqual(await ensureRelated(pick, "key"), []);
    assert.deepEqual(await ensureRelated(pick, "key"), []);
    prefetchRelated([pick], "key");
    assert.equal(tmdb.asked.length, 1, "not again within the minute");
    t.mock.timers.tick(LATER);
    assert.deepEqual(await ensureRelated(pick, "key"), [near]);
    assert.deepEqual(relatedResolved("tt1"), [near]);
    await ensureRelated(pick, "key");
    assert.equal(tmdb.asked.length, 2, "a real answer is kept");
  });
