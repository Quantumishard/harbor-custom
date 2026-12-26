import assert from "node:assert/strict";
import test, { beforeEach } from "node:test";
import { turns } from "./helpers/flaky-service.ts";
import { stremioLibrary } from "./helpers/stremio-library";
import type { LibraryItem } from "../src/lib/stremio.ts";
import type { Play } from "../src/lib/stremio-play-record.ts";

const { removeStremioBookmark, saveStremioBookmark } =
  await import("../src/lib/stremio-bookmark.ts");
const { stremioSessionKey } = await import("../src/lib/stremio-session.ts");
const { markMovieWatchedStremio } = await import("../src/lib/stremio-watched-sync.ts");
const { cloudClearPosition, cloudLibraryPut, flushTitle, flushWriteQueue, notePlay } =
  await import("../src/lib/stremio-write-queue.ts");

const start = Date.now();
const at = (minute: number) => new Date(start + minute * 60_000).toISOString();
const DURATION = 3_000_000;

/** The fourth episode of a series, ten minutes in. */
const play = (minute: number, more: Partial<Play> = {}): Play => ({
  id: "tt1",
  name: "One",
  poster: null,
  isAnime: false,
  isSeries: true,
  isEpisode: true,
  videoId: "tt1:1:4",
  at: at(minute),
  positionMs: 600_000,
  durationMs: DURATION,
  failed: false,
  isOver: false,
  isFinale: false,
  ...more,
});
const over = { isOver: true, positionMs: 2_900_000 };
const film = { isSeries: false, isEpisode: false, videoId: "tt1" };

/** The record of a series that has been in the library for long. */
const record = (minute: number, state: object = {}, more: object = {}) => ({
  _id: "tt1",
  name: "One",
  type: "series",
  poster: "https://pictures.example/one.jpg",
  posterShape: "landscape",
  removed: false,
  temp: false,
  _ctime: at(-9_000),
  _mtime: at(minute),
  state: {
    lastWatched: at(minute),
    timeWatched: 100_000,
    timeOffset: 100_000,
    overallTimeWatched: 7_000_000,
    timesWatched: 3,
    flaggedWatched: 1,
    duration: DURATION,
    video_id: "tt1:1:3",
    watched: "tt1:1:3:3:some-ticks",
    lastVidReleased: "2020-01-04T00:00:00.000Z",
    noNotif: true,
    ...state,
  },
  behaviorHints: { defaultVideoId: null, featuredVideoId: "tt1:1:1", hasScheduledVideos: true },
  ...more,
});
const inAccount = (library: ReturnType<typeof stremioLibrary>) => library.items.get("tt1")!.state;
/** The card of the series as it was then, at that episode. */
const card = (minute: number, episode = 4) =>
  record(minute, { video_id: `tt1:1:${episode}` }) as unknown as LibraryItem;

const LINE = "harbor.stremio.write-queue.v1";
const line = () => JSON.parse(localStorage.getItem(LINE) ?? "[]");
const waits = () => line().length > 0;

let starts = 0;
/** Harbor is started again, and sends what still waits. */
async function nextDay() {
  starts += 1;
  const again = `../src/lib/stremio-write-queue.ts?opened=${starts}`;
  await ((await import(again)) as { flushWriteQueue: () => Promise<void> }).flushWriteQueue();
}

type Question = { authKey: string; ids?: string[]; changes?: { _id: string }[] };
type Answer = (address: string, body: Question) => Promise<unknown>;
/** What Stremio does before it answers as always, or in place of that. */
function first(answer: Answer) {
  const real = globalThis.fetch;
  globalThis.fetch = (async (address: string, init?: RequestInit) =>
    ((await answer(address, JSON.parse(String(init?.body)))) as Response | undefined) ??
    real(address, init)) as typeof fetch;
  return () => void (globalThis.fetch = real);
}
const refusal = () => Response.json({ error: { message: "Session does not exist", code: 1 } });
/** Stremio has ended that sign-in. */
const ends = (ended: string) =>
  first(async (_address, { authKey }) => (authKey === ended ? refusal() : undefined));
