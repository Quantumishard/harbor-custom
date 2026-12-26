import assert from "node:assert/strict";
import test from "node:test";
import { evaluateModule } from "./helpers/module-dom.ts";
import { FAILURES, LATER, cacheParts, flaky, json } from "./helpers/flaky-service.ts";

for (const [name, failure] of FAILURES) {
  test(`the anime awards come back after ${name}`, async (t) => {
    t.mock.timers.enable({ apis: ["Date"], now: 1_000 });
    const entry = { title: "Frieren", ids: { mal: 5 }, wins: [{ year: 2024 }] };
    const service = flaky(failure, json({ entries: [entry] }));
    const { ensureAwardMaster, peekAwardWinsById } = evaluateModule(
      "src/lib/anime-awards-source.ts",
      {
        ...cacheParts,
        "@/lib/safe-fetch": { safeFetch: service.fetch },
        "@/lib/config/endpoints": { HARBOR_API_BASE: "https://harbor.invalid" },
      },
    );
    await ensureAwardMaster();
    await ensureAwardMaster();
    assert.equal(service.asked.length, 1, "once a minute in all");
    assert.equal(peekAwardWinsById("mal:5"), null);
    t.mock.timers.tick(LATER);
    // A page that is opened asks for a title's awards, nothing else does so after the start.
    peekAwardWinsById("mal:5");
    await new Promise((done) => setImmediate(done));
    assert.equal(peekAwardWinsById("mal:5")?.length, 1);
  });
}
