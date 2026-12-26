import assert from "node:assert/strict";
import test from "node:test";
import { evaluateModule } from "./helpers/module-dom.ts";
import { LATER, browser, down, flaky, json } from "./helpers/flaky-service.ts";

const settled = () => new Promise((done) => setImmediate(done));
const good = json([{ ids: { imdb: "tt1" }, score: 81 }]);

function cards(service: ReturnType<typeof flaky>) {
  const module = evaluateModule("src/lib/providers/mdblist-batch.ts", {
    "@/lib/safe-fetch": { safeFetch: service.fetch },
  });
  module.setMdblistBatchKey("key");
  return module;
}

for (const [name, failure] of [
  ["no connection", new Error("offline")],
  ["a 503", down()],
  ["an answer that is not a list", json({ error: "busy" })],
] as const) {
  test(`the scores on cards come back a minute after ${name}`, async (t) => {
    t.mock.timers.enable({ apis: ["Date"], now: 1_000 });
    const page = browser(t);
    const service = flaky(failure, good);
    const c = cards(service);
    const ask = async () => {
      c.mdblistCardPrefetch("tt1", "movie");
      page.runTimers();
      await settled();
    };
    await ask();
    await ask();
    assert.equal(service.asked.length, 1, "a dead MDBList is asked once a minute, for all cards");
    t.mock.timers.tick(LATER);
    await ask();
    assert.equal(c.mdblistCardCached("tt1", "movie")?.score, 81);
  });
}

test("MDBList is still left alone for ten minutes after too many questions", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: 1_000 });
  const page = browser(t);
  const service = flaky(down(429), good);
  const c = cards(service);
  for (const wait of [0, LATER, 600_000]) {
    t.mock.timers.tick(wait);
    c.mdblistCardPrefetch("tt1", "movie");
    page.runTimers();
    await settled();
    assert.equal(service.asked.length, wait === 600_000 ? 2 : 1);
  }
});

test("a title without scores is asked for again after a start", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: 10_000 });
  const page = browser(t, { "harbor.mdblist.cards": { "movie:tt1": { v: null, t: 9_000 } } });
  const service = flaky(good);
  cards(service).mdblistCardPrefetch("tt1", "movie");
  page.runTimers();
  await settled();
  assert.equal(service.asked.length, 1);
});