/** The profiles on this PC. */
const live = (...ids: string[]) =>
  localStorage.setItem(
    "harbor.profiles.v1",
    JSON.stringify({ activeId: "one", profiles: ids.map((id) => ({ id, name: id })) }),
  );
const signIn = (authKey: string, person = "one", user = "u") =>
  localStorage.setItem(stremioSessionKey(person), JSON.stringify({ authKey, user: { _id: user } }));

/** What is done while the account does not answer, and is sent when it does. */
async function away(library: ReturnType<typeof stremioLibrary>, work: () => unknown) {
  library.answers = false;
  await work();
  await flushWriteQueue();
  library.answers = true;
}

beforeEach(async () => {
  stremioLibrary();
  await flushWriteQueue();
  localStorage.clear();
});

test("what was played reaches the account later, and nothing else in its record changes", async () => {
  const before = record(-60);
  const library = stremioLibrary(before);
  await away(library, () => notePlay("made-up", play(0)));
  assert.deepEqual(library.items.get("tt1"), before);

  await flushWriteQueue();
  assert.equal(waits(), false);
  assert.deepEqual(library.items.get("tt1"), {
    ...before,
    _mtime: at(0),
    state: {
      ...before.state,
      lastWatched: at(0),
      timeWatched: 600_000,
      timeOffset: 600_000,
      // The hundred seconds of the episode before.
      overallTimeWatched: 7_100_000,
      flaggedWatched: 0,
      video_id: "tt1:1:4",
    },
  });
});

test("episodes that are ticked on another device meanwhile stay ticked", async () => {
  const library = stremioLibrary(record(-60));
  await away(library, () => notePlay("made-up", play(-10)));
  library.items.set("tt1", record(-15, { watched: "tt1:1:9:9:more-ticks" }));
  notePlay("made-up", play(0, { positionMs: 1_200_000 }));
  assert.equal(await flushTitle("made-up", "tt1", true), true);
  assert.equal(waits(), false);
  const { watched, timeOffset } = inAccount(library);
  assert.deepEqual([watched, timeOffset], ["tt1:1:9:9:more-ticks", 1_200_000]);
});

test("what another device has played since then stays", async () => {
  const library = stremioLibrary(record(-60));
  await away(library, () => notePlay("made-up", play(0)));
  const since = record(5, { video_id: "tt1:1:5" });
  library.items.set("tt1", since);
  await flushWriteQueue();
  assert.deepEqual(library.items.get("tt1"), since);
});

test("what is playing right now counts, also when the clock of another device is ahead", async () => {
  const library = stremioLibrary(record(90));
  notePlay("made-up", play(0));
  assert.equal(await flushTitle("made-up", "tt1", true), true);
  assert.equal(inAccount(library).timeOffset, 600_000);
});

for (const [kind, held, removed, temp] of [
  ["that the account does not have", null, true, true],
  ["in the library", { removed: false, temp: false }, false, false],
  ["taken out of the library", { removed: true, temp: false }, true, true],
  ["only looked into", { removed: false, temp: true }, true, true],
] as const)
  test(`a title ${kind} is so afterwards too, with its place`, async () => {
    const library = stremioLibrary(...(held ? [record(-60, { timesWatched: 0 }, held)] : []));
    notePlay("made-up", play(0, film));
    await flushTitle("made-up", "tt1", true);
    const item = library.items.get("tt1")!;
    assert.deepEqual([item.removed, item.temp, item.state.timeOffset], [removed, temp, 600_000]);
  });

test("a film that was only looked into and is watched to its end counts, and is no bookmark", async () => {
  const library = stremioLibrary(record(-60, { timesWatched: 0 }, { removed: false, temp: true }));
  notePlay("made-up", play(0, { ...film, ...over }));
  await flushTitle("made-up", "tt1", true);
  const item = library.items.get("tt1")!;
  assert.deepEqual([item.state.timesWatched, item.removed, item.temp], [1, false, true]);
});

