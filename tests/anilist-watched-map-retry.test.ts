import assert from "node:assert/strict";
import test from "node:test";
import { evaluateModule } from "./helpers/module-dom.ts";
import { LATER, cacheParts, flaky } from "./helpers/flaky-service.ts";

const list = [
  { entries: [{ status: "CURRENT", progress: 3, media: { id: 7, idMal: null, episodes: 12 } }] },
];
const unheard = new Error("anime mapping unavailable");
const setUp = (t: any, lists: ReturnType<typeof flaky>, ids = flaky(7), mal = flaky(null)) => {
  t.mock.timers.enable({ apis: ["Date"], now: 1_000 });
  const { loadAnilistWatchedMap } = evaluateModule("src/lib/anilist/watched-map.ts", {
    ...cacheParts,
    "./session": { getSession: () => ({ userId: 1 }), subscribeSession: () => {} },
    "./lists": { fetchMediaListCollection: lists.fetch },
    "@/lib/providers/anime-mapping": { kitsuToAnilistConfirmed: ids.fetch, kitsuToMal: mal.fetch },
  });
  return async (id: string) => (await loadAnilistWatchedMap([id])).get(id)?.size ?? 0;
};

test("the watched marks of an AniList list come back a minute after a failure", async (t) => {
  const lists = flaky(new Error("offline"), list);
  const watched = setUp(t, lists);
  assert.equal(await watched("anilist:7"), 0);
  assert.equal(await watched("anilist:7"), 0);
  assert.equal(lists.asked.length, 1, "not again within the minute");
  t.mock.timers.tick(LATER);
  assert.equal(await watched("anilist:7"), 3);
});

test("a list that cannot be read again does not take the marks away", async (t) => {
  const watched = setUp(t, flaky(list, new Error("offline")));
  assert.equal(await watched("anilist:7"), 3);
  t.mock.timers.tick(3 * LATER);
  assert.equal(await watched("anilist:7"), 3);
});

test("an anime the id services do not know is not looked up again", async (t) => {
  const ids = flaky(null);
  const mal = flaky(null);
  const watched = setUp(t, flaky(list), ids, mal);
  for (let minute = 0; minute < 10; minute += 1) {
    assert.equal(await watched("kitsu:1"), 0);
    t.mock.timers.tick(LATER);
  }
  assert.equal(ids.asked.length, 1);
  assert.equal(mal.asked.length, 1);
});

for (const [what, anilist] of [
  ["did not come either", unheard],
  ["is not in the list", 4],
] as const)
  test(`a MAL id that did not come is looked up again when the AniList id ${what}`, async (t) => {
    const entry = { status: "CURRENT", progress: 3, media: { id: 8, idMal: 9, episodes: 12 } };
    const watched = setUp(t, flaky([{ entries: [entry] }]), flaky(anilist), flaky(null, 9));
    assert.equal(await watched("kitsu:1"), 0);
    t.mock.timers.tick(LATER);
    assert.equal(await watched("kitsu:1"), 3);
  });

test("an anime whose ids did not come is looked up again a minute later", async (t) => {
  const ids = flaky(unheard, 7);
  const watched = setUp(t, flaky(list), ids);
  assert.equal(await watched("kitsu:1"), 0);
  assert.equal(await watched("kitsu:1"), 0);
  assert.equal(ids.asked.length, 1, "not again within the minute");
  t.mock.timers.tick(LATER);
  assert.equal(await watched("kitsu:1"), 3);
  t.mock.timers.tick(LATER);
  await watched("kitsu:1");
  assert.equal(ids.asked.length, 2, "a known id is kept");
});
