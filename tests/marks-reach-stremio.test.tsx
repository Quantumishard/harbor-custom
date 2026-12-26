import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { ALL, everything, home, nothing, SOON, stremio } from "./helpers/marked-titles.tsx";
import { act } from "./helpers/picker-dom.tsx";
import { later } from "./helpers/window-keys.tsx";

const { applyBackup, buildBackup } = await import("@/lib/backup");

const episodes = (address: string) => address.includes("/meta/series/");
const trakt = (address: string) => address.includes("trakt");

for (const last of [true, false])
  test(`a season that is pressed twice in a hurry ends ${last ? "watched" : "unwatched"}, here and in the account`, async (t) => {
    const house = await home(t);
    await house.marksSeason(last);
    house.services.slow = stremio;
    await house.marksSeason(!last);
    await house.marksSeason(last);
    await house.answers();
    assert.deepEqual(house.here()[0], last ? ALL : []);
    assert.deepEqual((await house.inAccount("anna"))[0], last ? ALL : []);
  });

test("who changes their mind while the connection goes has the last word", async (t) => {
  const house = await home(t);
  house.services.slow = stremio;
  await house.marksSeason(true);
  // The first press still gets there.
  house.services.silent = () => house.services.writes > 0;
  await house.marksSeason(false);
  await house.answers();
  assert.deepEqual((await house.inAccount("anna"))[0], ALL);
  house.services.silent = nothing;
  await later(SOON);
  assert.deepEqual((await house.inAccount("anna"))[0], []);
});

test("what is looked up for an older mark does not undo a newer one", async (t) => {
  const house = await home(t, { byAddons: true, list: "its own", unknown: true });
  house.services.silent = stremio;
  await house.marksSeason(true);
  house.services.silent = nothing;
  house.services.slow = episodes;
  await house.isBackOnline();
  await house.marksSeason(false);
  await house.answers();
  assert.deepEqual((await house.inAccount("anna"))[0], []);
});

test("nor does it matter that somebody else is chosen while the episodes are looked up", async (t) => {
  const house = await home(t, { unknown: true });
  house.services.slow = episodes;
  await house.marksSeason(true);
  await house.opens("ben");
  await house.answers();
  assert.deepEqual(await house.inAccount("anna"), [ALL, false]);
  assert.deepEqual(await house.inAccount("ben"), [[], false]);
});

test("the list of the page is enough when it counts as Stremio does", async (t) => {
  const house = await home(t, { list: "its own", unknown: true });
  house.services.silent = episodes;
  await house.marksSeason(true);
  assert.deepEqual((await house.inAccount("anna"))[0], ALL);
});

test("and is not used when it has other numbers", async (t) => {
  const house = await home(t, { list: "another" });
  await house.marksSeason(true);
  assert.deepEqual((await house.inAccount("anna"))[0], ALL);
});

test("nor is such a list taken from an add-on", async (t) => {
  const house = await home(t, { byAddons: true });
  const own = house.services.episodes;
  house.services.episodes = house.others;
  await house.marksSeason(true);
  assert.equal(house.services.writes, 0);
  house.services.episodes = own;
  await later(SOON);
  assert.deepEqual((await house.inAccount("anna"))[0], ALL);
});

test("who takes titles only from add-ons has the marks in the account too", async (t) => {
  const house = await home(t, { byAddons: true });
  await house.marksSeason(true);
  assert.deepEqual(await house.inAccount("anna"), [ALL, false]);
  house.services.silent = everything;
  await house.marksSeason(false);
  house.services.silent = nothing;
  await later(SOON);
  assert.deepEqual(await house.inAccount("anna"), [[], false]);
});

for (const [what, country, sent] of [
  ["a cartoon", "United States", ALL],
  // Stremio has it under another numbering.
  ["an anime", "Japan", []],
] as const)
  test(`the season of ${what} ${sent.length > 0 ? "gets into the account" : "stays on this PC"}`, async (t) => {
    const house = await home(t, { country });
    await house.marksSeason(true);
    await house.marksAnimeSeason(true);
    await later(SOON);
    assert.deepEqual(house.here()[0], ALL);
    assert.deepEqual((await house.inAccount("anna"))[0], sent);
  });

test("the button of a season on the page of an anime tells the account as well", async (t) => {
  const house = await home(t);
  await house.marksAnimeSeason(true);
  assert.deepEqual((await house.inAccount("anna"))[0], ALL);
});