test("a film that is played to its end meanwhile was watched once more", async () => {
  const library = stremioLibrary(record(-60, { video_id: "tt1", flaggedWatched: 0 }));
  await away(library, () => {
    notePlay("made-up", play(0, film));
    notePlay("made-up", play(1, { ...film, ...over }));
    notePlay("made-up", play(2, { ...film, ...over }));
  });
  await flushWriteQueue();
  notePlay("made-up", play(3, { ...film, ...over }));
  await flushWriteQueue();
  assert.deepEqual([inAccount(library).timesWatched, inAccount(library).flaggedWatched], [4, 1]);
});

test("so was one that begins once more after that", async () => {
  const library = stremioLibrary(record(-60, { video_id: "tt1", flaggedWatched: 0 }));
  await away(library, () => {
    notePlay("made-up", play(0, { ...film, ...over }));
    notePlay("made-up", play(1, film));
  });
  await flushWriteQueue();
  const { timesWatched, flaggedWatched, timeOffset } = inAccount(library);
  assert.deepEqual([timesWatched, flaggedWatched, timeOffset], [4, 0, 600_000]);
});

test("every episode of an evening without a connection counts", async () => {
  const library = stremioLibrary(record(-600));
  await away(library, () => {
    for (const episode of [4, 5, 6]) {
      const videoId = `tt1:1:${episode}`;
      notePlay("made-up", play(episode, { videoId }));
      notePlay("made-up", play(episode + 0.5, { videoId, ...over }));
    }
    notePlay("made-up", play(7, { videoId: "tt1:1:7" }));
    notePlay("made-up", play(8, { videoId: "tt1:1:8" }));
  });
  assert.equal(line()[0].plays.length, 5);
  await flushWriteQueue();
  const { timesWatched, overallTimeWatched, video_id } = inAccount(library);
  assert.deepEqual(
    [timesWatched, overallTimeWatched, video_id],
    [6, 7_100_000 + 3 * over.positionMs + 600_000, "tt1:1:8"],
  );
});

test("after the last episode there is no place to go on from", async () => {
  const library = stremioLibrary(record(-60));
  notePlay("made-up", play(0, { ...over, isFinale: true }));
  await flushTitle("made-up", "tt1", true);
  assert.equal(inAccount(library).timeOffset, 0);
});

test("a play goes on from a change that waits, and keeps its episodes", async () => {
  const library = stremioLibrary(record(-60));
  const waiting = record(-10, { watched: "tt1:1:4:4:more-ticks" }) as unknown as LibraryItem;
  await away(library, async () => {
    await cloudLibraryPut("made-up", waiting, { ticksBefore: "tt1:1:3:3:some-ticks" });
    notePlay("made-up", play(0));
  });
  await flushWriteQueue();
  const { watched, timeOffset, timesWatched } = inAccount(library);
  assert.deepEqual([watched, timeOffset, timesWatched], ["tt1:1:4:4:more-ticks", 600_000, 3]);
});

for (const [kept, change] of [
  [true, () => saveStremioBookmark("made-up", "tt1", { name: "One" })],
  [false, () => removeStremioBookmark("made-up", "tt1")],
] as const)
  test(`what was played before is not undone when the title is ${kept ? "kept" : "no longer kept"}`, async () => {
    const library = stremioLibrary(record(-60, {}, { removed: kept, temp: kept }));
    await away(library, () => notePlay("made-up", play(0)));
    await change();
    await flushWriteQueue();
    assert.equal(library.items.get("tt1")!.removed, !kept);
    assert.equal(inAccount(library).timeOffset, 600_000);
  });

/** Something waits that Stremio will never take. */
async function refusedForGood(before: ReturnType<typeof record>) {
  const library = stremioLibrary(before);
  first(async (address, { changes }) => {
    const { watched } = (changes?.[0] as unknown as LibraryItem)?.state ?? {};
    return address.endsWith("/datastorePut") && watched === "broken" ? refusal() : undefined;
  });
  const ticked = record(-1, { watched: "broken" }) as unknown as LibraryItem;
  await cloudLibraryPut("made-up", ticked, { ticksBefore: "tt1:1:3:3:some-ticks" });
  assert.equal(waits(), true);
  return library;
}

