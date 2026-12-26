import assert from "node:assert/strict";
import test from "node:test";
import { evaluateModule } from "./helpers/module-dom.ts";
import {
  FAILURES,
  LATER,
  browser,
  cacheParts,
  down,
  flaky,
  json,
  schedulerPart,
} from "./helpers/flaky-service.ts";

const lookup = (service: ReturnType<typeof flaky>) =>
  evaluateModule("src/lib/providers/jikan-cache.ts", {
    ...cacheParts,
    ...schedulerPart,
    "@/lib/idb-cache": {
      evictLocalPrefix: () => {},
      idbCacheGet: async () => null,
      idbCacheScan: async () => {},
    },
    "@/lib/safe-fetch": { safeFetch: service.fetch },
  }).armKitsuIds as (ids: number[]) => Promise<Map<number, number>>;

for (const [name, failure] of FAILURES) {
  test(`an anime's id is asked for again after ${name}, and the failure is not saved`, async (t) => {
    t.mock.timers.enable({ apis: ["Date"], now: 1_000 });
    const page = browser(t);
    const service = flaky(failure, json({ kitsu: 7 }));
    const ids = lookup(service);
    assert.equal((await ids([1])).size, 0);
    assert.equal((await ids([1])).size, 0);
    assert.equal(service.asked.length, 1, "a dead service is asked once a minute for an anime");
    page.runTimers();
    assert.equal(page.disk("harbor.armcache")?.[1], undefined);
    t.mock.timers.tick(LATER);
    assert.equal((await ids([1])).get(1), 7);
  });
}

test("an anime without an id is not asked for again until the next start", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: 1_000 });
  const page = browser(t);
  const service = flaky(down(404));
  const ids = lookup(service);
  await ids([1]);
  t.mock.timers.tick(LATER);
  await ids([1]);
  assert.equal(service.asked.length, 1);
  page.runTimers();
  assert.equal((await lookup(flaky(json({ kitsu: 7 })))([1])).get(1), 7);
});

test("a none that an earlier version saved is asked for again after a start", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: 10_000 });
  browser(t, {
    "harbor.armcache": { 1: { t: 9_000, neg: true }, 2: { t: 9_000 }, 3: { kitsu: 5, t: 9_000 } },
  });
  const service = flaky(json({ kitsu: 7 }));
  assert.deepEqual([...(await lookup(service)([1, 2, 3]))].sort(), [
    [1, 7],
    [2, 7],
    [3, 5],
  ]);
  assert.equal(service.asked.length, 2);
});