const silences = [
  ["there is no connection", everything, false],
  ["Stremio does not answer", (address: string) => address.includes("/datastore"), false],
  ["nobody tells the episodes", episodes, true],
] as const;
for (const [name, silent, unknown] of silences)
  test(`what is marked while ${name} gets into the account later`, async (t) => {
    const house = await home(t, { unknown });
    house.services.silent = silent;
    await house.marksSeason(true);
    await house.marksFilm(true);
    house.services.silent = nothing;
    await later(SOON);
    assert.deepEqual(await house.inAccount("anna"), [ALL, true]);
  });

test("also when Harbor is closed before, and only once", async (t) => {
  const house = await home(t);
  house.services.silent = everything;
  await house.marksSeason(true);
  await house.marksFilm(true);
  house.services.silent = nothing;
  await house.restarts();
  assert.deepEqual(await house.inAccount("anna"), [ALL, true]);
  await later(600);
  assert.equal(house.services.writes, 2);
});

test("and as soon as the connection is back", async (t) => {
  const house = await home(t);
  house.services.silent = everything;
  await house.marksFilm(true);
  house.services.silent = nothing;
  await house.isBackOnline();
  assert.deepEqual(await house.inAccount("anna"), [[], true]);
});

test("what has got there or is on its way is not sent once more", async (t) => {
  const house = await home(t);
  await house.marksSeason(true);
  await house.ticks(2);
  await house.marksFilm(true);
  const { writes } = house.services;
  await later(600);
  assert.equal(house.services.writes, writes);

  house.services.silent = everything;
  await house.marksFilm(false);
  house.services.silent = nothing;
  house.services.slow = stremio;
  await house.isBackOnline();
  await house.isBackOnline();
  await house.answers();
  assert.equal(house.services.writes, writes + 1);
});

test("a title that cannot be sent does not hold up the others", async (t) => {
  const house = await home(t);
  house.spoils("anna");
  house.services.silent = everything;
  await house.marksSeason(true);
  await house.marksFilm(true);
  house.services.silent = nothing;
  await later(SOON);
  assert.deepEqual(await house.inAccount("anna"), [[], true]);
});

test("and is asked for only now and then", async (t) => {
  const house = await home(t);
  house.spoils("anna");
  await house.marksSeason(true);
  house.services.asked = 0;
  await later(3_600, 60);
  assert.ok(house.services.asked < 20, `${house.services.asked} questions in an hour`);
});

test("an episode that is ticked in its menu meanwhile gets there too", async (t) => {
  const house = await home(t);
  house.services.silent = everything;
  await house.ticks(2);
  assert.deepEqual(house.here()[0], ["1:2"]);
  house.services.silent = nothing;
  await later(SOON);
  assert.deepEqual(await house.inAccount("anna"), [["1:2"], false]);
});

test("nor is something forgotten when one episode more is ticked that Stremio does not have", async (t) => {
  const house = await home(t);
  house.services.silent = everything;
  await house.ticks(2);
  house.services.silent = nothing;
  await house.ticks(9);
  await later(SOON);
  assert.deepEqual(await house.inAccount("anna"), [["1:2"], false]);
});

test("what waits gets into nobody else's account", async (t) => {
  const house = await home(t);
  house.services.silent = everything;
  await house.marksSeason(true);
  await house.marksFilm(true);
  await house.opens("ben");
  house.services.silent = nothing;
  await later(SOON);
  assert.deepEqual(await house.inAccount("ben"), [[], false]);
  await house.opens("anna");
  await later(SOON);
  assert.deepEqual(await house.inAccount("ben"), [[], false]);
  assert.deepEqual(await house.inAccount("anna"), [ALL, true]);
});

test("nor are the marks sent of who is opened while it is on its way", async (t) => {
  const house = await home(t);
  house.services.silent = everything;
  await house.marksSeason(true);
  await house.marksFilm(true);
  house.services.silent = nothing;
  house.services.slow = stremio;
  await house.isBackOnline();
  await house.opens("ben");
  await house.answers();
  assert.equal(house.services.writes, 1);
});

test("what waits for somebody still does when they have gone and another title gets there", async (t) => {
  const house = await home(t);
  house.services.silent = everything;
  await house.marksFilm(true);
  house.services.silent = nothing;
  house.services.slow = stremio;
  await house.marksSeason(true);
  await house.opens("ben");
  await house.answers();
  await house.opens("anna");
  await later(SOON);
  assert.deepEqual(await house.inAccount("anna"), [ALL, true]);
});

