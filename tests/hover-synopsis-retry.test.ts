import assert from "node:assert/strict";
import test from "node:test";
import { evaluateModule } from "./helpers/module-dom.ts";
import { LATER, cacheParts, flaky } from "./helpers/flaky-service.ts";

test("the text of a hover card comes a minute after it could not be read", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: 1_000 });
  const cinemeta = flaky(null, { type: "movie", description: "A story." });
  const { previewMeta, previewMetaCached } = evaluateModule(
    "src/lib/hover-preview/synopsis-cache.ts",
    {
      "../cache": cacheParts["@/lib/cache"],
      "../memory-profiler": cacheParts["@/lib/memory-profiler"],
      "../recent-failures": cacheParts["@/lib/recent-failures"],
      "../cinemeta": { meta: cinemeta.fetch, narrowMediaType: (type: string) => type },
    },
  );
  assert.equal(await previewMeta("movie", "tt1"), null);
  assert.equal(await previewMeta("movie", "tt1"), null);
  assert.equal(previewMetaCached("tt1"), null, "none for now, not still loading");
  assert.equal(cinemeta.asked.length, 1, "not again within the minute");
  t.mock.timers.tick(LATER);
  assert.equal((await previewMeta("movie", "tt1")).description, "A story.");
  t.mock.timers.tick(LATER);
  await previewMeta("movie", "tt1");
  assert.equal(cinemeta.asked.length, 2, "a real answer is kept");
});
