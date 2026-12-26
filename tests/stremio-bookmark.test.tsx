import assert from "node:assert/strict";
import test from "node:test";
import "./helpers/window-keys.tsx";
import { turns } from "./helpers/flaky-service.ts";
import { stremioLibrary } from "./helpers/stremio-library";

const { watchlistProviderWrites } = await import("@/lib/media-provider-actions");
const { saveStremioBookmark } = await import("@/lib/stremio-bookmark");
const { withItemLock } = await import("@/lib/stremio-item-lock");
const { stremioSessionKey } = await import("@/lib/stremio-session");
const { toggleWatchlist, watchlistHas } = await import("@/lib/watchlist");

const title = { id: "tt1", type: "movie", name: "One" };
const signIn = (authKey: string) =>
  localStorage.setItem(stremioSessionKey("one"), JSON.stringify({ authKey, user: { _id: "u" } }));

/** Something else is being done with the title until `ready` is called. */
async function busy() {
  let ready!: () => void;
  void withItemLock("tt1", () => new Promise<void>((done) => (ready = done)));
  await turns();
  return ready;
}

test("a title is kept after what is being done with it", async () => {
  const library = stremioLibrary();
  const ready = await busy();
  const kept = saveStremioBookmark("made-up", "tt1", title);
  await turns();
  assert.deepEqual(library.asked, []);
  ready();
  await kept;
  assert.equal(library.items.get("tt1")?.removed, false);
});

test("a title that waits for its turn is not kept for whoever has signed in meanwhile", async () => {
  const library = stremioLibrary();
  const stremio = watchlistProviderWrites(title, true).find(
    ({ provider }) => provider === "Stremio",
  )!;
  const ready = await busy();
  const kept = stremio.run(() => {});
  await turns();
  signIn("another");
  ready();
  await assert.rejects(kept, /account changed/);
  assert.equal(library.writes, 0);
});

test("a title kept while Stremio is silent has its heart under both of its names", async (t) => {
  t.mock.method(console, "warn", () => {});
  stremioLibrary().answers = false;
  toggleWatchlist({ ...title, id: "tmdb:movie:1", imdbId: "tt1" });
  await turns();
  assert.equal(watchlistHas("tt1"), true);
});