test("nor into another account of the same person", async (t) => {
  const house = await home(t);
  house.services.silent = (address) => address.includes("/datastore");
  await house.marksSeason(true);
  await house.marksFilm(true);
  await house.signsIn("second");
  house.services.silent = nothing;
  await later(SOON);
  assert.deepEqual(await house.inAccount("second"), [[], false]);
  await house.signsIn("anna");
  await later(SOON);
  assert.deepEqual(await house.inAccount("anna"), [ALL, true]);
});

const marked = [
  ["an episode", 3, [["1:3"], false]],
  ["a film", null, [[], true]],
] as const;
for (const [what, episode, expected] of marked)
  test(`${what} that is ticked in its menu gets there although Harbor is closed while Trakt takes its time`, async (t) => {
    const house = await home(t, { onTrakt: true });
    house.services.slow = trakt;
    await house.ticks(episode);
    assert.deepEqual(await house.inAccount("anna"), [[], false]);
    await house.restarts();
    assert.deepEqual(await house.inAccount("anna"), expected);
  });

test("what waits already still does when one episode more is ticked in its menu", async (t) => {
  const house = await home(t);
  await house.marksSeason(true);
  house.services.silent = everything;
  await house.marksSeason(false);
  house.services.silent = nothing;
  await house.ticks(2);
  await later(SOON);
  assert.deepEqual(house.here()[0], ["1:2"]);
  assert.deepEqual((await house.inAccount("anna"))[0], ["1:2"]);
});

/** Anna has seen it all, there and here, and takes it back while nothing answers. */
async function takesBack(t: TestContext) {
  const house = await home(t);
  await house.marksSeason(true);
  await house.marksFilm(true);
  assert.deepEqual(await house.inAccount("anna"), [ALL, true]);
  house.services.silent = everything;
  await later(5);
  await house.marksSeason(false);
  await house.marksFilm(false);
  await later(5);
  return house;
}

test("what is taken back without a connection does not come back from the account", async (t) => {
  const house = await takesBack(t);
  house.services.silent = nothing;
  await house.arrives();
  assert.deepEqual(house.here(), [[], false]);
  await later(SOON);
  assert.deepEqual(await house.inAccount("anna"), [[], false]);
});

test("nor when Harbor itself changes the title in the account before that is sent", async (t) => {
  const house = await takesBack(t);
  house.services.silent = nothing;
  await house.saves();
  await later(SOON);
  await house.arrives();
  assert.deepEqual(await house.inAccount("anna"), [[], false]);
  assert.deepEqual(house.here(), [[], false]);
});

test("nor when one episode is ticked again after that", async (t) => {
  const house = await takesBack(t);
  house.services.silent = nothing;
  await house.saves();
  house.services.silent = everything;
  await later(5);
  await house.ticks(2);
  house.services.silent = nothing;
  await later(SOON);
  assert.deepEqual((await house.inAccount("anna"))[0], ["1:2"]);
});

test("but what was watched on a phone since then stays watched, there and here", async (t) => {
  const house = await takesBack(t);
  await house.onAPhone("anna", "1:1", "1:2");
  house.filmOnAPhone("anna", { flaggedWatched: 1, timesWatched: 3 });
  house.services.silent = nothing;
  await later(SOON);
  await house.arrives();
  assert.deepEqual(await house.inAccount("anna"), [["1:1", "1:2"], true]);
  assert.equal(house.filmOf("anna").timesWatched, 3);
  assert.deepEqual(house.here(), [["1:1", "1:2"], true]);
});

test("also when one episode more is watched here before that is sent", async (t) => {
  const house = await takesBack(t);
  await house.onAPhone("anna", "1:1", "1:2");
  await later(5);
  house.services.silent = nothing;
  await house.finishes(3);
  assert.deepEqual((await house.inAccount("anna"))[0], ["1:1", "1:2", "1:3"]);
});

for (const since of ["", "is saved here", "is begun here as well"])
  test(`a series that is begun again on a phone meanwhile is watched up to there${since && `, also when it ${since}`}`, async (t) => {
    const house = await takesBack(t);
    house.playsOnAPhone("anna", 2);
    await later(5);
    if (since === "is begun here as well") await house.beginsSeriesAgain();
    house.services.silent = nothing;
    if (since === "is saved here") await house.saves();
    await later(SOON);
    await house.arrives();
    assert.deepEqual((await house.inAccount("anna"))[0], ["1:1", "1:2"]);
    assert.deepEqual(house.here()[0], ["1:1", "1:2"]);
  });

