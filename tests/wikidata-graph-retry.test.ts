import assert from "node:assert/strict";
import test from "node:test";
import { evaluateModule } from "./helpers/module-dom.ts";
import { LATER, browser, cacheParts, down, flaky, json } from "./helpers/flaky-service.ts";

const KEY = "harbor.graph.wikidata.v3";
const film = {
  other: { value: "http://www.wikidata.org/entity/Q1" },
  otherLabel: { value: "Spione" },
  tmdb: { value: "12" },
  shared: { value: "4" },
  who: { value: "Fritz Lang | Thea von Harbou" },
};
const rows = (...bindings: unknown[]) => json({ results: { bindings } });
const isCrew = (url: string) => decodeURIComponent(url).includes("?shared");
const DAY = 24 * 60 * LATER;
const book = {
  src: { value: "http://www.wikidata.org/entity/Q2" },
  srcLabel: { value: "Spies" },
  authors: { value: "Thea von Harbou" },
};

const graph = (service: ReturnType<typeof flaky>) =>
  evaluateModule("src/lib/providers/wikidata-graph.ts", {
    ...cacheParts,
    "../cache": cacheParts["@/lib/cache"],
    "../recent-failures": cacheParts["@/lib/recent-failures"],
    "@/lib/safe-fetch": { safeFetch: service.fetch },
  }).fetchGraph as (id: string) => Promise<{ crew: unknown[]; family: unknown }>;

test("what the crew also made comes back when only that question failed", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: 1_000 });
  const page = browser(t);
  let up = false;
  const service = flaky((url: string) => (!isCrew(url) ? rows() : up ? rows(film) : down()));
  const load = graph(service);
  assert.equal((await load("tt1")).crew.length, 0);
  await load("tt1");
  assert.equal(service.asked.length, 3, "the three questions are asked once a minute");
  page.runTimers();
  up = true;
  assert.equal(page.disk(KEY)?.tt1, undefined, "half an answer is not saved for a month");
  t.mock.timers.tick(LATER);
  assert.equal((await load("tt1")).crew.length, 1);
  page.runTimers();
  assert.equal(page.disk(KEY).tt1.crew.length, 1);
});

test("only the part that is missing is asked for again, once, and then not for a day", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: 1_000 });
  const page = browser(t);
  let slow = isCrew;
  const service = flaky((url: string) =>
    slow(url) ? down() : isCrew(url) ? rows(film) : rows(book),
  );
  const load = graph(service);
  assert.ok((await load("tt1")).family);
  slow = () => true;
  t.mock.timers.tick(LATER);
  assert.ok((await load("tt1")).family, "a poorer half does not replace it");
  assert.equal(service.asked.length, 4, "three questions, then the one that failed");
  for (let minute = 0; minute < 30; minute += 1) {
    t.mock.timers.tick(LATER);
    await load("tt1");
  }
  page.runTimers();
  assert.ok((await graph(service)("tt1")).family, "also after a restart");
  assert.equal(service.asked.length, 4);
  slow = () => false;
  t.mock.timers.tick(DAY);
  const whole = await load("tt1");
  assert.ok(whole.family);
  assert.equal(whole.crew.length, 1);
});

for (const crewFirst of [false, true])
  test(`half an answer from an earlier start is not lost (${crewFirst ? "crew" : "book"})`, async (t) => {
    t.mock.timers.enable({ apis: ["Date"], now: 1_000 });
    const page = browser(t);
    let slow = (url: string) => isCrew(url) !== crewFirst;
    const service = flaky((url: string) =>
      slow(url) ? down() : isCrew(url) ? rows(film) : rows(book),
    );
    const load = graph(service);
    await load("tt1");
    t.mock.timers.tick(LATER);
    await load("tt1");
    page.runTimers();
    t.mock.timers.tick(DAY);
    slow = (url) => isCrew(url) === crewFirst;
    const later = await graph(service)("tt1");
    assert.ok(later.family);
    assert.equal(later.crew.length, 1);
  });

test("half an answer does not wait another day when nothing could be asked", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: 1_000 });
  browser(t);
  let slow = isCrew;
  const service = flaky((url: string) =>
    slow(url) ? down() : isCrew(url) ? rows(film) : rows(book),
  );
  const load = graph(service);
  await load("tt1");
  t.mock.timers.tick(LATER);
  await load("tt1");
  slow = () => true;
  t.mock.timers.tick(DAY);
  assert.ok((await load("tt1")).family, "what was known stays");
  slow = () => false;
  t.mock.timers.tick(LATER);
  assert.equal((await load("tt1")).crew.length, 1);
});

test("a dead Wikidata is asked less and less often for a title", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: 1_000 });
  browser(t);
  let up = false;
  const service = flaky((url: string) => (up && isCrew(url) ? rows(film) : up ? rows() : down()));
  const load = graph(service);
  for (let minute = 0; minute < 40; minute += 1) {
    await load("tt1");
    t.mock.timers.tick(LATER);
  }
  assert.equal(service.asked.length, 5 * 3);
  up = true;
  t.mock.timers.tick(15 * LATER);
  assert.equal((await load("tt1")).crew.length, 1, "an outage is not kept for a day");
});

test("a dead Wikidata is asked once a minute for a title", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: 1_000 });
  browser(t);
  const service = flaky(down());
  const load = graph(service);
  await load("tt1");
  await load("tt1");
  assert.equal(service.asked.length, 3);
});
