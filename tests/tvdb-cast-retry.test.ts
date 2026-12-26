import assert from "node:assert/strict";
import test from "node:test";
import { evaluateModule } from "./helpers/module-dom.ts";
import { FAILURES, LATER, cacheParts, flaky, json } from "./helpers/flaky-service.ts";

const actor = { peopleType: "Actor", personName: "Brigitte Helm", name: "Maria", peopleId: 3 };
const service = (first: unknown) => {
  let failed = false;
  return flaky((url: string) => {
    if (!failed) {
      failed = true;
      return first;
    }
    return url.includes("remoteid")
      ? json({ data: [{ movie: { id: 9 }, series: { id: 9 } }] })
      : json({ data: { characters: [actor] } });
  });
};
const cast = (tvdb: ReturnType<typeof flaky>, kitsuToTvdb: () => Promise<number | null>) =>
  evaluateModule("src/lib/providers/tvdb-cast.ts", {
    ...cacheParts,
    "@/lib/safe-fetch": { safeFetch: tvdb.fetch },
    "@/lib/config/endpoints": { HARBOR_TVDB_BASE: "https://tvdb.invalid" },
    "./anime-mapping": { kitsuToTvdb },
  }).fetchTvdbCast as (opts: unknown) => Promise<{ name: string }[]>;

for (const [name, failure] of FAILURES) {
  test(`the cast comes back after ${name} while the title was looked up`, async (t) => {
    t.mock.timers.enable({ apis: ["Date"], now: 1_000 });
    const tvdb = service(failure);
    const load = cast(tvdb, async () => null);
    const film = { imdb: "tt1", type: "movie" };
    assert.deepEqual(await load(film), []);
    assert.deepEqual(await load(film), []);
    assert.equal(tvdb.asked.length, 1, "once a minute for a title");
    t.mock.timers.tick(LATER);
    assert.equal((await load(film))[0]?.name, "Brigitte Helm");
  });
}

test("the cast of an anime comes back when its TVDB id could not be found at first", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: 1_000 });
  const ids = flaky(null, 9);
  const load = cast(flaky(json({ data: { characters: [actor] } })), () => ids.fetch("kitsu"));
  const anime = { kitsuId: 5, type: "series" };
  assert.deepEqual(await load(anime), []);
  assert.deepEqual(await load(anime), []);
  assert.equal(ids.asked.length, 1);
  t.mock.timers.tick(LATER);
  assert.equal((await load(anime))[0]?.name, "Brigitte Helm");
});