test("what is taken back and begun again stays so when its place gets there while somebody else is there", async (t) => {
  const house = await takesBack(t);
  await house.beginsFilmAgain();
  await house.opens("ben");
  house.services.silent = nothing;
  await house.sendsPlaces();
  await house.opens("anna");
  await later(SOON);
  const { flaggedWatched, timesWatched, timeOffset } = house.filmOf("anna");
  assert.deepEqual([flaggedWatched, timesWatched, timeOffset], [0, 0, 600_000]);
});

test("nor does it matter that something of the same title waits for somebody else with this account", async (t) => {
  const house = await takesBack(t);
  house.services.silent = nothing;
  await house.saves();
  await house.opens("ben");
  await house.signsIn("anna");
  house.services.silent = everything;
  await house.marksSeason(false);
  await house.opens("anna");
  house.services.silent = nothing;
  await later(SOON);
  assert.deepEqual(await house.inAccount("anna"), [[], false]);
});

for (const refused of [0, 1])
  test(`a place that waits is not lost when the title is marked before it gets there${refused ? ", also when Stremio does not take it at first" : ""}`, async (t) => {
    const house = await home(t);
    house.services.silent = everything;
    await house.beginsFilmAgain();
    await later(5);
    let refusals = refused;
    house.services.silent = (address) => address.endsWith("/datastorePut") && refusals-- > 0;
    await house.marksFilm(true);
    await later(SOON);
    await house.sendsPlaces();
    const { flaggedWatched, timesWatched, timeOffset } = house.filmOf("anna");
    assert.deepEqual([flaggedWatched, timesWatched, timeOffset], [1, 1, 600_000]);
  });

test("a film that somebody left half-way counts as watched once it is marked", async (t) => {
  const house = await home(t);
  house.filmOnAPhone("anna", { flaggedWatched: 0, timesWatched: 0, timeOffset: 300_000 });
  house.services.silent = everything;
  await later(5);
  await house.marksFilm(true);
  house.services.silent = nothing;
  await later(SOON);
  const { flaggedWatched, timesWatched, timeOffset } = house.filmOf("anna");
  assert.deepEqual([flaggedWatched, timesWatched, timeOffset], [1, 1, 300_000]);
});

test("a film that is only saved on a phone after it was marked here is watched there too", async (t) => {
  const house = await home(t);
  house.services.silent = everything;
  await house.marksFilm(true);
  house.filmOnAPhone("anna", { flaggedWatched: 0, timesWatched: 0, timeOffset: 0 });
  house.services.silent = nothing;
  await later(SOON);
  assert.deepEqual(await house.inAccount("anna"), [[], true]);
});

test("a film whose history is cleared is not marked again by what waited", async (t) => {
  const house = await home(t);
  await house.marksFilm(true);
  house.services.silent = everything;
  await house.marksFilm(true);
  house.services.silent = nothing;
  await house.clearsFilm();
  await later(SOON);
  assert.deepEqual(await house.inAccount("anna"), [[], false]);
  assert.equal(house.filmOf("anna").timesWatched, 0);
});

for (const watched of [true, false])
  test(`a backup from when something waited ${watched ? "marks nothing again that was taken back" : "takes nothing back that was marked"} in the account since`, async (t) => {
    const house = watched ? await home(t) : await takesBack(t);
    house.services.silent = everything;
    await house.marksSeason(watched);
    await house.marksFilm(watched);
    const backup = await buildBackup();
    house.services.silent = nothing;
    await later(SOON);
    await house.marksSeason(!watched);
    await house.marksFilm(!watched);
    await act(() => applyBackup(backup));
    await house.restarts();
    await later(SOON);
    assert.deepEqual(await house.inAccount("anna"), watched ? [[], false] : [ALL, true]);
  });

test("a question that is never answered does not hold up what waits for good", async (t) => {
  t.mock.method(AbortSignal, "timeout", (ms: number) => {
    const limit = new AbortController();
    setTimeout(() => limit.abort(), ms);
    return limit.signal;
  });
  const house = await home(t);
  house.services.silent = everything;
  await house.marksFilm(true);
  house.services.silent = nothing;
  house.services.never = stremio;
  await house.isBackOnline();
  house.services.never = nothing;
  await later(5 * SOON, 5);
  assert.deepEqual(await house.inAccount("anna"), [[], true]);
});

