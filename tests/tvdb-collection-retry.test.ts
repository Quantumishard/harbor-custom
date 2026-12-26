import assert from "node:assert/strict";
import test from "node:test";
import { evaluateModule } from "./helpers/module-dom.ts";
import { FAILURES, LATER, cacheParts, flaky, json } from "./helpers/flaky-service.ts";

const tvdb = (service: ReturnType<typeof flaky>) =>
  evaluateModule("src/lib/providers/tvdb-collections.ts", {
    ...cacheParts,
    "@/lib/safe-fetch": { safeFetch: service.fetch },
    "@/lib/config/endpoints": { HARBOR_TVDB_BASE: "https://tvdb.invalid" },
  });

for (const [name, failure] of FAILURES) {
  for (const what of ["collection", "title in one"]) {
    test(`a ${what} comes back after ${name}`, async (t) => {
      t.mock.timers.enable({ apis: ["Date"], now: 1_000 });
      const service = flaky(failure, json({ data: { name: "Alien" } }));
      const module = tvdb(service);
      const load = () =>
        what === "collection" ? module.fetchTvdbCollection(1) : module.fetchTvdbEntity("movie", 1);
      assert.equal(await load(), null);
      assert.equal(await load(), null);
      assert.equal(service.asked.length, 1, "once a minute");
      t.mock.timers.tick(LATER);
      assert.equal((await load())?.name, "Alien");
    });
  }
}
