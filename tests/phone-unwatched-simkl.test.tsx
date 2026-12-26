import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { later } from "./helpers/window-keys.tsx";

Object.assign(globalThis, { __APP_VERSION__: "0.0.0" });

const { runLibraryAction } = await import("@/lib/remote/library-commands");
const { setSession } = await import("@/lib/simkl/session");
const { setSession: setTraktSession } = await import("@/lib/trakt/session");

// Simkl knows no "not watched" for a movie, only the way out of the library. The PC asks before it
// does that. The phone cannot be asked, so a movie must stay there.

const before = globalThis.fetch;
let status = "completed";
let written: string[] = [];

beforeEach(() => {
  written = [];
  setSession({ accessToken: "made-up", username: "somebody" });
  setTraktSession({
    accessToken: "made-up",
    refreshToken: "made-up",
    createdAt: Math.floor(Date.now() / 1000),
    expiresIn: 90 * 24 * 3600,
    username: "somebody",
  });
  globalThis.fetch = (async (address: string | URL, init?: RequestInit) => {
    const url = new URL(String(address));
    if (init?.method === "POST") {
      written.push(`${url.host.includes("simkl") ? "Simkl" : "Trakt"} ${url.pathname}`);
      return Response.json({ deleted: { movies: 1 }, added: { movies: 1 }, not_found: {} });
    }
    if (!url.host.includes("simkl")) return Response.json([]);
    const movie = { status, movie: { title: "Heat", ids: { imdb: "tt0113277", simkl: 1 } } };
    return Response.json({ movies: [movie], shows: [], anime: [] });
  }) as typeof fetch;
});
afterEach(() => {
  setSession(null);
  setTraktSession(null);
  globalThis.fetch = before;
});

/** What the phone is told, null for nothing. */
async function unwatch(): Promise<string | null> {
  let told: string | null | undefined;
  runLibraryAction({
    action: "libraryAction",
    metaId: "tt0113277",
    metaType: "movie",
    name: "Heat",
    imdbId: "tt0113277",
    op: { kind: "watched", on: false },
  }).then(
    () => (told = null),
    (error: Error) => (told = error.message),
  );
  // Requests to Simkl keep a distance.
  await later(10);
  assert.notEqual(told, undefined, "it has ended");
  return told!;
}

test("Watched off on the phone leaves the movie in the Simkl library, and reports it", async () => {
  status = "completed";
  assert.match((await unwatch()) ?? "", /Simkl/);
  assert.deepEqual(written, ["Trakt /sync/history/remove"], "the rest still happens");
});

test("a movie that Simkl does not hold as watched gives no message", async () => {
  status = "plantowatch";
  assert.equal(await unwatch(), null);
  assert.deepEqual(written, ["Trakt /sync/history/remove"]);
});
