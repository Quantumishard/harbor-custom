import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { ALL, everything, home, nothing, SOON, stremio } from "./helpers/marked-titles.tsx";
import { act } from "./helpers/picker-dom.tsx";
import { later } from "./helpers/window-keys.tsx";

const { applyBackup, buildBackup } = await import("@/lib/backup");

/** Anna has seen a season and takes that back, to see it again. The account knows of both. */
async function startsOver(t: TestContext) {
  const house = await home(t);
  await house.marksSeason(true);
  await house.marksSeason(false);
  assert.deepEqual((await house.inAccount("anna"))[0], []);
  await later(3_600, 60);
  return house;
}
type House = Awaited<ReturnType<typeof home>>;

const inBetween: [string, (house: House) => unknown][] = [
  ["", () => {}],
  [" after a restart", (house) => house.restarts()],
  [
    " after Anna has signed out and in again",
    async (house) => {
      await house.signsOut();
      await house.signsIn("anna");
    },
  ],
  [
    " after another account was there",
    async (house) => {
      await house.signsIn("second");
      await house.marksSeason(true);
      await house.marksSeason(false);
      await house.signsIn("anna");
    },
  ],
  [
    " after a backup was brought back",
    async (house) => {
      const backup = await buildBackup();
      await act(() => applyBackup(backup));
      await house.restarts();
    },
  ],
];
for (const [when, happens] of inBetween)
  test(`what a phone watches of a season that starts over stays when the season goes on here${when}`, async (t) => {
    const house = await startsOver(t);
    await happens(house);
    await house.onAPhone("anna", "1:1", "1:2");
    await later(5);
    await house.finishes(3);
    assert.deepEqual((await house.inAccount("anna"))[0], ["1:1", "1:2", "1:3"]);
    await house.arrives();
    assert.deepEqual(house.here()[0], ["1:1", "1:2", "1:3"]);
  });

test("also when the player here has saved its place before", async (t) => {
  const house = await startsOver(t);
  await house.onAPhone("anna", "1:1", "1:2");
  await later(5);
  await house.watches(3);
  assert.deepEqual((await house.inAccount("anna"))[0], ["1:1", "1:2", "1:3"]);
});

test("also when only one episode was taken back, in its menu", async (t) => {
  const house = await home(t);
  await house.ticks(1);
  await house.ticks(1, false);
  await later(60);
  await house.onAPhone("anna", "1:1");
  await later(5);
  await house.finishes(2);
  assert.deepEqual((await house.inAccount("anna"))[0], ["1:1", "1:2"]);
});

test("also when the phone had gone on before the account heard of it", async (t) => {
  const house = await home(t);
  await house.marksSeason(true);
  house.services.silent = everything;
  await later(5);
  await house.marksSeason(false);
  await later(5);
  await house.onAPhone("anna", "1:1", "1:2");
  house.services.silent = nothing;
  await later(SOON);
  await house.finishes(3);
  assert.deepEqual((await house.inAccount("anna"))[0], ["1:1", "1:2", "1:3"]);
});

test("a season that is taken back twice is so in the account, whatever a phone did in between", async (t) => {
  const house = await startsOver(t);
  await house.onAPhone("anna", "1:1", "1:2");
  await house.arrives();
  await later(5);
  await house.marksSeason(false);
  assert.deepEqual((await house.inAccount("anna"))[0], []);
});

for (const plays of [false, true])
  test(`what was taken back while nobody was signed in is so in the account with the next mark${plays ? ", also when the player here has saved its place before" : ""}`, async (t) => {
    const house = await home(t);
    await house.marksSeason(true);
    await house.signsOut();
    await later(60);
    await house.marksSeason(false);
    await later(60);
    await house.signsIn("anna");
    await house[plays ? "watches" : "finishes"](3);
    assert.deepEqual((await house.inAccount("anna"))[0], ["1:3"]);
  });

/** The season is taken back here without a connection. */
async function takesBack(t: TestContext) {
  const house = await home(t);
  await house.marksSeason(true);
  house.services.silent = everything;
  await later(5);
  await house.marksSeason(false);
  await later(5);
  return house;
}

for (const [where, place] of [
  ["at no episode", { season: 0, episode: 0 }],
  ["at a special", { season: 0, episode: 1 }],
] as const)
  test(`a phone keeps what was watched on it since, also when it stands ${where}`, async (t) => {
    const house = await takesBack(t);
    await house.onAPhone("anna", "1:1", "1:2");
    house.standsOnAPhone("anna", place);
    house.services.silent = nothing;
    await later(SOON);
    await house.arrives();
    assert.deepEqual((await house.inAccount("anna"))[0], ["1:1", "1:2"]);
    assert.deepEqual(house.here()[0], ["1:1", "1:2"]);
  });

