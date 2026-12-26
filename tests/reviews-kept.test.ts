import assert from "node:assert/strict";
import test from "node:test";
import { turns } from "./helpers/flaky-service";
import {
  HOUR,
  bringIn,
  getRating,
  harborRuns,
  oneAccount,
  other,
  rate,
  target,
  unrate,
} from "./helpers/rating-accounts";

// jsdom says with an exception of its own window that the storage is full.
Object.assign(globalThis, { DOMException: window.DOMException });

type Me = ReturnType<typeof oneAccount>;
const twice = <T>(value: T) => [value, value];

/** Without a connection a change stays on this PC, and whoever makes it hears about it. */
async function offline(me: Me, change: () => Promise<unknown>) {
  me.state.answers = false;
  await assert.rejects(change());
  me.state.answers = true;
}

/** More than fit into two requests. */
const many = (score: number) =>
  Array.from({ length: 450 }, (_, i) => ({ ...target, itemKey: `tt${i}`, score }));

/** A rating of the account is changed here while there is no connection. */
async function ratedOffline(me: Me) {
  await rate(target, 6, { review: "Too long." });
  await offline(me, () => rate(target, 9, { review: "Better the second time." }));
}

test("a new score alone leaves the written review alone", async (t) => {
  const me = oneAccount(t);
  await rate(target, 6, { review: "Too long.", spoiler: true });
  await rate(target, 8);
  assert.deepEqual(me.both(), twice([8, "Too long.", true]));
  await rate(target, 8, { review: "" });
  assert.deepEqual(me.both(), twice([8, "", false]));
});

test("a new score alone leaves a review alone that was written on another PC", async (t) => {
  const me = oneAccount(t);
  await rate(target, 6);
  me.elsewhere({ score: 6, review: "From the other PC.", spoiler: true });
  await rate(target, 8);
  assert.deepEqual(me.both(), twice([8, "From the other PC.", true]));

  me.elsewhere({ score: 8, review: "Changed there." });
  t.mock.timers.tick(2 * HOUR);
  await offline(me, () => rate(target, 3));
  await harborRuns(t);
  assert.deepEqual(me.both(), twice([3, "Changed there.", false]), "also when it waited here");
});

test("a review that waits here stays with a new score", async (t) => {
  const me = oneAccount(t);
  await ratedOffline(me);
  await rate(target, 10);
  assert.deepEqual(me.both(), twice([10, "Better the second time.", false]));
});

test("ratings that are brought in from elsewhere leave the written reviews alone", async (t) => {
  const me = oneAccount(t);
  await rate(target, 6, { review: "Too long.", spoiler: true });
  me.elsewhere({ ...other, score: 7, review: "From the other PC." });
  await bringIn(t, [
    { ...target, score: 9 },
    { ...other, score: 5 },
    { ...target, itemKey: "tt3", score: 4 },
  ]);
  assert.deepEqual(me.both(), twice([9, "Too long.", true]));
  assert.deepEqual(me.both("tt2"), twice([5, "From the other PC.", false]));
  assert.deepEqual(me.both("tt3"), twice([4, "", false]));
  await bringIn(t, [{ ...target, score: 9, review: "Better the second time." }]);
  assert.deepEqual(me.both()[0]?.slice(0, 2), [9, "Better the second time."]);
});

test("an import leaves a review alone that the account would refuse today", async (t) => {
  const me = oneAccount(t);
  me.elsewhere({ score: 6, review: "A blocked word." });
  await bringIn(t, [{ ...target, score: 9 }]);
  assert.deepEqual(me.both(), [
    [6, "A blocked word.", false],
    [9, "A blocked word.", false],
  ]);
});

