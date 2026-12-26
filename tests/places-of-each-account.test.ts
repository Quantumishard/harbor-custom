import "./_localstorage-stub.ts";
import assert from "node:assert/strict";
import test, { beforeEach } from "node:test";
import { resolveStartMs } from "../src/lib/player/resume-start.ts";
import {
  adoptRemoteResume,
  clearResume,
  clearResumeBatch,
  lastPlayedEpisode,
  readResumeMs,
  saveResumeBatch,
  saveResumeMs,
} from "../src/lib/resume.ts";

const MIN = 60_000;
Object.assign(globalThis, { location: new URL("https://tauri.localhost") });

/** Anna and Ben have a Stremio account each, and Kim watches with Anna's. */
function opens(name: "anna" | "ben" | "kim") {
  const profiles = [
    { id: "anna", isPrimary: true, shareStremioWith: null },
    { id: "ben", shareStremioWith: null },
    { id: "kim", shareStremioWith: "anna" },
  ];
  localStorage.setItem("harbor.profiles.v1", JSON.stringify({ profiles, activeId: name }));
}

/** What the player keeps for the one who is there. */
const watches = (name: string, minutes: number, episode = 1) =>
  saveResumeMs("tt1", minutes * MIN, 1, episode, undefined, undefined, undefined, name);
const startsAt = (episode = 1) => readResumeMs("tt1", 1, episode) / MIN;

beforeEach(() => {
  localStorage.clear();
  opens("anna");
});

test("nobody starts where somebody with another account has stopped", () => {
  watches("anna", 24);
  opens("ben");
  assert.equal(startsAt(), 0);
  watches("ben", 5);
  opens("anna");
  assert.equal(startsAt(), 24);
});

test("nor goes on with the episode that somebody with another account has watched", () => {
  watches("ben", 5, 2);
  watches("anna", 24, 3);
  opens("ben");
  assert.equal(lastPlayedEpisode("tt1")?.episode, 2);
});

test("those who share an account go on where the other one has stopped", () => {
  watches("anna", 24);
  opens("kim");
  assert.equal(startsAt(), 24);
  watches("kim", 30);
  opens("anna");
  assert.equal(startsAt(), 30);
});

test("what an account says is only for those who have it", () => {
  adoptRemoteResume("tt1", 24 * MIN, Date.now(), 1, 1);
  saveResumeBatch([{ id: "tt1", ms: 12 * MIN, season: 1, episode: 2 }]);
  opens("kim");
  assert.deepEqual([startsAt(1), startsAt(2)], [24, 12]);
  opens("ben");
  assert.deepEqual([startsAt(1), startsAt(2)], [0, 0]);
});

test("an account that answers late is not that of the one who is there by then", () => {
  opens("ben");
  saveResumeBatch([{ id: "tt1", ms: 24 * MIN, season: 1, episode: 1 }], "anna");
  assert.equal(startsAt(), 0);
  opens("anna");
  assert.equal(startsAt(), 24);
});

test("nor is it when the film was started before somebody else was chosen", async () => {
  const at = { season: 1, episode: 1 };
  globalThis.fetch = (async () => {
    opens("ben");
    const state = { ...at, timeOffset: 24 * MIN, duration: 60 * MIN };
    return Response.json({ result: [{ _id: "tt1", _mtime: Date.now(), state }] });
  }) as typeof fetch;
  const film = { metaId: "tt1", imdbId: null, imdbVerified: false, openingVid: null, ...at };
  const start = await resolveStartMs({ ...film, authKey: "key-anna" });
  assert.equal(start.ms, 24 * MIN);
  assert.equal(startsAt(), 0);
  opens("anna");
  assert.equal(startsAt(), 24);
});

test("what a tracker says is for everybody, since all have the same one", () => {
  saveResumeBatch([{ id: "tt1", ms: 24 * MIN, season: 1, episode: 1, source: "trakt" }]);
  opens("ben");
  assert.equal(startsAt(), 24);
});

for (const [how, clears] of [
  ["one", () => clearResume("tt1", 1, 1)],
  ["many", () => clearResumeBatch([{ id: "tt1", season: 1, episode: 1 }])],
] as const)
  test(`a place that is taken away, ${how} at once, does not come back`, () => {
    watches("ben", 5);
    watches("anna", 24);
    clears();
    assert.equal(startsAt(), 0);
    opens("ben");
    assert.equal(startsAt(), 5);
  });
