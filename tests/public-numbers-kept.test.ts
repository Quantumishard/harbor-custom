import assert from "node:assert/strict";
import test from "node:test";
import { stremioLibrary } from "./helpers/stremio-library";

const { applyAuthResult } = await import("../src/lib/theme-auth.ts");
const { reportOwnProfileWrite } = await import("../src/lib/social/own-profile-sink.ts");
const { syncProfileStats } = await import("../src/lib/social/stats-sync.ts");

const movie = (id: string) => ({
  _id: id,
  type: "movie",
  name: id,
  _mtime: "2026-12-01T00:00:00.000Z",
  state: { flaggedWatched: 1, timesWatched: 1, overallTimeWatched: 6_000_000 },
});

/** The numbers that go to the public profile when the regular upload runs. */
async function uploaded(answers: boolean) {
  const library = stremioLibrary(movie("tt1"), movie("tt2"), movie("tt3"));
  library.answers = answers;
  localStorage.setItem("harbor.moviewatched.v1", JSON.stringify(["tt1"]));
  applyAuthResult({ token: "t", refresh: "r", user: { id: "u", username: "a", handle: "a" } });
  reportOwnProfileWrite({ handle: "a", isOwner: true, shareActivity: true });
  const sent: unknown[] = [];
  const others = globalThis.fetch;
  globalThis.fetch = (async (input: string, init?: RequestInit) => {
    if (!String(input).includes("/u/me/stats")) return others(input, init);
    sent.push(JSON.parse(String(init?.body)));
    return Response.json({});
  }) as typeof fetch;
  await syncProfileStats("made-up", 7);
  globalThis.fetch = others;
  return sent;
}

test("the numbers of the whole library are uploaded", async () => {
  assert.deepEqual(await uploaded(true), [
    { watched: 3, mangaRead: 7, moviesWatched: 3, episodesWatched: 0, minutesWatched: 300 },
  ]);
});

test("a library that does not answer leaves the public numbers as they are", async () => {
  assert.deepEqual(await uploaded(false), [{ mangaRead: 7 }]);
});
