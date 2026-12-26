import assert from "node:assert/strict";
import test from "node:test";
import { evaluateModule, quietImports } from "./helpers/module-dom.ts";
import { FAILURES, LATER, cacheParts, flaky, json } from "./helpers/flaky-service.ts";

const film = { id: "tt1", type: "movie", name: "Film" };
const show = { id: "tt2", type: "series", name: "Film Show" };

const titles = (cinemeta: ReturnType<typeof flaky>) => {
  const { searchTitleCandidates } = evaluateModule("src/lib/subtitles/title-search.ts", {
    ...cacheParts,
    "@/lib/search": evaluateModule(
      "src/lib/search.ts",
      quietImports({ ...cacheParts, "@/lib/safe-fetch": { safeFetch: cinemeta.fetch } }),
    ),
    "@/lib/providers/jikan": { stripFranchiseSuffix: (title: string) => title },
  });
  return async () => (await searchTitleCandidates("Film")).length as number;
};
const isMovies = (url: string) => url.includes("/movie/");

for (const [how, failure] of FAILURES)
  test(`the half of a title search that did not come is asked for again after ${how}`, async (t) => {
    t.mock.timers.enable({ apis: ["Date"], now: 1_000 });
    let up = false;
    const cinemeta = flaky((url: string) => {
      if (!isMovies(url)) return json({ metas: [show] });
      if (up) return json({ metas: [film] });
      if (failure instanceof Error) throw failure;
      return failure;
    });
    const found = titles(cinemeta);
    assert.equal(await found(), 1);
    up = true;
    assert.equal(await found(), 1);
    assert.equal(cinemeta.asked.length, 2, "not again within the minute");
    t.mock.timers.tick(LATER);
    assert.equal(await found(), 2);
    t.mock.timers.tick(LATER);
    assert.equal(await found(), 2);
    assert.equal(cinemeta.asked.length, 4, "a whole answer is kept");
  });

test("a film without a series of its name is searched for once", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: 1_000 });
  const cinemeta = flaky((url: string) => json({ metas: isMovies(url) ? [film] : [] }));
  const found = titles(cinemeta);
  for (let minute = 0; minute < 10; minute += 1) {
    assert.equal(await found(), 1);
    t.mock.timers.tick(LATER);
  }
  assert.equal(cinemeta.asked.length, 2);
});
