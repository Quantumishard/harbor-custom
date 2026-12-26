import assert from "node:assert/strict";
import test from "node:test";
import { evaluateModule } from "./helpers/module-dom.ts";
import { FAILURES, LATER, cacheParts, flaky, json } from "./helpers/flaky-service.ts";

const film = { meta: { id: "tt1", type: "movie" }, imdbId: "tt1" };
const language = (tmdb: ReturnType<typeof flaky>, wikidata: ReturnType<typeof flaky>) =>
  evaluateModule("src/lib/providers/original-language.ts", {
    ...cacheParts,
    "@/lib/providers/imdbapi/imdbapi-details": { imdbapiOriginalLanguage: async () => "" },
    "@/lib/providers/tmdb/tmdb-client": { get: tmdb.fetch },
    "@/lib/safe-fetch": { safeFetch: wikidata.fetch },
    "@/lib/subtitles/language": { isKnownLanguage: () => true, normalizeLang: (x: string) => x },
  }).resolveOriginalLanguage as (input: unknown) => Promise<string>;

test("the original language comes back after TMDB did not answer", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: 1_000 });
  const tmdb = flaky(null, { movie_results: [{ original_language: "de" }] });
  const load = language(tmdb, flaky(json({})));
  const input = { ...film, tmdbKey: "key" };
  assert.equal(await load(input), "");
  assert.equal(await load(input), "");
  assert.equal(tmdb.asked.length, 1, "once a minute for a title");
  t.mock.timers.tick(LATER);
  assert.equal(await load(input), "de");
});

for (const [name, failure] of FAILURES) {
  test(`the original language comes back after ${name} at Wikidata`, async (t) => {
    t.mock.timers.enable({ apis: ["Date"], now: 1_000 });
    const answer = json({ results: { bindings: [{ iso1: { value: "de" } }] } });
    const wikidata = flaky(failure, answer);
    const load = language(flaky(null), wikidata);
    const input = { ...film, tmdbKey: "" };
    assert.equal(await load(input), "");
    assert.equal(await load(input), "");
    assert.equal(wikidata.asked.length, 1, "once a minute for a title");
    t.mock.timers.tick(LATER);
    assert.equal(await load(input), "de");
  });
}

test("a title without a known language is not asked for again", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: 1_000 });
  const wikidata = flaky(json({ results: { bindings: [] } }));
  const load = language(flaky(null), wikidata);
  await load({ ...film, tmdbKey: "" });
  t.mock.timers.tick(LATER);
  await load({ ...film, tmdbKey: "" });
  assert.equal(wikidata.asked.length, 1);
});
