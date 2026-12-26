import assert from "node:assert/strict";
import test from "node:test";
import { evaluateModule } from "./helpers/module-dom.ts";
import { LATER, cacheParts, down, flaky } from "./helpers/flaky-service.ts";

const csm = (service: ReturnType<typeof flaky>) =>
  evaluateModule("src/lib/providers/csm.ts", {
    ...cacheParts,
    "@/lib/safe-fetch": { safeFetch: service.fetch },
    "./csm-parser": {
      generateCsmSlugs: () => ["metropolis"],
      parseCsmHtml: (html: string) => (html === "advice" ? { age: 10 } : null),
    },
  }).fetchCsmAdvisory as (title: string) => Promise<{ age: number } | null>;

for (const [name, failure] of [
  ["no connection", new Error("offline")],
  ["a 503", down()],
] as const) {
  test(`the age advice comes back after ${name}`, async (t) => {
    t.mock.timers.enable({ apis: ["Date"], now: 1_000 });
    const service = flaky(failure, failure, new Response("advice"));
    const load = csm(service);
    assert.equal(await load("Metropolis"), null);
    assert.equal(await load("Metropolis"), null);
    assert.equal(service.asked.length, 2, "both addresses are asked once a minute");
    t.mock.timers.tick(LATER);
    assert.deepEqual(await load("Metropolis"), { age: 10 });
  });
}

test("a title without age advice is not asked for again", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: 1_000 });
  const service = flaky(down(404));
  const load = csm(service);
  assert.equal(await load("Metropolis"), null);
  t.mock.timers.tick(LATER);
  assert.equal(await load("Metropolis"), null);
  assert.equal(service.asked.length, 2);
});
