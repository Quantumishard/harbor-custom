import assert from "node:assert/strict";
import test from "node:test";
import { evaluateModule } from "./helpers/module-dom.ts";
import { FAILURES, LATER, cacheParts, flaky, json, turns } from "./helpers/flaky-service.ts";

const unheard = async () => {
  throw new Error("anime mapping unavailable");
};
const dubs = (
  service: ReturnType<typeof flaky>,
  kitsuToMal: () => Promise<number | null>,
  kitsuToAnilistConfirmed: () => Promise<number | null> = unheard,
) =>
  evaluateModule("src/lib/providers/anime-dub-sub.ts", {
    ...cacheParts,
    "@/lib/safe-fetch": { safeFetch: service.fetch },
    "@/lib/providers/anime-mapping": { kitsuToMal, kitsuToAnilistConfirmed },
  });

test("an anime the id services do not know is not looked up again all the time", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: 1_000 });
  const ids = flaky(null);
  const d = dubs(
    flaky(json([{ idMal: 5 }])),
    () => ids.fetch("kitsu"),
    async () => null,
  );
  for (let minute = 0; minute < 60; minute += 1) {
    d.ensureDubForAnimeId("kitsu:1");
    await turns();
    t.mock.timers.tick(LATER);
  }
  assert.equal(ids.asked.length, 1);
});

for (const [name, failure] of FAILURES) {
  test(`the dub badges come back after ${name}`, async (t) => {
    t.mock.timers.enable({ apis: ["Date"], now: 1_000 });
    const service = flaky(failure, json([{ idMal: 5 }]));
    const d = dubs(service, async () => null);
    for (let card = 0; card < 40; card++) {
      d.ensureDubSet();
      if (card % 10 === 0) await turns();
    }
    await turns();
    assert.equal(service.asked.length, 1, "forty cards ask a dead feed once a minute");
    assert.equal(d.animeHasDub("mal:5"), false);
    t.mock.timers.tick(LATER);
    d.ensureDubSet();
    await turns();
    assert.equal(d.animeHasDub("mal:5"), true);
  });
}

test("an anime whose id could not be found is looked up again after a minute", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: 1_000 });
  const ids = flaky(null, 5);
  const d = dubs(flaky(json([{ idMal: 5 }])), () => ids.fetch("kitsu"));
  d.ensureDubForAnimeId("kitsu:1");
  await turns();
  d.ensureDubForAnimeId("kitsu:1");
  await turns();
  assert.equal(ids.asked.length, 1);
  t.mock.timers.tick(LATER);
  d.ensureDubForAnimeId("kitsu:1");
  await turns();
  assert.equal(d.animeHasDub("kitsu:1"), true);
});
