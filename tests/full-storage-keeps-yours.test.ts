import "./_localstorage-stub.ts";
import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { toggleEBookFavorite, toggleEBookLibrary, toggleEBookReadLater } from "@/lib/ebook/library";
import { durableSetItem, setDurableQuotaRescue } from "@/lib/durable-store";
import { recordManualWatchedMeta, setManualWatched } from "@/lib/manual-watched";
import { saveLocalCw } from "@/lib/local-cw";
import { setMovieWatchedLocalAcknowledged } from "@/lib/movie-watched";
import { dismissEpisodes } from "@/lib/new-episodes";
import { writePendingDeletes, writePendingUpserts } from "@/lib/nuvio/nuvio-library";
import { savePlayback } from "@/lib/playback-history";
import { recordPendingResume } from "@/lib/publicmetadb/pending-sync";
import { saveResumeMs } from "@/lib/resume";
import { recordPendingWatch } from "@/lib/simkl/pending-sync";
import { cloudLibraryPut } from "@/lib/stremio-write-queue";
import { durableQuotaRescue } from "@/lib/storage-recovery";
import { recordPendingStop } from "@/lib/trakt/pending-sync";
import { recordWatchEvent } from "@/lib/watch-events";
import { recordWatchedBy } from "@/lib/watched-by";
import { setWatchedFlagAcknowledged } from "@/lib/watched-flag";
import { addToWatchlist } from "@/lib/watchlist";

Object.assign(globalThis, { location: new URL("https://tauri.localhost") });
globalThis.fetch = async () => {
  throw new TypeError("offline");
};
const profiles = [{ id: "anna", isPrimary: true, shareStremioWith: null }];
localStorage.setItem("harbor.profiles.v1", JSON.stringify({ profiles, activeId: "anna" }));

// As each start of Harbor does it.
setDurableQuotaRescue(durableQuotaRescue);

const ID = "tt0000001";
const CACHE = "harbor.tmdb.imdb.v1";
const title = { id: ID, type: "movie" as const, name: "A film" };
const book = { id: ID, title: "A book" } as Parameters<typeof toggleEBookLibrary>[0];

/** The storage takes nothing more while the cache of a service is in it, or nothing at all. */
function fill(t: TestContext, cache = true) {
  if (cache) localStorage.setItem(CACHE, "what TMDB says any time".repeat(1_000));
  const write = localStorage.setItem;
  t.mock.method(localStorage, "setItem", (key: string, value: string) => {
    if (!cache || localStorage.getItem(CACHE) != null)
      throw new DOMException("full", "QuotaExceededError");
    write(key, value);
  });
}

/** Where the title stands in what outlasts the evening. */
const places = () =>
  Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i)!).filter((key) =>
    `${key} ${localStorage.getItem(key)}`.includes(ID),
  );

const DOES: Record<string, () => unknown> = {
  "where somebody stopped": () => saveResumeMs(ID, 600_000),
  "what somebody has begun": () =>
    saveLocalCw({ ...title, positionMs: 600_000, durationMs: 6_000_000, t: Date.now() }),
  "a ticked episode": () => setManualWatched(ID, 1, 1, true),
  "a title among the watched": () => recordManualWatchedMeta(ID, { type: "series", name: ID }),
  "a film marked as watched": () => setMovieWatchedLocalAcknowledged(ID, true),
  "a show marked as watched": () => setWatchedFlagAcknowledged(ID, true),
  statistics: () => recordWatchEvent({ ...title, at: Date.now() }),
  "what was played": () => savePlayback(ID, { infoHash: "a".repeat(40), title: ID }),
  "a title to watch later": () => addToWatchlist(title),
  "a new episode put away": () => dismissEpisodes([`${ID}:1:1`]),
  "who has watched something": () => recordWatchedBy(ID, "anna"),
  "a book in the library": () => toggleEBookLibrary(book),
  "a favourite book": () => toggleEBookFavorite(book),
  "a book to read later": () => toggleEBookReadLater(book),
  "a change that waits for Stremio": () =>
    cloudLibraryPut("key", {
      _id: ID,
      type: "movie",
      name: ID,
      state: {},
      _mtime: "2026-12-25T00:00:00Z",
    } as never),
  "a title that waits for Nuvio": () => writePendingUpserts(1, [{ content_id: ID } as never], "a"),
  "a removal that waits for Nuvio": () =>
    writePendingDeletes(1, [{ content_id: ID, content_type: "movie" }], "a"),
  "an episode that waits for Trakt": () => recordPendingStop(ID, { season: 1, episode: 1 }, 100),
  "an episode that waits for Simkl": () => recordPendingWatch(ID, { season: 1, episode: 1 }),
  "a place that waits for PublicMetaDB": () =>
    recordPendingResume(
      { media_type: "movie", id_type: "imdb", id_value: ID } as never,
      600_000,
      6_000_000,
    ),
};

for (const [what, doIt] of Object.entries(DOES))
  test(`a storage full of caches still keeps ${what}`, async (t) => {
    t.after(() => places().forEach((key) => localStorage.removeItem(key)));
    assert.deepEqual(places(), []);
    fill(t);
    await doIt();
    assert.notDeepEqual(places(), []);
  });

test("a storage full of somebody's own things says no to more of them", (t) => {
  fill(t, false);
  assert.throws(() => durableSetItem("harbor.watchlist.v1.anna", "[]"), {
    name: "QuotaExceededError",
  });
});