test("a title is kept although Stremio refuses what waits of it", async () => {
  const library = await refusedForGood(record(-60, {}, { removed: true, temp: true }));
  await saveStremioBookmark("made-up", "tt1", { name: "One" });
  assert.equal(library.items.get("tt1")!.removed, false);
  await flushWriteQueue();
  assert.equal(waits(), false);
});

test("a film is marked although Stremio refuses what waits of it", async () => {
  const library = await refusedForGood(record(-60, { flaggedWatched: 0, timesWatched: 0 }));
  const one = { id: "tt1", type: "movie", name: "One" } as const;
  await markMovieWatchedStremio("made-up", one, "tt1", true);
  assert.equal(inAccount(library).flaggedWatched, 1);
});

for (const [when, question] of [
  ["is asked", "/datastoreGet"],
  ["is told", "/datastorePut"],
])
  for (const [how, hiccup] of [
    ["there is no line", () => Promise.reject(new TypeError("Failed to fetch"))],
    ["it is overloaded", async () => new Response("Bad gateway", { status: 502 })],
  ] as const)
    test(`a title is not kept when ${how} as Stremio ${when} about what waits of it`, async () => {
      const library = stremioLibrary(record(-60, {}, { removed: true, temp: true }));
      await away(library, () => notePlay("made-up", play(0)));
      let hiccups = 1;
      first(async (address) =>
        address.endsWith(question) && hiccups-- > 0 ? hiccup() : undefined,
      );
      await assert.rejects(saveStremioBookmark("made-up", "tt1", { name: "One" }));
      assert.deepEqual([library.items.get("tt1")!.removed, waits()], [true, true]);
      await saveStremioBookmark("made-up", "tt1", { name: "One" });
      assert.deepEqual([library.items.get("tt1")!.removed, waits()], [false, false]);
      assert.equal(inAccount(library).timeOffset, 600_000);
    });

test("a title is kept, and what is played of it at that moment is not lost", async () => {
  const library = stremioLibrary(record(-60, {}, { removed: true, temp: true }));
  await away(library, () => notePlay("made-up", play(-1, over)));
  let isNoted = false;
  first(async () => {
    if (!isNoted) notePlay("made-up", play(0, { videoId: "tt1:1:5" }));
    isNoted = true;
  });
  await saveStremioBookmark("made-up", "tt1", { name: "One" });
  assert.equal(library.items.get("tt1")!.removed, false);
  const { video_id, timesWatched } = inAccount(library);
  assert.deepEqual([video_id, timesWatched], ["tt1:1:5", 4]);
});

test("whose a sign-in is can be known at the next start only", async () => {
  const library = stremioLibrary();
  live("one");
  signIn("made-up", "one", "stremio:made-up");
  await away(library, () => notePlay("made-up", play(0)));
  signIn("made-up", "one", "anna");
  library.answers = false;
  await nextDay();
  assert.equal(line()[0].user, "anna");
});

test("once it is known whose a sign-in is, what waits goes to nobody else", async () => {
  for (const [key, user] of [
    ["made-up", "anna"],
    ["next", "anna"],
  ]) {
    const library = stremioLibrary();
    live("one");
    signIn("made-up", "one", "stremio:made-up");
    await away(library, () => notePlay("made-up", play(0)));
    signIn(key, "one", user);
    await away(library, () => key === "made-up" && notePlay(key, play(1)));
    ends(key);
    signIn("another", "one", "ben");
    await flushWriteQueue();
    assert.deepEqual([library.items.size, waits()], [0, true]);
    signIn("again", "one", "anna");
    await flushWriteQueue();
    assert.deepEqual([library.items.size, waits()], [1, false]);
  }
});

