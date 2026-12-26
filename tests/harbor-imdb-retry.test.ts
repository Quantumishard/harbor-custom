import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { evaluateModule, quietImports } from "./helpers/module-dom.ts";
import { FAILURES, LATER, cacheParts, down, flaky, json } from "./helpers/flaky-service.ts";

const BUSY: typeof FAILURES = [...FAILURES, ["too many questions", down(429)]];

function harbor(t: TestContext, server: ReturnType<typeof flaky>) {
  t.mock.timers.enable({ apis: ["Date"], now: Date.UTC(2026, 9, 10) });
  t.mock.method(globalThis, "fetch", server.fetch);
  return evaluateModule(
    "src/lib/providers/harbor-imdb.ts",
    quietImports({
      ...cacheParts,
      "@/lib/metadata-policy": { addonOnlyMetadata: () => false },
      "@/lib/config/endpoints": { HARBOR_API_BASE: "" },
      "@/lib/safe-fetch": { safeFetch: server.fetch },
    }),
  );
}

/** The minutes at which a place that is drawn again every minute asks. */
async function minutesAsked(
  t: TestContext,
  server: ReturnType<typeof flaky>,
  draw: () => Promise<unknown>,
) {
  const minutes: number[] = [];
  for (let minute = 0; minute < 40; minute += 1) {
    const before = server.asked.length;
    await draw();
    if (server.asked.length > before) minutes.push(minute);
    t.mock.timers.tick(LATER);
  }
  return minutes;
}

for (const [name, failure] of BUSY) {
  test(`a title's IMDb rating comes back a minute after ${name}`, async (t) => {
    const server = flaky(failure, json({ rating: 8.2 }));
    const { harborImdbTitle, harborImdbTitleCached } = harbor(t, server);
    assert.equal(await harborImdbTitle("tt1"), null);
    assert.equal(harborImdbTitleCached("tt1"), undefined, "nobody said that it has none");
    assert.equal(await harborImdbTitle("tt1"), null);
    assert.equal(server.asked.length, 1, "not again within the minute");
    t.mock.timers.tick(LATER);
    assert.equal(await harborImdbTitle("tt1"), 8.2);
    assert.equal(harborImdbTitleCached("tt1"), 8.2);
  });

  test(`a title's IMDb rating is asked for less and less often after ${name}`, async (t) => {
    const server = flaky(failure);
    const { harborImdbTitle } = harbor(t, server);
    const minutes = await minutesAsked(t, server, () => harborImdbTitle("tt1"));
    assert.deepEqual(minutes, [0, 1, 6, 21, 36]);
  });
}

for (const [name, none] of [
  ["says 404", down(404)],
  ["answers without one", json({ rating: null })],
] as const)
  test(`a title has no IMDb rating when the server ${name}`, async (t) => {
    const server = flaky(none);
    const { harborImdbTitle, harborImdbTitleCached } = harbor(t, server);
    assert.deepEqual(await minutesAsked(t, server, () => harborImdbTitle("tt1")), [0]);
    assert.equal(harborImdbTitleCached("tt1"), null);
  });

test("the ratings of a season are asked for less and less often", async (t) => {
  const server = flaky(down());
  const { harborImdbEpisodes } = harbor(t, server);
  const minutes = await minutesAsked(t, server, () => harborImdbEpisodes("tt1"));
  assert.deepEqual(minutes, [0, 1, 6, 21, 36]);
});

test("the advice for parents comes back after a failure", async (t) => {
  const advice = [{ category: "Violence", severity: "Mild" }];
  let up = false;
  const server = flaky(() => (up ? json({ categories: advice }) : down()));
  const { harborImdbParental } = harbor(t, server);
  assert.deepEqual(await harborImdbParental("tt1"), []);
  const asked = server.asked.length;
  assert.deepEqual(await harborImdbParental("tt1"), []);
  assert.equal(server.asked.length, asked, "not again within the minute");
  up = true;
  t.mock.timers.tick(LATER);
  assert.deepEqual(await harborImdbParental("tt1"), advice);
});
