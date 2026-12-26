import assert from "node:assert/strict";
import test from "node:test";
import { evaluateModule } from "./helpers/module-dom.ts";
import { LATER, cacheParts, flaky } from "./helpers/flaky-service.ts";

const refused = (status: number) => Object.assign(new Error("no"), { status });
const visible = (service: ReturnType<typeof flaky>) =>
  evaluateModule("src/lib/ratings/visible.ts", {
    ...cacheParts,
    "@/lib/social/ratings-api": { fetchUserRatings: service.fetch },
  }).ratingsVisible as (handle: string) => Promise<boolean>;

for (const status of [503, 429]) {
  test(`a ${status} does not read as someone who hides their ratings`, async (t) => {
    t.mock.timers.enable({ apis: ["Date"], now: 1_000 });
    const service = flaky(refused(status), { items: [] });
    const ask = visible(service);
    assert.equal(await ask("ann"), true);
    assert.equal(await ask("ann"), true);
    assert.equal(service.asked.length, 1, "not again within the minute");
    t.mock.timers.tick(LATER);
    assert.equal(await ask("ann"), false, "the real answer counts once it is there");
  });
}

test("each hiccup is over after a minute, also when there was one before", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: 1_000 });
  const service = flaky(refused(503), { items: [1] }, refused(503), { items: [] });
  const ask = visible(service);
  await ask("ann");
  t.mock.timers.tick(LATER);
  await ask("ann");
  t.mock.timers.tick(6 * LATER);
  assert.equal(await ask("ann"), true);
  t.mock.timers.tick(LATER);
  assert.equal(await ask("ann"), false);
});

test("a refusal still counts as hidden", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: 1_000 });
  const service = flaky(refused(403));
  const ask = visible(service);
  assert.equal(await ask("ann"), false);
  t.mock.timers.tick(LATER);
  assert.equal(await ask("ann"), false);
  assert.equal(service.asked.length, 1);
});