test("a title is kept, also when what was played of it is sent at that moment", async () => {
  const library = stremioLibrary(record(-60, {}, { removed: true, temp: true }));
  await away(library, () => notePlay("made-up", play(0)));
  library.slowReads = true;
  await Promise.all([flushWriteQueue(), saveStremioBookmark("made-up", "tt1", { name: "One" })]);
  assert.equal(library.items.get("tt1")!.removed, false);
  assert.equal(inAccount(library).timeOffset, 600_000);
});

test("a play that comes while a change is sent is not lost with it", async () => {
  const library = stremioLibrary(record(-60));
  await away(library, () => cloudLibraryPut("made-up", record(-10) as unknown as LibraryItem));
  notePlay("made-up", play(0));
  const ticked = record(1, { watched: "tt1:1:4:4:more-ticks" }) as unknown as LibraryItem;
  await cloudLibraryPut("made-up", ticked);
  await flushTitle("made-up", "tt1", true);
  const { watched, timeOffset } = inAccount(library);
  assert.deepEqual([watched, timeOffset], ["tt1:1:4:4:more-ticks", 600_000]);
});

test("a change that is refused does not drop what was played before", async () => {
  const library = stremioLibrary(record(-60));
  const ticked = record(1, { watched: "tt1:1:4:4:more-ticks" }) as unknown as LibraryItem;
  await away(library, async () => {
    notePlay("made-up", play(0));
    await cloudLibraryPut("made-up", ticked, { ticksBefore: "tt1:1:3:3:some-ticks" });
  });
  await flushWriteQueue();
  const { watched, timeOffset } = inAccount(library);
  assert.deepEqual([watched, timeOffset], ["tt1:1:4:4:more-ticks", 600_000]);
});

test("a play that comes while others are sent is not lost with them, and they count once", async () => {
  const library = stremioLibrary(record(-60));
  await away(library, () => {
    notePlay("made-up", play(0, over));
    notePlay("made-up", play(1, { ...over, videoId: "tt1:1:5" }));
  });
  const real = globalThis.fetch;
  globalThis.fetch = (async (input: string, init?: RequestInit) => {
    if (String(input).endsWith("/datastorePut"))
      notePlay("made-up", play(2, { videoId: "tt1:1:6" }));
    return real(input, init);
  }) as typeof fetch;
  await flushWriteQueue();
  globalThis.fetch = real;
  assert.equal(inAccount(library).video_id, "tt1:1:5");
  await flushTitle("made-up", "tt1", true);
  assert.deepEqual([inAccount(library).video_id, inAccount(library).timesWatched], ["tt1:1:6", 5]);
});

for (const answers of [false, true])
  test(`a card that is put away takes its place along, ${answers ? "at once" : "later"}`, async () => {
    const before = record(-60, { video_id: "tt1:1:4" });
    const library = stremioLibrary(before);
    await away(library, () => notePlay("made-up", play(0)));
    library.answers = answers;
    await cloudClearPosition("made-up", card(0), at(1));
    assert.equal(waits(), !answers);
    library.answers = true;
    await flushWriteQueue();
    const { timeOffset, watched, timesWatched } = inAccount(library);
    assert.deepEqual([timeOffset, watched, timesWatched], [0, before.state.watched, 3]);
    // Other devices only fetch what has a new time.
    assert.equal(library.items.get("tt1")!._mtime, at(1));
  });

test("a card that is played once more after it was put away has its new place, and its episodes", async () => {
  const library = stremioLibrary(record(-60));
  const old = record(-90, { watched: "tt1:1:1:1:few-ticks" }) as unknown as LibraryItem;
  await away(library, async () => {
    await cloudClearPosition("made-up", old, at(0));
    notePlay("made-up", play(1));
  });
  await flushWriteQueue();
  const { timeOffset, watched } = inAccount(library);
  assert.deepEqual([timeOffset, watched], [600_000, "tt1:1:3:3:some-ticks"]);
});

