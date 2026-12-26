// @ts-expect-error Node test types are intentionally outside the browser-only tsconfig.
import assert from "node:assert/strict";
// @ts-expect-error Node test types are intentionally outside the browser-only tsconfig.
import test from "node:test";
import * as React from "react";
import { cacheParts } from "./helpers/flaky-service.ts";
import { evaluateModule, withDomPage } from "./helpers/module-dom.ts";

type Answer = { imdbRating?: string } | null;

/** The module with a Cinemeta that answers when the test says so. */
function cinemeta() {
  const waiting = new Map<string, { answer: (meta: Answer) => void; fail: () => void }>();
  const asked: string[] = [];
  const module = evaluateModule("src/lib/providers/cinemeta-rating.ts", {
    ...cacheParts,
    "@/lib/cinemeta": {
      meta: (_kind: string, id: string) =>
        new Promise<Answer>((answer, fail) => {
          asked.push(id);
          waiting.set(id, { answer, fail: () => fail(new Error("offline")) });
        }),
    },
    "@/lib/request-scheduler": {
      createRequestScheduler: () => ({
        schedule: (_key: string, task: () => Promise<unknown>) => task(),
      }),
    },
  });
  return { ...module, waiting, asked } as typeof module & {
    waiting: typeof waiting;
    asked: string[];
  };
}

/** What a card that waits for the title's rating was given, frame by frame. */
async function watch(
  id: string,
  run: (c: ReturnType<typeof cinemeta>, seen: unknown[], act: Act) => Promise<void>,
) {
  const c = cinemeta();
  const seen: unknown[] = [];
  function Card() {
    seen.push(c.useCinemetaRating(id));
    return null;
  }
  await withDomPage(async ({ render, act }) => {
    await render(React.createElement(Card));
    await run(c, seen, act);
  });
}
type Act = (run: () => void | Promise<void>) => Promise<void>;

test("a rating is unknown until Cinemeta has answered, and null when it has none", async () => {
  for (const [answer, rating] of [
    [{ imdbRating: "7.9" }, "7.9"],
    [{}, null],
    [null, null],
  ] as [Answer, string | null][]) {
    await watch("tt1", async (c, seen, act) => {
      await act(() => c.cinemetaRatingPrefetch("tt1", "movie"));
      assert.equal(seen.at(-1), undefined);
      await act(() => c.waiting.get("tt1")!.answer(answer));
      assert.equal(seen.at(-1), rating);
      assert.equal(c.cinemetaRatingCached("tt1"), rating);
    });
  }
  await watch("tt1", async (c, seen, act) => {
    await act(() => c.cinemetaRatingPrefetch("tt1", "movie"));
    await act(() => c.waiting.get("tt1")!.fail());
    assert.equal(seen.at(-1), null);
  });
});

test("nobody waits longer than five seconds, but a late rating still counts", async (t: {
  mock: { timers: { enable(o: { apis: string[] }): void; tick(ms: number): void } };
}) => {
  await watch("tt1", async (c, seen, act) => {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    await act(() => c.cinemetaRatingPrefetch("tt1", "movie"));
    await act(() => t.mock.timers.tick(4999));
    assert.equal(seen.at(-1), undefined);
    await act(() => t.mock.timers.tick(1));
    assert.equal(seen.at(-1), null);
    // The request goes on; no second one is made for it.
    await act(() => c.cinemetaRatingPrefetch("tt1", "movie"));
    assert.deepEqual(c.asked, ["tt1"]);
    await act(() => c.waiting.get("tt1")!.answer({ imdbRating: "7.9" }));
    assert.equal(seen.at(-1), "7.9");
  });
});

test("an answer in time is not taken back when the five seconds are over", async (t: {
  mock: { timers: { enable(o: { apis: string[] }): void; tick(ms: number): void } };
}) => {
  await watch("tt1", async (c, seen, act) => {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    await act(() => c.cinemetaRatingPrefetch("tt1", "movie"));
    await act(() => c.waiting.get("tt1")!.answer({ imdbRating: "7.9" }));
    await act(() => t.mock.timers.tick(10_000));
    assert.equal(seen.at(-1), "7.9");
  });
});

test("a rating that could not be read is asked for again after a minute", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: 1_000 });
  for (const failed of ["no connection", "no answer"]) {
    const c = cinemeta();
    c.cinemetaRatingPrefetch("tt1", "movie");
    if (failed === "no connection") c.waiting.get("tt1")!.fail();
    else c.waiting.get("tt1")!.answer(null);
    await new Promise((done) => setImmediate(done));
    c.cinemetaRatingPrefetch("tt1", "movie");
    assert.equal(c.asked.length, 1, "forty cards of a title ask a dead server once a minute");
    assert.equal(c.cinemetaRatingCached("tt1"), null);
    t.mock.timers.tick(61_000);
    c.cinemetaRatingPrefetch("tt1", "movie");
    assert.equal(c.cinemetaRatingCached("tt1"), null, "a card does not go back to waiting");
    c.waiting.get("tt1")!.answer({ imdbRating: "8.3" });
    await new Promise((done) => setImmediate(done));
    assert.equal(c.cinemetaRatingCached("tt1"), "8.3");
  }
});

test("a title without a rating is not asked for again", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: 1_000 });
  const c = cinemeta();
  c.cinemetaRatingPrefetch("tt1", "movie");
  c.waiting.get("tt1")!.answer({});
  await new Promise((done) => setImmediate(done));
  t.mock.timers.tick(61_000);
  c.cinemetaRatingPrefetch("tt1", "movie");
  assert.equal(c.asked.length, 1);
});
