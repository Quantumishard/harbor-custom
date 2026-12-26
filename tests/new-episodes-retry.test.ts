import assert from "node:assert/strict";
import test from "node:test";
import { evaluateModule } from "./helpers/module-dom.ts";
import { LATER, flaky } from "./helpers/flaky-service.ts";

const DAY = 86_400_000;
const iso = (day: number) => new Date(day * DAY).toISOString();
const show = { _id: "tt1", type: "series", name: "Show", state: { lastWatched: iso(90) } };
const withNew = { videos: [{ season: 1, episode: 2, released: iso(95) }] };
const setUp = (t: any, ...answers: unknown[]) => {
  t.mock.timers.enable({ apis: ["Date"], now: 100 * DAY });
  const cinemeta = flaky(...answers);
  const page = evaluateModule("src/lib/new-episodes.ts", {
    "@/lib/cinemeta": { meta: cinemeta.fetch },
    "@/lib/manual-watched": { manualWatchedState: () => undefined },
    "@/lib/storage-recovery": {},
  });
  return { ...page, cinemeta } as any;
};

test("the count of new episodes comes back after a failed answer", async (t) => {
  const { hasNewEpisode, cinemeta } = setUp(t, null, withNew);
  assert.equal(await hasNewEpisode(show), 0);
  assert.equal(await hasNewEpisode(show), 0);
  assert.equal(cinemeta.asked.length, 1, "not again within the minute");
  t.mock.timers.tick(LATER);
  assert.equal(await hasNewEpisode(show), 1);
});

test("the list of new episodes comes back after a failed answer", async (t) => {
  const { newEpisodesFor, cinemeta } = setUp(t, null, withNew);
  assert.deepEqual(await newEpisodesFor(show), []);
  assert.deepEqual(await newEpisodesFor(show), []);
  assert.equal(cinemeta.asked.length, 1, "not again within the minute");
  t.mock.timers.tick(LATER);
  assert.equal((await newEpisodesFor(show))[0].episode, 2);
});

test("a show with nothing new is not asked for every minute", async (t) => {
  const { hasNewEpisode, newEpisodesFor, cinemeta } = setUp(t, { videos: [] });
  for (let i = 0; i < 2; i++) {
    assert.equal(await hasNewEpisode(show), 0);
    assert.deepEqual(await newEpisodesFor(show), []);
    t.mock.timers.tick(LATER);
  }
  assert.equal(cinemeta.asked.length, 2, "once for each of the two");
});