test("it does not come back when the account refuses to take that", async () => {
  const library = stremioLibrary(record(-60, { video_id: "tt1:1:4" }));
  await away(library, () => notePlay("made-up", play(0)));
  const takesAgain = first(async (address) => {
    if (address.endsWith("/datastorePut")) throw new TypeError("Failed to fetch");
  });
  assert.equal(await cloudClearPosition("made-up", card(0), at(1)), false);
  takesAgain();
  await flushWriteQueue();
  assert.equal(inAccount(library).timeOffset, 0);
});

for (const plays of [[], [play(-10)]])
  test(`it does not when Harbor is closed before the account answers, ${plays.length} plays wait`, async () => {
    const library = stremioLibrary(record(-60, { video_id: "tt1:1:4" }));
    await away(library, () => plays.forEach((one) => notePlay("made-up", one)));
    let givesUp!: () => void;
    const answersAgain = first(async () => {
      await new Promise<void>((done) => (givesUp = done));
      throw new TypeError("Failed to fetch");
    });
    const open = cloudClearPosition("made-up", card(-10), at(0));
    const kept = localStorage.getItem(LINE) ?? "[]";
    await turns();
    givesUp();
    await open;

    answersAgain();
    localStorage.setItem(LINE, kept);
    await nextDay();
    const { timeOffset, watched, timesWatched } = inAccount(library);
    assert.deepEqual([timeOffset, watched, timesWatched], [0, "tt1:1:3:3:some-ticks", 3]);
  });

test("an episode that was watched to its end before its card was put away counts", async () => {
  const library = stremioLibrary(record(-60));
  await away(library, async () => {
    notePlay("made-up", play(0, over));
    await cloudClearPosition("made-up", card(0), at(1));
  });
  await flushWriteQueue();
  assert.deepEqual([inAccount(library).timeOffset, inAccount(library).timesWatched], [0, 4]);
});

test("a card is put away at once, also when the clock of another device is ahead", async () => {
  const library = stremioLibrary(record(90));
  assert.equal(await cloudClearPosition("made-up", card(90, 3), at(0)), true);
  assert.equal(inAccount(library).timeOffset, 0);
});

test("what a phone went on with stays when the card of the episode before is put away", async () => {
  const library = stremioLibrary(record(-60));
  await away(library, () => notePlay("made-up", play(-30)));
  const since = record(-10, { video_id: "tt1:1:5" });
  library.items.set("tt1", since);
  assert.equal(await cloudClearPosition("made-up", card(-30), at(0)), true);
  assert.deepEqual([library.items.get("tt1"), waits()], [since, false]);
});

test("the place of a later episode stays when an old card is put away", async () => {
  const library = stremioLibrary(record(-60));
  await away(library, () => notePlay("made-up", play(0)));
  assert.equal(await cloudClearPosition("made-up", card(-60, 3), at(1)), true);
  await flushWriteQueue();
  assert.deepEqual(
    [inAccount(library).video_id, inAccount(library).timeOffset],
    ["tt1:1:4", 600_000],
  );
});

test("it still waits after Harbor was closed, and an older Harbor finds no record to send", async () => {
  const library = stremioLibrary(record(-60));
  await away(library, () => notePlay("made-up", play(0)));
  assert.equal("item" in line()[0], false);
  await nextDay();
  assert.deepEqual([inAccount(library).timeOffset, inAccount(library).timesWatched], [600_000, 3]);
});

for (const since of ["nothing", "the next episode"])
  test(`what waits goes to the same account with its next sign-in, after ${since}`, async () => {
    const library = stremioLibrary(record(-60));
    ends("made-up");
    notePlay("made-up", play(0, over));
    assert.equal(await flushTitle("made-up", "tt1", true), false);

    signIn("the-next");
    if (since !== "nothing") notePlay("the-next", play(5, { videoId: "tt1:1:5" }));
    assert.equal(await flushTitle("the-next", "tt1"), true);
    assert.equal(waits(), false);
    const { video_id, timesWatched } = inAccount(library);
    assert.deepEqual([video_id, timesWatched], [since === "nothing" ? "tt1:1:4" : "tt1:1:5", 4]);
  });

