import assert from "node:assert/strict";
import test from "node:test";
import { turns } from "./helpers/flaky-service";
import {
  bringIn,
  getRating,
  harborRuns,
  oneAccount,
  other,
  rate,
  readRatings,
  target,
  twoPeople,
  unrate,
} from "./helpers/rating-accounts";
import { listImports, recordImport } from "../src/lib/ratings/import/receipts.ts";

// jsdom says with an exception of its own window that the storage is full.
Object.assign(globalThis, { DOMException: window.DOMException });

const third = { ...target, itemKey: "tt3", title: "Three" };
const keys = () =>
  readRatings()
    .map((r) => r.itemKey)
    .sort();

for (const ownSettings of [false, true]) {
  const how = ownSettings ? "with settings of their own" : "with the settings they share";
  test(`everybody has their own ratings, ${how}`, async (t) => {
    const home = twoPeople(t, { ownSettings });
    await rate(target, 8, { review: "Mine." });
    await rate(other, 7);
    home.keep("ben", { ...third, score: 2 });

    assert.ok(localStorage.getItem("harbor.ratings.of.p-anna.anna"), "it goes with her profile");

    home.open("ben");
    assert.deepEqual(keys(), [], "Ben has not rated anything here yet");
    await harborRuns(t);
    assert.deepEqual(keys(), ["tt3"]);
    assert.equal(home.account("ben"), undefined);
    await rate(target, 3);

    home.open("anna");
    assert.equal(getRating("tt1")?.score, 8);
    await harborRuns(t);
    assert.deepEqual(keys(), ["tt1", "tt2"]);
    assert.deepEqual(home.account("anna"), [8, "Mine.", false]);
    assert.deepEqual(home.account("ben"), [3, "", false]);
    assert.equal(home.account("anna", "tt3"), undefined);
  });
}

test("everybody has their own ratings when the storage is full, too", async (t) => {
  const home = twoPeople(t);
  localStorage.setItem("somebody.else", "x".repeat(4_999_000));
  await rate(target, 8, { review: "It goes on and on. ".repeat(200) });
  assert.equal(localStorage.getItem("harbor.ratings.of.p-anna.anna"), null, "it is full");
  home.open("ben");
  assert.deepEqual(keys(), []);
  home.open("anna");
  assert.deepEqual(keys(), ["tt1"]);
});

test("a change of person stops the sending, and the next one gets their own ratings", async (t) => {
  const home = twoPeople(t);
  home.keep("ben", { ...third, score: 2 });
  home.state.answers = false;
  for (const title of [target, other, { ...target, itemKey: "tt4" }])
    await assert.rejects(rate(title, 8, { review: "Mine." }));
  home.state.answers = true;
  await harborRuns(t, async () => home.open("ben"));
  assert.deepEqual(home.state.sent, ["anna tt1 8 Mine."]);
  assert.deepEqual(keys(), ["tt3"]);

  home.open("anna");
  await harborRuns(t);
  assert.deepEqual(home.state.sent.slice(1), ["anna tt2 8 Mine.", "anna tt4 8 Mine."]);
});

test("a change that still waits for its turn is not made for the next person", async (t) => {
  const home = twoPeople(t);
  await rate(target, 8, { review: "Mine." });
  let arrive = () => {};
  home.state.late = new Promise((done) => (arrive = done));
  const waiting = [rate(other, 7), rate(third, 6), unrate(target.itemKey)].map((change) =>
    assert.rejects(change),
  );
  await turns();
  home.open("ben");
  arrive();
  await Promise.all(waiting);
  assert.deepEqual(keys(), [], "nothing of hers comes to him");
  await harborRuns(t);
  assert.equal(home.state.sent.filter((line) => line.startsWith("ben")).length, 0);

  home.open("anna");
  await harborRuns(t);
  assert.deepEqual(home.account("anna", "tt3"), [6, "", false]);
});

for (const [held, what, after] of [
  ["slow", "the account's list", undefined],
  ["late", "the first of them", [5, "", false]],
] as const)
  test(`an import stays with the person who began it, who left before ${what} arrived`, async (t) => {
    const home = twoPeople(t);
    let arrive = () => {};
    home.state[held] = new Promise((done) => (arrive = done));
    const items = Array.from({ length: 450 }, (_, i) => ({
      ...target,
      itemKey: `tt${i}`,
      score: 5,
    }));
    const importing = bringIn(t, items);
    await turns();
    home.open("ben");
    arrive();
    assert.ok((await importing).written < items.length);
    assert.equal(home.state.sent.filter((line) => line.startsWith("ben")).length, 0);
    assert.deepEqual(keys(), []);

    home.open("anna");
    await harborRuns(t);
    assert.deepEqual(home.account("anna", "tt449"), after);
  });

