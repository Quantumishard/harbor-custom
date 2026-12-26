import assert from "node:assert/strict";
import test from "node:test";
import { evaluateModule, quietImports } from "./helpers/module-dom.ts";
import { LATER, flaky } from "./helpers/flaky-service.ts";

const DAY = 86_400_000;
const iso = (ms: number) => new Date(ms).toISOString();
const setUp = (t: any, ...answers: unknown[]) => {
  t.mock.timers.enable({ apis: ["Date"], now: 100 * DAY });
  const episodes = flaky(...answers);
  const { resurfaceCandidates } = evaluateModule(
    "src/lib/cw-resurface.ts",
    quietImports({ "@/lib/series-episodes": { fetchAdjacentEpisodes: episodes.fetch } }),
  );
  const show = {
    _id: "tt1",
    type: "series",
    name: "Show",
    state: { season: 1, episode: 2, flaggedWatched: 1, lastWatched: iso(99 * DAY) },
  };
  const card = async () =>
    (
      await resurfaceCandidates([show], new Set(), {
        tmdbKey: "",
        animeMode: "all",
        animeCwEnd: "timer",
      })
    ).get("tt1");
  return { card, episodes };
};

test("a show whose episode list did not come is not caught up for six hours", async (t) => {
  const next = { season: 1, episode: 3, airDate: iso(98 * DAY) };
  const { card, episodes } = setUp(t, { prev: null, next: null }, { prev: {}, next });
  assert.equal((await card()).caughtUp, true);
  await card();
  assert.equal(episodes.asked.length, 1, "not again within the minute");
  t.mock.timers.tick(LATER);
  assert.equal((await card()).episode, 3);
});

test("a show with nothing after its last episode stays caught up", async (t) => {
  const { card, episodes } = setUp(t, { prev: { season: 1, episode: 1 }, next: null });
  assert.equal((await card()).caughtUp, true);
  t.mock.timers.tick(LATER);
  assert.equal((await card()).caughtUp, true);
  assert.equal(episodes.asked.length, 1);
});