test("so does what an older Harbor has left behind", async () => {
  const library = stremioLibrary(record(-60));
  const change = record(0, { watched: "tt1:1:4:4:more-ticks" });
  localStorage.setItem(LINE, JSON.stringify([{ authKey: "made-up", item: change }]));
  ends("made-up");
  await nextDay();
  assert.equal(inAccount(library).watched, "tt1:1:3:3:some-ticks");
  signIn("the-next");
  await nextDay();
  assert.equal(inAccount(library).watched, "tt1:1:4:4:more-ticks");
});

test("it does not go into the account of somebody else who signs in", async () => {
  const library = stremioLibrary(record(-60));
  ends("made-up");
  notePlay("made-up", play(0));
  signIn("the-next", "one", "somebody else");
  await flushWriteQueue();
  assert.deepEqual([library.writes, waits()], [0, true]);
});

test("a change that is refused after the sign-in has ended goes along with the next one too", async () => {
  const library = stremioLibrary(record(-60));
  ends("made-up");
  notePlay("made-up", play(0));
  localStorage.removeItem(stremioSessionKey("one"));
  const ticked = record(1, { watched: "tt1:1:4:4:more-ticks" }) as unknown as LibraryItem;
  await cloudLibraryPut("made-up", ticked, { ticksBefore: "tt1:1:3:3:some-ticks" });
  signIn("the-next");
  await flushWriteQueue();
  const { watched, timeOffset } = inAccount(library);
  assert.deepEqual([watched, timeOffset], ["tt1:1:4:4:more-ticks", 600_000]);
});

test("nor does the last save of a film stay behind, made after somebody signed in again", async () => {
  const library = stremioLibrary(record(-60));
  ends("made-up");
  notePlay("made-up", play(0));
  signIn("the-next");
  notePlay("made-up", play(1, { positionMs: 660_000 }));
  await flushWriteQueue();
  assert.deepEqual([inAccount(library).timeOffset, waits()], [660_000, false]);
});

test("nor does the first save, made after somebody signed in again", async () => {
  const library = stremioLibrary(record(-60));
  ends("made-up");
  // Harbor looks for what waits once a minute, and nothing does.
  await flushWriteQueue();
  signIn("the-next");
  notePlay("made-up", play(0));
  await flushWriteQueue();
  assert.deepEqual([inAccount(library).timeOffset, waits()], [600_000, false]);
});

test("whose id an older Harbor made up has their next sign-in in the same profile", async () => {
  const library = stremioLibrary(record(-60));
  live("one", "two");
  signIn("made-up", "one", "stremio:made-up");
  ends("made-up");
  notePlay("made-up", play(0));
  localStorage.removeItem(stremioSessionKey("one"));
  signIn("of-two", "two", "somebody-else");
  await flushWriteQueue();
  assert.equal(library.writes, 0);
  signIn("the-next");
  await flushWriteQueue();
  assert.equal(inAccount(library).timeOffset, 600_000);
});

test("it finds the next sign-in among people without one, and with a broken one", async () => {
  const library = stremioLibrary(record(-60));
  ends("made-up");
  notePlay("made-up", play(0));
  live("nobody", "broken", "half", "one");
  localStorage.setItem(stremioSessionKey("broken"), "{");
  localStorage.setItem(stremioSessionKey("half"), JSON.stringify({ user: { _id: "u" } }));
  signIn("the-next");
  await flushWriteQueue();
  assert.equal(inAccount(library).timeOffset, 600_000);
});

test("two people have one account, and one of them signs out: all they played counts as it came", async () => {
  const library = stremioLibrary(record(-60));
  live("one", "two");
  signIn("of-two", "two");
  await away(library, () => {
    notePlay("made-up", play(0, over));
    notePlay("of-two", play(5, { ...over, videoId: "tt1:1:5" }));
    notePlay("made-up", play(10, { videoId: "tt1:1:6" }));
  });
  localStorage.removeItem(stremioSessionKey("one"));
  await flushWriteQueue();
  const { video_id, timesWatched } = inAccount(library);
  assert.deepEqual([video_id, timesWatched, waits()], ["tt1:1:6", 5, false]);
});