for (const [waits, byTmdb] of [
  [false, false],
  [true, false],
  [true, true],
])
  test(`a film ${byTmdb ? "from TMDB " : ""}that is begun again before its mark is sent counts as seen and keeps its place${waits ? ", which waits too" : ""}`, async (t) => {
    for (const seen of [0, 2]) {
      const house = await home(t, { byTmdb });
      if (seen) house.filmOnAPhone("anna", { flaggedWatched: 1, timesWatched: seen });
      await house.arrives();
      house.services.silent = everything;
      await later(5);
      await house.marksFilm(true);
      await later(5);
      if (!waits) house.services.silent = nothing;
      await house.beginsFilmAgain();
      house.services.silent = nothing;
      await later(SOON);
      const { flaggedWatched, timesWatched, timeOffset } = house.filmOf("anna");
      assert.deepEqual([flaggedWatched, timesWatched, timeOffset], [0, seen || 1, 600_000]);
    }
  });

test("a film that goes on on a phone after it was marked here keeps its place there", async (t) => {
  const house = await home(t);
  house.services.silent = everything;
  await house.marksFilm(true);
  house.filmOnAPhone("anna", { flaggedWatched: 0, timesWatched: 0, timeOffset: 300_000 });
  house.services.silent = nothing;
  await later(SOON);
  const { flaggedWatched, timesWatched, timeOffset } = house.filmOf("anna");
  assert.deepEqual([flaggedWatched, timesWatched, timeOffset], [0, 1, 300_000]);
});

test("a mark that came from the account does not go back there after a phone has taken it away", async (t) => {
  const house = await home(t);
  await house.onAPhone("anna", "1:1", "1:2");
  await house.arrives();
  house.services.silent = everything;
  await house.ticks(3);
  await house.onAPhone("anna", "1:2");
  house.services.silent = nothing;
  await later(SOON);
  assert.deepEqual((await house.inAccount("anna"))[0], ["1:2", "1:3"]);
});

test("a mark that gets there later says when it was made", async (t) => {
  const house = await home(t);
  house.services.silent = everything;
  const made = Date.now();
  await house.marksSeason(true);
  await house.marksFilm(true);
  await later(3_600, 5);
  house.services.silent = nothing;
  await house.isBackOnline();
  assert.deepEqual(await house.inAccount("anna"), [ALL, true]);
  for (const at of house.watchedAt("anna")) assert.ok(at - made < 60_000);
});

test("and does not hide that the series was watched on a phone since", async (t) => {
  const house = await home(t);
  house.services.silent = everything;
  await house.ticks(3);
  await later(60);
  await house.onAPhone("anna", "1:1");
  const [there] = house.watchedAt("anna");
  house.services.silent = nothing;
  await later(SOON);
  assert.deepEqual((await house.inAccount("anna"))[0], ["1:1", "1:3"]);
  assert.equal(house.watchedAt("anna")[0], there);
});

test("a mark that the account has already is not written again, however it is packed", async (t) => {
  const house = await home(t);
  await house.onAPhone("anna", "1:1");
  await house.ticks(1);
  assert.equal(house.services.writes, 0);
});

test("an account that took the marks, although its answer got lost, is not written again", async (t) => {
  const house = await home(t);
  house.services.answersGetLost = true;
  await house.marksSeason(true);
  await house.marksFilm(true);
  assert.deepEqual(await house.inAccount("anna"), [ALL, true]);
  house.services.answersGetLost = false;
  await later(SOON);
  assert.equal(house.services.writes, 2);
});

test("a title that was marked last does not wait for older ones that never get there", async (t) => {
  const house = await home(t);
  house.services.silent = everything;
  for (let title = 1; title <= 9; title += 1) await house.marksUnknown(`tt98000${title}`);
  await house.marksFilm(true);
  house.services.silent = nothing;
  await house.isBackOnline();
  assert.deepEqual(await house.inAccount("anna"), [[], true]);
});

test("marks that arrive from the account are not sent back to it", async (t) => {
  const house = await home(t);
  await house.onAPhone("anna", "1:1", "1:2");
  await house.arrives();
  assert.deepEqual(house.here(), [["1:1", "1:2"], false]);
  await later(SOON);
  assert.equal(house.services.writes, 0);
});