test("an import is told about its own person only", (t) => {
  const home = twoPeople(t, {
    stored: {
      "harbor.ratings.imports.v1": [
        { id: "old", sourceId: "imdb", sourceLabel: "IMDb", count: 4, startedAt: 1, finishedAt: 2 },
      ],
    },
  });
  const note = { sourceLabel: "", count: 9, startedAt: 3, finishedAt: 4 };
  recordImport({ ...note, sourceId: "trakt", by: "anna" });
  const told = () => listImports().map((r) => r.sourceId);
  assert.deepEqual(told(), ["trakt", "imdb"]);
  home.open("ben");
  assert.deepEqual(told(), ["imdb"], "whose the older one is cannot be told");
  for (let i = 0; i < 20; i += 1)
    recordImport({ ...note, sourceId: "simkl", by: "ben", finishedAt: 5 + i });
  assert.equal(told().length, 11, "the ten last ones");
  home.open("anna");
  assert.deepEqual(told(), ["trakt", "imdb"], "his do not push hers out");
});

const OLD = "harbor.ratings.v1";
const old = (score: number, review?: string) => ({ ...target, score, review, updatedAt: 5 });

const ONLY_ONE = {
  "one of the two": { accounts: { anna: "anna" }, stored: { [OLD]: { tt1: old(8, "Old.") } } },
  "that of both": {
    accounts: { anna: "anna", ben: "anna" },
    stored: { [OLD]: { tt1: old(8, "Old.") } },
  },
  "one with settings of their own": {
    accounts: { ben: "ben" },
    ownSettings: true,
    stored: { [OLD]: { tt2: old(3) }, "harbor.ratings.p-ben": { tt1: old(8, "Old.") } },
  },
};
for (const [whose, left] of Object.entries(ONLY_ONE))
  test(`the ratings of the last version go to the only account of this PC, ${whose}`, async (t) => {
    const home = twoPeople(t, left);
    const [who, id] = Object.entries(left.accounts)[0] as ["anna" | "ben", string];
    home.open(who);
    assert.equal(getRating("tt1")?.review, "Old.", "they are there at once");
    await harborRuns(t);
    assert.deepEqual(home.account(id), [8, "Old.", false]);
    assert.deepEqual(home.state.sent.length, 1);
    const taken = Object.keys(left.stored).at(-1)!;
    assert.equal(localStorage.getItem(taken), null, "they are not there twice");

    // Somebody who signs in later does not find them.
    localStorage.setItem(
      `harbor.theme-session.p-${who}`,
      JSON.stringify({ token: "carl", user: { id: "carl", username: "carl", handle: "carl" } }),
    );
    home.open(who);
    await harborRuns(t);
    assert.deepEqual(keys(), []);
    assert.equal(home.account("carl"), undefined);
  });

test("the ratings of the last version stay with somebody who uses no profiles", async (t) => {
  const me = oneAccount(t);
  localStorage.setItem(OLD, JSON.stringify({ tt1: old(8, "Old.") }));
  await harborRuns(t);
  assert.deepEqual(me.both(), [
    [8, "Old.", false],
    [8, "Old.", false],
  ]);
});

test("nobody gets the common ratings of the last version when they can be somebody else's", async (t) => {
  const stored = {
    [OLD]: { tt1: old(8, "Whose?"), tt2: { ...old(3), itemKey: "tt2" } },
    "harbor.ratings.p-ben": { tt1: old(8, "Whose?") },
  };
  const home = twoPeople(t, { ownSettings: true, stored });
  home.keep("anna", { ...other, score: 3 });
  await harborRuns(t);
  assert.deepEqual(keys(), ["tt2"]);
  // The list of Ben's own profile was never common.
  home.open("ben");
  await harborRuns(t);
  assert.deepEqual(keys(), ["tt1"]);
  const { length } = home.state.sent;

  // Also not somebody who signs in when those two are gone.
  localStorage.removeItem("harbor.theme-session.p-ben");
  localStorage.setItem(
    "harbor.theme-session.p-anna",
    JSON.stringify({ token: "carl", user: { id: "carl", username: "carl", handle: "carl" } }),
  );
  home.open("anna");
  await harborRuns(t);
  assert.deepEqual(keys(), []);
  assert.equal(home.state.sent.length, length);
});

test("a rating that was removed on another device does not come back from this one", async (t) => {
  const home = twoPeople(t);
  await rate(target, 8, { review: "Gone." });
  await rate(other, 7);
  home.state.answers = false;
  await assert.rejects(rate(third, 6));
  home.state.answers = true;
  home.forget("anna", target.itemKey);
  const { length } = home.state.sent;
  await harborRuns(t);
  assert.deepEqual(keys().sort(), [other.itemKey, third.itemKey].sort());
  assert.equal(home.state.sent.length, length + 1, "only the one that never arrived is sent");
});
