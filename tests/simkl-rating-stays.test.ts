import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import "./_localstorage-stub.ts";

const { setSession } = await import("@/lib/simkl/session");
const { removeFromWatchlist } = await import("@/lib/simkl/watchlist");

// Simkl can take a title off "Plan to Watch" only by removing it from the whole library, and that
// deletes the rating as well. A title that is not out yet can have one while it is only planned.

const before = globalThis.fetch;
/** The library as Simkl keeps it. The removal takes the title out with everything that belongs to it. */
let planned: { imdb: string; user_rating: number | null; kind: "movie" | "show" }[] = [];
beforeEach(() => {
  localStorage.clear();
  planned = [
    { imdb: "tt0000001", user_rating: 9, kind: "movie" },
    { imdb: "tt0000002", user_rating: null, kind: "movie" },
    { imdb: "tt0000003", user_rating: 7, kind: "show" },
    { imdb: "tt0000004", user_rating: null, kind: "show" },
  ];
  globalThis.fetch = (async (address: string | URL, init?: RequestInit) => {
    const { pathname } = new URL(String(address), "http://localhost");
    if (pathname.includes("/sync/all-items")) {
      const rows = (kind: "movie" | "show") =>
        planned
          .filter((title) => title.kind === kind)
          .map(({ imdb, user_rating }) => ({
            status: "plantowatch",
            user_rating,
            [kind]: { title: imdb, ids: { simkl: Number(imdb.slice(2)), imdb } },
          }));
      return Response.json({ movies: rows("movie"), shows: rows("show"), anime: [] });
    }
    if (pathname.endsWith("/sync/history/remove")) {
      const sent = JSON.parse(String(init?.body)) as Record<string, { ids: { imdb: string } }[]>;
      const gone = [...(sent.movies ?? []), ...(sent.shows ?? [])].map(({ ids }) => ids.imdb);
      planned = planned.filter(({ imdb }) => !gone.includes(imdb));
      const deleted = { movies: sent.movies?.length ?? 0, shows: sent.shows?.length ?? 0 };
      return Response.json({ deleted, not_found: { movies: [], shows: [] } });
    }
    return Response.json({});
  }) as typeof fetch;
  setSession({ accessToken: "made-up", username: "somebody" });
});
afterEach(() => {
  setSession(null);
  globalThis.fetch = before;
});
const there = () => planned.map(({ imdb }) => imdb);

test("a planned title with a rating stays on Simkl, one without is taken off", async () => {
  assert.equal(await removeFromWatchlist({ kind: "movie", ids: { imdb: "tt0000001" } }), false);
  assert.equal(await removeFromWatchlist({ kind: "show", ids: { imdb: "tt0000003" } }), false);
  assert.equal(await removeFromWatchlist({ kind: "movie", ids: { imdb: "tt0000002" } }), true);
  assert.equal(await removeFromWatchlist({ kind: "show", ids: { imdb: "tt0000004" } }), true);
  assert.deepEqual(there(), ["tt0000001", "tt0000003"]);
});
