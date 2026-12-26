import assert from "node:assert/strict";
import test from "node:test";
import { evaluateModule } from "./helpers/module-dom.ts";
import { FAILURES, LATER, cacheParts, down, flaky, json } from "./helpers/flaky-service.ts";

const title = { id: "tt1", type: "movie", spokenLanguages: [{ code: "de" }] };
const credits = { credits: [{ category: "actress", name: { displayName: "Brigitte Helm" } }] };
const imdb = (service: ReturnType<typeof flaky>) =>
  evaluateModule("src/lib/providers/imdbapi/imdbapi-details.ts", {
    ...cacheParts,
    "@/lib/safe-fetch": { safeFetch: service.fetch },
    "@/lib/metadata-policy": { addonOnlyMetadata: () => false },
  });

for (const [name, failure] of FAILURES) {
  test(`a title's language is asked for again after ${name}`, async (t) => {
    t.mock.timers.enable({ apis: ["Date"], now: 1_000 });
    const service = flaky(failure, json(title));
    const { imdbapiOriginalLanguage: language } = imdb(service);
    assert.equal(await language("tt1"), "");
    assert.equal(await language("tt1"), "");
    assert.equal(service.asked.length, 1, "once a minute for a title");
    t.mock.timers.tick(LATER);
    assert.equal(await language("tt1"), "de");
  });
}

test("details whose cast could not be read get it the next time", async () => {
  let up = false;
  const service = flaky((url: string) =>
    !url.endsWith("/credits") ? json(title) : up ? json(credits) : down(),
  );
  const { imdbapiDetails } = imdb(service);
  assert.equal((await imdbapiDetails("tt1")).cast.length, 0);
  up = true;
  assert.equal((await imdbapiDetails("tt1")).cast[0]?.name, "Brigitte Helm");
  const asked = service.asked.length;
  await imdbapiDetails("tt1");
  assert.equal(service.asked.length, asked);
});

test("an episode whose list could not be read does not keep the series' cast", async () => {
  const series = { ...title, type: "tvSeries" };
  const list = { episodes: [{ id: "tt2", season: "1", episodeNumber: 1 }] };
  let up = false;
  const service = flaky((url: string) => {
    if (url.endsWith("/episodes")) return up ? json(list) : down();
    if (url.endsWith("/credits")) return json(url.includes("tt2") ? credits : { credits: [] });
    return json(series);
  });
  const { imdbapiDetails } = imdb(service);
  assert.equal((await imdbapiDetails("tt1", 1, 1)).cast.length, 0);
  up = true;
  assert.equal((await imdbapiDetails("tt1", 1, 1)).cast[0]?.name, "Brigitte Helm");
});