const isWrite = (address: string) => address.endsWith("/datastorePut");
const answers: [string, (house: House) => unknown][] = [
  ["a page asks for the title before the answer", ({ services }) => (services.late = isWrite)],
  ["the answer gets lost", ({ services }) => (services.answersGetLost = true)],
  [
    "the answer gets lost, and the next place as well",
    async (house) => {
      house.services.answersGetLost = true;
      await house.beginsSeriesAgain();
      house.services.silent = isWrite;
      await later(30, 5);
    },
  ],
];
for (const [when, happens] of answers)
  test(`the place of the player here is not taken for that of a phone when ${when}`, async (t) => {
    const house = await takesBack(t);
    house.services.silent = nothing;
    await happens(house);
    await house.beginsSeriesAgain();
    await house.looksUp();
    await house.answers();
    house.services.answersGetLost = false;
    house.services.silent = nothing;
    await later(SOON);
    await house.arrives();
    assert.deepEqual((await house.inAccount("anna"))[0], []);
    assert.deepEqual(house.here()[0], []);
  });

const seconds = [true, false];
for (const first of [true, false])
  for (const waits of seconds)
    test(`a film that is marked as ${first ? "watched" : "not watched"} in a row of TMDB without a connection, and the other way in the library ${waits ? "too" : "with one"}, is as it was marked last`, async (t) => {
      const house = await home(t, { byTmdb: true });
      if (!first) await house.marksFilm(true);
      house.services.silent = everything;
      await later(5);
      await house.marksFilm(first);
      await later(5);
      if (!waits) house.services.silent = nothing;
      await house.marksFilm(!first, house.imdb);
      house.services.silent = nothing;
      await later(SOON);
      assert.equal((await house.inAccount("anna"))[1], !first);
    });

for (const last of [true, false])
  for (const waits of seconds)
    test(`so is a series that is ${last ? "taken back on its page and then marked in a row" : "marked in a row and then taken back on its page"}${waits ? "" : ", which gets there at once"}`, async (t) => {
      const house = await home(t);
      if (last) await house.marksSeason(true);
      const marks = [house.marksSeriesInARow, () => house.marksSeason(false)];
      if (last) marks.reverse();
      house.services.silent = everything;
      await later(5);
      await marks[0]();
      await later(5);
      if (!waits) house.services.silent = nothing;
      await marks[1]();
      house.services.silent = nothing;
      await later(SOON);
      assert.deepEqual((await house.inAccount("anna"))[0], last ? ALL : []);
    });

test("a series that was marked in a row and taken back on its page only has what a phone has seen since", async (t) => {
  const house = await home(t);
  house.services.silent = everything;
  await house.marksSeriesInARow();
  await later(5);
  await house.marksSeason(false);
  await later(5);
  await house.onAPhone("anna", "1:1");
  house.playsOnAPhone("anna", 2);
  house.services.silent = nothing;
  await later(SOON);
  assert.deepEqual((await house.inAccount("anna"))[0], ["1:1"]);
});

test("marks that a series gets in a row and on its page get there together", async (t) => {
  const house = await home(t);
  house.services.silent = everything;
  await house.marksSeriesInARow();
  await later(5);
  await house.ticks(3, false);
  house.services.silent = nothing;
  await later(SOON);
  assert.deepEqual((await house.inAccount("anna"))[0], ["1:1", "1:2", "1:4"]);
});

test("an episode that is taken back in its menu does not end the waiting of another one", async (t) => {
  const house = await home(t);
  await house.marksSeason(true);
  house.services.silent = everything;
  await later(5);
  await house.ticks(1, false);
  house.services.silent = nothing;
  await later(5);
  await house.ticks(2, false);
  await later(SOON);
  assert.deepEqual((await house.inAccount("anna"))[0], ["1:3", "1:4"]);
});

test("what one account was told is not known by another one", async (t) => {
  const house = await home(t);
  await house.marksSeason(true);
  house.services.silent = stremio;
  await later(5);
  await house.marksSeason(false);
  house.services.silent = nothing;
  await house.signsIn("second");
  await later(5);
  await house.marksSeason(true);
  await house.marksSeason(false);
  await house.signsIn("anna");
  await later(SOON);
  assert.deepEqual((await house.inAccount("anna"))[0], []);
});

test("a season that was seen again leaves nothing behind of having been taken back", async (t) => {
  const house = await startsOver(t);
  await house.marksSeason(true);
  const left = Object.entries(localStorage).filter(
    ([name, held]) => name.includes("unwatched") && /\d[:|]\d/.test(held),
  );
  assert.deepEqual(left, []);
});

for (const watched of [true, false])
  for (const what of ["film", "season"])
    test(`a ${what} that is marked as ${watched ? "watched" : "not watched"} while Nuvio is chosen gets there once Stremio is chosen again`, async (t) => {
      const house = await home(t);
      const marks = what === "film" ? house.marksFilm : house.marksSeason;
      if (!watched) await marks(true);
      const before = await house.inAccount("anna");
      const writes = house.services.writes;
      house.services.slow = everything;
      await later(5);
      await marks(watched);
      await house.chooses("nuvio");
      await house.answers();
      assert.equal(house.services.writes, writes);
      assert.deepEqual(await house.inAccount("anna"), before);
      await house.chooses("stremio");
      await later(SOON);
      assert.deepEqual(await house.inAccount("anna"), [
        what === "season" && watched ? ALL : [],
        what === "film" && watched,
      ]);
    });
