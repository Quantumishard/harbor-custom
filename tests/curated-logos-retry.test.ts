import assert from "node:assert/strict";
import test from "node:test";
import { evaluateModule } from "./helpers/module-dom.ts";
import { LATER, cacheParts, down, flaky, json } from "./helpers/flaky-service.ts";

for (const [name, failure] of [
  ["no connection", new Error("offline")],
  ["a 503", down()],
] as const) {
  test(`the curated logos are asked for again after ${name}`, async (t) => {
    t.mock.timers.enable({ apis: ["Date"], now: 1_000 });
    const service = flaky(failure, json({ logos: { tt1: "logo.png" } }));
    const logos = evaluateModule("src/lib/curated-logos.ts", {
      ...cacheParts,
      "@/lib/safe-fetch": { safeFetch: service.fetch },
      "@/lib/config/endpoints": { HARBOR_API_BASE: "https://harbor.invalid" },
    });
    await Promise.all([logos.ensureCuratedLogos(), logos.ensureCuratedLogos()]);
    await logos.ensureCuratedLogos();
    assert.equal(logos.peekCuratedLogo("tt1"), undefined);
    assert.equal(service.asked.length, 1, "one question a minute, however many logos are wanted");
    t.mock.timers.tick(LATER);
    await logos.ensureCuratedLogos();
    assert.equal(logos.peekCuratedLogo("tt1"), "logo.png");
    t.mock.timers.tick(LATER);
    await logos.ensureCuratedLogos();
    assert.equal(service.asked.length, 2);
  });
}