test("a rating that the account did not take yet is sent when Harbor starts again", async (t) => {
  const me = oneAccount(t);
  await ratedOffline(me);
  await offline(me, () => rate(other, 3));
  await harborRuns(t);
  assert.deepEqual(me.both(), twice([9, "Better the second time.", false]));
  assert.deepEqual(me.both("tt2"), twice([3, "", false]), "the account had no rating of this one");
  // Sent once: from here on it is the account's.
  me.elsewhere({ score: 4 });
  await harborRuns(t);
  assert.deepEqual(me.both(), twice([4, "", false]));
});

test("ratings that are brought in without a connection are sent when Harbor starts again", async (t) => {
  const me = oneAccount(t);
  await rate(target, 6);
  me.state.answers = false;
  const items = [
    { ...target, score: 9 },
    { ...other, score: 5 },
  ];
  assert.deepEqual(await bringIn(t, items), { written: 0, failed: 2 });
  me.state.answers = true;
  await harborRuns(t);
  assert.deepEqual(me.both(), twice([9, "", false]));
  assert.deepEqual(me.both("tt2"), twice([5, "", false]));
});

test("a page of the network in place of an answer does not count as one", async (t) => {
  const me = oneAccount(t);
  await rate(target, 6, { review: "Too long." });
  me.state.page = 1;
  await assert.rejects(rate(target, 9));
  assert.deepEqual(me.account("me"), [6, "Too long.", false], "its words were not known");
  me.state.page = 1;
  await assert.rejects(rate(target, 9, { review: "Better the second time." }));

  me.elsewhere({ ...other, score: 3 });
  let arrive = () => {};
  me.state.slow = new Promise((done) => (arrive = done));
  const importing = bringIn(t, [{ ...other, score: 5 }]);
  await turns();
  me.state.page = 1;
  arrive();
  assert.deepEqual(await importing, { written: 0, failed: 1 });
  await harborRuns(t);
  assert.deepEqual(me.both(), twice([9, "Better the second time.", false]));
  assert.deepEqual(me.both("tt2"), twice([5, "", false]));
});

test("a rating that is changed while the older one is on its way stays", async (t) => {
  const me = oneAccount(t);
  await ratedOffline(me);
  let arrive = () => {};
  me.state.late = new Promise((done) => (arrive = done));
  await harborRuns(t, async () => {
    const newer = rate(target, 10, { review: "The best." });
    await turns();
    arrive();
    await newer;
  });
  assert.deepEqual(me.both(), twice([10, "The best.", false]));
});

test("it is still to be sent when the older one arrives and it does not", async (t) => {
  const me = oneAccount(t);
  await ratedOffline(me);
  t.mock.timers.tick(1);
  let arrive = () => {};
  me.state.late = new Promise((done) => (arrive = done));
  await harborRuns(t, async () => {
    const newer = assert.rejects(rate(target, 10, { review: "The best." }));
    await turns();
    me.state.answers = false;
    arrive();
    await newer;
    me.state.answers = true;
  });
  assert.deepEqual(me.account("me"), [9, "Better the second time.", false]);
  await harborRuns(t);
  assert.deepEqual(me.both(), twice([10, "The best.", false]));
});

test("a rating that is given during an import wins over it", async (t) => {
  const me = oneAccount(t);
  let arrive = () => {};
  me.state.late = new Promise((done) => (arrive = done));
  const importing = bringIn(t, many(5));
  await turns();
  const onItsWay = rate({ ...target, itemKey: "tt0" }, 10);
  const stillToGo = rate({ ...target, itemKey: "tt449" }, 10);
  await turns();
  arrive();
  await Promise.all([onItsWay, stillToGo, importing]);
  assert.deepEqual(me.both("tt0"), twice([10, "", false]));
  assert.deepEqual(me.both("tt449"), twice([10, "", false]));
  assert.deepEqual(me.both("tt448"), twice([5, "", false]));
});