test("nor is a change lost that waits for the one who stays", async () => {
  const library = stremioLibrary(record(-60));
  live("one", "two");
  signIn("of-two", "two");
  await away(library, async () => {
    const ticked = record(5, { watched: "tt1:1:4:4:more-ticks" }) as unknown as LibraryItem;
    await cloudLibraryPut("of-two", ticked, { ticksBefore: "tt1:1:3:3:some-ticks" });
    notePlay("made-up", play(10));
  });
  localStorage.removeItem(stremioSessionKey("one"));
  ends("made-up");
  await flushWriteQueue();
  await flushWriteQueue();
  const { watched, timeOffset } = inAccount(library);
  assert.deepEqual([watched, timeOffset], ["tt1:1:4:4:more-ticks", 600_000]);
});

test("of two people with the same account the one who played last counts", async () => {
  const library = stremioLibrary(record(-60));
  live("one", "two");
  signIn("of-two", "two");
  await away(library, () => {
    notePlay("made-up", play(0));
    notePlay("of-two", play(5, { videoId: "tt1:1:5" }));
  });
  await flushWriteQueue();
  assert.equal(inAccount(library).video_id, "tt1:1:5");
});

const titles = ["tt1", "tt2", "tt3"];
const playAll = () =>
  titles.forEach((id) => notePlay("made-up", play(0, { ...film, id, videoId: id })));

test("an account that does not answer is asked once, however many titles wait", async () => {
  const library = stremioLibrary();
  await away(library, playAll);
  let questions = 0;
  const answersAgain = first(async () => {
    questions += 1;
    throw new TypeError("Failed to fetch");
  });
  await flushWriteQueue();
  assert.equal(questions, 1);
  answersAgain();
  await flushWriteQueue();
  assert.deepEqual([...library.items.keys()].sort(), titles);
});

test("a title is asked for once, also when it is sent from two sides at the same moment", async () => {
  const library = stremioLibrary();
  await away(library, playAll);
  await Promise.all([flushWriteQueue(), flushWriteQueue()]);
  assert.deepEqual(library.asked.sort(), titles);
});

test("a play that comes while the account stays silent is the one that waits", async () => {
  const library = stremioLibrary(record(-60));
  await away(library, () => notePlay("made-up", play(0)));
  const answersAgain = first(async () => {
    notePlay("made-up", play(5, { videoId: "tt1:1:5" }));
    throw new TypeError("Failed to fetch");
  });
  await flushWriteQueue();
  answersAgain();
  await flushWriteQueue();
  assert.equal(inAccount(library).video_id, "tt1:1:5");
});

// Without a record it cannot be told whether the account is silent, so the others wait for the next pass.
for (const [refused, passes] of [
  ["/datastoreGet", 2],
  ["/datastorePut", 1],
] as const)
  test(`a title that is refused at ${refused} does not hold up the others`, async () => {
    const library = stremioLibrary();
    await away(library, playAll);
    const [one, ...others] = line().map(({ plays }: { plays: Play[] }) => plays[0].id);
    first(async (address, { ids, changes }) => {
      const id = ids?.[0] ?? changes?.[0]._id;
      return address.endsWith(refused) && id === one ? refusal() : undefined;
    });
    for (let pass = 0; pass < passes; pass += 1) await flushWriteQueue();
    assert.deepEqual([...library.items.keys()].sort(), others.sort());
    assert.equal(line().length, 1);
  });

test("it waits on when Nuvio is chosen at that moment", async () => {
  const library = stremioLibrary(record(-60));
  await away(library, () => notePlay("made-up", play(0)));
  library.slowReads = true;
  const sending = flushWriteQueue();
  localStorage.setItem("harbor.account-provider", "nuvio");
  await sending;
  library.slowReads = false;
  assert.equal(inAccount(library).timeOffset, 100_000);

  localStorage.setItem("harbor.account-provider", "stremio");
  await flushWriteQueue();
  assert.equal(inAccount(library).timeOffset, 600_000);
});
