import assert from "node:assert/strict";
import test from "node:test";
import { evaluateModule, quietImports } from "./helpers/module-dom.ts";
import { LATER, browser, cacheParts, flaky } from "./helpers/flaky-service.ts";

test("a title whose TMDB id did not come is looked up again a minute later", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: 1_000 });
  browser(t);
  const cinemeta = flaky(null, { moviedb_id: 5 });
  const { resolveTmdb } = evaluateModule(
    "src/lib/streams/plugins/request.ts",
    quietImports({ ...cacheParts, "@/lib/cinemeta": { meta: cinemeta.fetch } }),
  );
  const ask = () => resolveTmdb("tt1", "movie", undefined);
  assert.equal(await ask(), null);
  assert.equal(await ask(), null);
  assert.equal(cinemeta.asked.length, 1, "not again within the minute");
  t.mock.timers.tick(LATER);
  assert.deepEqual(await ask(), { id: 5, kind: "movie" });
});