const CHANGES: [string, () => Promise<void>, unknown][] = [
  ["a new score", () => rate(target, 9), [9, "Too long.", false]],
  ["a rating that is removed", () => unrate(target.itemKey), undefined],
];
for (const [name, change, after] of CHANGES)
  test(`${name} stays so when a list that was asked for before arrives later`, async (t) => {
    const me = oneAccount(t);
    await rate(target, 6, { review: "Too long." });
    let arrive = () => {};
    me.state.slow = new Promise((done) => (arrive = done));
    await harborRuns(t, async () => {
      me.state.slow = null;
      const newer = change();
      await turns();
      arrive();
      await newer;
    });
    assert.deepEqual(me.both(), twice(after));
  });

test("an import that is cancelled leaves what was not sent as it was", async (t) => {
  const me = oneAccount(t);
  await rate(target, 6, { review: "Too long." });
  await offline(me, () => rate(other, 3, { review: "It waits." }));
  const { written } = await bringIn(t, many(9), new AbortController());
  assert.equal(written, 0);
  assert.deepEqual(me.here(), [6, "Too long.", false]);
  assert.deepEqual(me.here("tt2"), [3, "It waits.", false]);
  await harborRuns(t);
  assert.deepEqual(me.both(), twice([6, "Too long.", false]));
  assert.deepEqual(me.both("tt2"), twice([3, "It waits.", false]));
  assert.deepEqual(me.both("tt449"), twice(undefined));
});

test("a review that is written while older ratings are being sent stays", async (t) => {
  const me = oneAccount(t);
  await offline(me, () => rate(other, 5, { review: "It waits, too." }));
  await offline(me, () => rate(target, 6, { review: "Too long." }));
  await harborRuns(t, () => rate(target, 9, { review: "Better the second time." }));
  assert.deepEqual(me.both(), twice([9, "Better the second time.", false]));
  assert.deepEqual(me.both("tt2"), twice([5, "It waits, too.", false]));
});

test("nothing more is sent once Harbor is closed", async (t) => {
  const me = oneAccount(t);
  await offline(me, () => rate(target, 6, { review: "Too long." }));
  await offline(me, () => rate(other, 5, { review: "It waits, too." }));
  await harborRuns(t, undefined, 0);
  t.mock.timers.tick(5_000);
  await turns();
  assert.equal(me.state.sent.length, 1);
});

test("a review that waits here is kept when the storage is full", async (t) => {
  const me = oneAccount(t);
  const long = "It goes on and on. ".repeat(100);
  for (let i = 100; i < 140; i += 1) me.elsewhere({ itemKey: `tt${i}`, score: 7, review: long });
  await offline(me, () => rate(target, 6, { review: "Too long." }));
  localStorage.setItem("somebody.else", "x".repeat(4_930_000));
  await bringIn(t, [{ ...other, score: 5 }]);
  const stored = localStorage.getItem("harbor.ratings.of.default.me")!;
  assert.ok(stored.includes('"tt2"') && stored.includes("Too long."));
  assert.ok(!stored.includes(long), "only what the account has goes");
  await harborRuns(t);
  assert.deepEqual(me.both(), twice([6, "Too long.", false]));
});

test("a review the account refuses stays on this PC", async (t) => {
  const me = oneAccount(t);
  await offline(me, () => rate(target, 6, { review: "A blocked word." }));
  await harborRuns(t);
  await harborRuns(t);
  assert.deepEqual(me.both(), [undefined, [6, "A blocked word.", false]]);
});

test("a change on another PC wins over an older one of this PC", async (t) => {
  const me = oneAccount(t);
  await bringIn(t, [{ ...target, score: 6 }]);
  me.elsewhere({ score: 7 });
  await harborRuns(t);
  assert.equal(getRating("tt1")?.score, 7, "the account has had the one of this PC");

  await ratedOffline(me);
  t.mock.timers.tick(2 * HOUR);
  me.elsewhere({ score: 8 });
  await harborRuns(t);
  assert.equal(getRating("tt1")?.score, 8, "the one of this PC is older");
});
