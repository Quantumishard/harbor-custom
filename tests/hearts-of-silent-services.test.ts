import "./helpers/picker-dom.tsx";
import assert from "node:assert/strict";
import test from "node:test";
import { waitFor } from "./helpers/bounded-wait";
import { down, json } from "./helpers/flaky-service.ts";

const { stremioSessionKey } = await import("../src/lib/stremio-session.ts");
const { setSession } = await import("../src/lib/trakt/session.ts");
const { setWatchlistAggregate, watchlistAllIds } = await import("../src/lib/watchlist.ts");
const { refreshWatchlistAggregates } = await import("../src/lib/watchlist-sync.tsx");

const PERSON = "p-anna";
const profiles = [{ id: PERSON, isPrimary: true, shareStremioWith: null }];
localStorage.setItem("harbor.profiles.v1", JSON.stringify({ profiles, activeId: PERSON }));
localStorage.setItem(
  stremioSessionKey(PERSON),
  JSON.stringify({ authKey: "key", user: { _id: "anna", email: "" } }),
);
setSession({
  accessToken: "made up",
  refreshToken: "made up",
  createdAt: Math.floor(Date.now() / 1_000),
  expiresIn: 90 * 24 * 3_600,
  username: "anna",
});

/** What the services hold. Trakt answers with what `trakt` gives. */
let onStremio: string[] = [];
let trakt: () => Response | Promise<Response>;
globalThis.fetch = (async (input: string) => {
  if (String(input).includes("/sync/watchlist")) return trakt();
  const _mtime = new Date().toISOString();
  const items = onStremio.map((_id) => ({ _id, type: "movie", name: _id, _mtime, state: {} }));
  const list = String(input).endsWith("/datastoreMeta");
  return json({ result: list ? items.map((item) => [item._id, _mtime]) : items });
}) as typeof fetch;
const saved = (...ids: string[]) =>
  json(ids.map((imdb) => ({ type: "movie", movie: { title: imdb, year: 2020, ids: { imdb } } })));
const refresh = () => refreshWatchlistAggregates("key", true, false);

test("what is saved only on Trakt stays marked while Trakt does not answer", async () => {
  setWatchlistAggregate(["tt1", "tt2"]);
  onStremio = ["tt1"];
  trakt = () => down();
  await refresh();
  assert.deepEqual(watchlistAllIds(), ["tt1", "tt2"]);
});

test("an answer is not forgotten because an older question fails after it", async () => {
  onStremio = ["tt1"];
  let fails!: (answer: Response) => void;
  trakt = () => new Promise((answer) => (fails = answer));
  const older = refresh();
  await waitFor(() => !!fails, "the older Trakt watchlist request");
  trakt = () => saved("tt2");
  await refresh();
  assert.deepEqual(watchlistAllIds(), ["tt1", "tt2"]);
  fails(down());
  await older;

  // On a phone the first one is taken off.
  onStremio = [];
  trakt = () => down();
  await refresh();
  assert.deepEqual(watchlistAllIds(), ["tt2"]);
});
