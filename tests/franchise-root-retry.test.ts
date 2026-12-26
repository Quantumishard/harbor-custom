import assert from "node:assert/strict";
import test from "node:test";
import { evaluateModule } from "./helpers/module-dom.ts";
import { LATER, browser, cacheParts, flaky } from "./helpers/flaky-service.ts";

const KEY = "harbor.animefranchiseroot.v2";
const prequel = (id: number) => [
  { role: "prequel", meta: { id: `kitsu:${id}`, type: "series", releaseInfo: "2010" } },
];

const roots = (
  related: ReturnType<typeof flaky>,
  imdbToKitsu = async () => null as number | null,
) =>
  evaluateModule("src/lib/providers/anime-franchise-root.ts", {
    ...cacheParts,
    "@/lib/anime-cw-ids": { getAnimeCwId: () => null },
    "./anime-mapping": { imdbToKitsu, externalToKitsu: async () => null },
    "./kitsu": {
      kitsuRelated: async (id: number) => (await related.fetch(id)) ?? [],
      kitsuRelatedOrNull: related.fetch,
      parseKitsuId: (id: string) => Number(/^kitsu:(\d+)/.exec(id)?.[1]) || null,
    },
    "@/lib/streams/anime-identity-core": { isScopedSplitFranchiseRoot: () => false },
  }).franchiseRoot as (id: string) => Promise<string>;

test("a season finds its first season again after Kitsu did not answer", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: 1_000 });
  const page = browser(t);
  const kitsu = flaky(null, prequel(1), []);
  const root = roots(kitsu);
  assert.equal(await root("kitsu:2"), "kitsu:2");
  assert.equal(await root("kitsu:2"), "kitsu:2");
  assert.equal(kitsu.asked.length, 1, "a dead Kitsu is asked once a minute for a title");
  page.runTimers();
  assert.equal(page.disk(KEY), null, "the wrong first season is not saved for a month");
  t.mock.timers.tick(LATER);
  assert.equal(await root("kitsu:2"), "kitsu:1");
  page.runTimers();
  assert.equal(page.disk(KEY).m["kitsu:2"], "kitsu:1");
});

test("a walk that was cut off halfway gives the best season so far, for a minute", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: 1_000 });
  browser(t);
  const kitsu = flaky(prequel(2), null, prequel(2), prequel(1), []);
  const root = roots(kitsu);
  assert.equal(await root("kitsu:3"), "kitsu:2");
  assert.equal(await root("kitsu:3"), "kitsu:2");
  t.mock.timers.tick(LATER);
  assert.equal(await root("kitsu:3"), "kitsu:1");
});

test("a title whose Kitsu id could not be found is looked up again", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: 1_000 });
  const page = browser(t);
  const ids = flaky(null, 5);
  const root = roots(flaky([]), () => ids.fetch("imdb"));
  assert.equal(await root("tt1"), "tt1");
  assert.equal(await root("tt1"), "tt1");
  assert.equal(ids.asked.length, 1);
  page.runTimers();
  assert.equal(page.disk(KEY), null);
  t.mock.timers.tick(LATER);
  assert.equal(await root("tt1"), "kitsu:5");
});
