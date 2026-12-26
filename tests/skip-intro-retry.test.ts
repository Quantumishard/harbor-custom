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
} from "./helpers/flaky-service.ts";

type Service = ReturnType<typeof flaky>;
const episode = { season: 1, episode: 1 };
const intro = { start_ms: 1_000, end_ms: 60_000 };
const log = evaluateModule("src/lib/skip-intro/provider-log.ts", {});
const skip = (file: string, service: Service) =>
  evaluateModule(`src/lib/skip-intro/${file}.ts`, {
    ...cacheParts,
    "@/lib/safe-fetch": { safeFetch: service.fetch },
    "@/lib/simkl/activities": { getLocalCache: () => null },
    "@/lib/config/endpoints": { HARBOR_API_BASE: "https://harbor.invalid" },
    "./provider-log": log,
  });

const databases: [string, unknown, (m: Record<string, any>, id: string) => Promise<unknown[]>][] = [
  ["introdb-app", { intro }, (m, id) => m.fetchIntroDbAppSegments(id, episode)],
  ["skipdb", { segments: { intro } }, (m, id) => m.fetchSkipDbSegments(id, episode, 1_400)],
  ["theintrodb", { intro: [intro] }, (m, id) => m.fetchIntroDbSegments(id, episode, 1_400)],
];

for (const [name, answer, load] of databases) {
  test(`${name} is asked again a minute after it was down`, async (t) => {
    t.mock.method(console, "warn", () => {});
    t.mock.timers.enable({ apis: ["Date"], now: 1_000 });
    const service = flaky(down(), json(answer));
    const module = skip(name, service);
    assert.equal((await load(module, "tt1")).length, 0);
    assert.equal((await load(module, "tt2")).length, 0);
    assert.equal(service.asked.length, 1, "a dead database is asked once a minute in all");
    t.mock.timers.tick(LATER);
    assert.equal((await load(module, "tt1")).length, 1);
  });

  test(`${name} is left alone for ten minutes when it asked for that`, async (t) => {
    t.mock.method(console, "warn", () => {});
    t.mock.timers.enable({ apis: ["Date"], now: 1_000 });
    const service = flaky(down(429), json(answer));
    const module = skip(name, service);
    await load(module, "tt1");
    t.mock.timers.tick(LATER);
    await load(module, "tt1");
    assert.equal(service.asked.length, 1);
  });
}

for (const [name, failure] of FAILURES) {
  test(`the intro of an anime is asked for again after ${name}`, async (t) => {
    t.mock.timers.enable({ apis: ["Date"], now: 1_000 });
    const results = [{ skipType: "op", interval: { startTime: 1, endTime: 90 } }];
    const service = flaky(failure, json({ found: true, results }));
    const { fetchAniSkipSegments } = skip("aniskip", service);
    assert.equal((await fetchAniSkipSegments(5, 1, 1_400)).length, 0);
    assert.equal((await fetchAniSkipSegments(5, 1, 1_400)).length, 0);
    assert.equal(service.asked.length, 1, "once a minute for an episode");
    t.mock.timers.tick(LATER);
    assert.equal((await fetchAniSkipSegments(5, 1, 1_400)).length, 1);
  });

  test(`the MAL id behind an anime is asked for again after ${name}`, async (t) => {
    t.mock.timers.enable({ apis: ["Date"], now: 1_000 });
    const page = browser(t);
    const mapping = { attributes: { externalSite: "myanimelist/anime", externalId: "5" } };
    const service = flaky(failure, json({ data: [mapping] }));
    const { kitsuToMal } = skip("aniskip", service);
    assert.equal(await kitsuToMal(1), null);
    assert.equal(await kitsuToMal(1), null);
    assert.equal(service.asked.length, 1, "once a minute for an anime");
    page.runTimers();
    assert.equal(page.disk("harbor.kitsu-to-mal.cache.v1")?.[1], undefined);
    t.mock.timers.tick(LATER);
    assert.equal(await kitsuToMal(1), 5);
  });
}

test("a missing MAL id that an earlier version saved is asked for again", async (t) => {
  browser(t, { "harbor.kitsu-to-mal.cache.v1": { 1: null, 2: 8 } });
  const service = flaky(json({ data: [] }));
  const { kitsuToMal } = skip("aniskip", service);
  await kitsuToMal(1);
  assert.equal(await kitsuToMal(2), 8);
  await kitsuToMal(1);
  assert.equal(service.asked.length, 1, "a true none holds until Harbor is closed");
});

for (const [name, failure] of FAILURES) {
  test(`the list of ads to skip is asked for again after ${name}`, async (t) => {
    t.mock.timers.enable({ apis: ["Date"], now: 1_000 });
    const service = flaky(failure);
    const { fetchAdSegments } = skip("adcorpus", service);
    await fetchAdSegments("tt1", "ih_1");
    await fetchAdSegments("tt2", "ih_1");
    assert.equal(service.asked.length, 1, "once a minute in all");
    t.mock.timers.tick(LATER);
    await fetchAdSegments("tt1", "ih_1");
    assert.equal(service.asked.length, 2);
  });
}
