import assert from "node:assert/strict";
import test from "node:test";
import { turns } from "./helpers/flaky-service";
import { stremioLibrary } from "./helpers/stremio-library";

const { library, libraryGetOneStrict } = await import("../src/lib/stremio.ts");
const { saveStremioBookmark } = await import("../src/lib/stremio-bookmark.ts");
const { flushTitle, flushWriteQueue, notePlay } = await import("../src/lib/stremio-write-queue.ts");
const { runImport } = await import("../src/lib/trakt/watchlist-sync.ts");
const { toggleWatchlist, watchlistHas } = await import("../src/lib/watchlist.ts");

const held = () => ({
  _id: "tt1",
  name: "One",
  type: "series",
  removed: false,
  temp: false,
  _mtime: "2026-01-02T00:00:00.000Z",
  state: { video_id: "tt1:1:3", watched: "tt1:1:3:3:some-ticks", timesWatched: 3 },
});

/** An account that takes what is written, and answers every question with `body`. */
function answering(body: string) {
  const account = stremioLibrary(held());
  const real = globalThis.fetch;
  globalThis.fetch = (async (address: string, init?: RequestInit) =>
    address.endsWith("/datastorePut") ? real(address, init) : new Response(body)) as typeof fetch;
  return { account, answersAgain: () => void (globalThis.fetch = real) };
}

for (const [what, body] of [
  ["nothing", ""],
  ["without a result", "{}"],
  ["with an empty result", '{"result":null}'],
]) {
  test(`an account that answers ${what} does not say that it has nothing`, async () => {
    const { account } = answering(body);
    await assert.rejects(library("made-up"));
    await assert.rejects(libraryGetOneStrict("made-up", "tt1"));
    await assert.rejects(saveStremioBookmark("made-up", "tt1", { name: "One" }));
    assert.deepEqual(account.items.get("tt1"), held());
  });

  test(`what is played while it answers ${what} takes nothing out of it`, async () => {
    const { account, answersAgain } = answering(body);
    notePlay("made-up", {
      id: "tt1",
      name: "One",
      poster: null,
      isAnime: false,
      isSeries: true,
      isEpisode: true,
      videoId: "tt1:1:4",
      at: new Date().toISOString(),
      positionMs: 600_000,
      durationMs: 3_000_000,
      failed: false,
      isOver: false,
      isFinale: false,
    });
    assert.equal(await flushTitle("made-up", "tt1", true), false);
    assert.deepEqual(account.items.get("tt1"), held());

    answersAgain();
    await flushWriteQueue();
    const { watched, timesWatched, timeOffset } = account.items.get("tt1")!.state;
    assert.deepEqual([watched, timesWatched, timeOffset], ["tt1:1:3:3:some-ticks", 3, 600_000]);
  });
}

const film = { type: "movie" as const, title: "Two", year: 2020, ids: { imdb: "tt2" } };

test("an import from Trakt counts what the account has taken", async () => {
  const { answersAgain } = answering("");
  assert.deepEqual(await runImport("made-up", [film]), { total: 1, added: 0 });
  answersAgain();
  assert.deepEqual(await runImport("made-up", [film]), { total: 1, added: 1 });
});

test("a title that is saved while the account is silent has its heart under both of its names", async () => {
  answering("");
  toggleWatchlist({ id: "tmdb:movie:2", imdbId: "tt2", type: "movie", name: "Two" });
  await turns();
  assert.deepEqual([watchlistHas("tmdb:movie:2"), watchlistHas("tt2")], [true, true]);
});

test("only a Stremio refusal can displace a key and errors never repeat that key", async (t) => {
  const { getUser, StremioRefusal } = await import("../src/lib/stremio.ts");
  const original = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = original;
  });
  const key = "private-stremio-key";
  for (const status of [429, 503, 401, 200]) {
    globalThis.fetch = async () =>
      Response.json({ error: { message: "denied " + key } }, { status });
    await assert.rejects(getUser(key), (error) => {
      assert.equal(error instanceof StremioRefusal, status === 401 || status === 200);
      assert.ok(!String(error).includes(key));
      return true;
    });
  }
});
