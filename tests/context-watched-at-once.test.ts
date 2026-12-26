import assert from "node:assert/strict";
import test from "node:test";
import * as cache from "../src/lib/cache.ts";
import { flushPromises, hookHarness } from "./helpers/hook-harness.ts";

const nobody = {
  isAuthenticated: () => false,
  getSession: () => null,
  subscribeSession: () => () => {},
};

function menu() {
  let profile = "one";
  let watchedHere = false;
  let onTrakt = false;
  let answer = () => {};
  const h = hookHarness(
    "src/lib/context-watched-state.ts",
    "useContextWatchedState",
    {
      "./cache": cache,
      "./active-profile-id": { activeScopedProfileId: () => profile },
      "./settings": { useSettings: () => ({ settings: {} }) },
      "./watched-threshold": { isAnimePlayback: () => false, watchedThreshold: () => 85 },
      "./auth": {
        useAuth: () => ({ user: null, authKey: null }),
        readActiveStremioAuthKey: () => null,
      },
      "./membership-operations": {
        captureMembershipProfile: () => profile,
        isMembershipProfileCurrent: () => true,
      },
      "./stremio": { ANIME_CLOUD_ID: /^(kitsu|mal|anilist|anidb):/ },
      "./stremio-watched": {},
      "./cinemeta": {},
      "./aired": { airedOnly: (rows: unknown[]) => rows },
      "./media-provider-actions": {
        readTraktWatched: () =>
          new Promise((done) => {
            answer = () => done({ movie: onTrakt, episodes: new Set() });
          }),
      },
      "./trakt/session": {
        ...nobody,
        isAuthenticated: () => true,
        getSession: () => ({ username: "fixture" }),
      },
      "./trakt/ids": {
        stremioIdToTraktTarget: (id: string) => ({
          ok: true,
          target: { kind: "movie", ids: { imdb: id } },
        }),
      },
      "./publicmetadb/session": nobody,
      "./simkl/session": nobody,
      "./anilist/session": nobody,
      "./mal/session": nobody,
      "./anilist/sync": {},
      "./anilist/mutations": {},
      "./mal/mutations": {},
      "./simkl/ids": {},
      "./simkl/list-status": {},
      "./manual-watched": { manualWatchedVersion: () => 0, manualWatchedState: () => undefined },
      "./movie-watched": { movieWatchedVersion: () => 0, isMovieWatchedLocal: () => watchedHere },
      "./watched-flag": { isWatchedFlagged: () => false },
      "./episode-progress": {},
      "./series-episodes": {},
    },
    { window: { addEventListener() {}, removeEventListener() {} } },
  );
  const film = (id: string) => ({ meta: { id, type: "movie", name: "Film" } });
  return {
    open: (id: string, session: number) => h.render(film(id), session),
    async answered(watched: boolean) {
      onTrakt = watched;
      answer();
      await flushPromises();
    },
    set watchedHere(value: boolean) {
      watchedHere = value;
    },
    set profile(value: string) {
      profile = value;
    },
  };
}

test("a menu knows at once what Harbor knows, and says that it is only a guess", () => {
  const m = menu();
  let state = m.open("tt1", 1);
  assert.equal(state.summary, null);
  assert.equal(state.expected.status, "unwatched");
  assert.equal(state.guessed, true);
  m.watchedHere = true;
  state = m.open("tt2", 2);
  assert.equal(state.expected.status, "watched");
  assert.equal(state.guessed, true);
});

test("a menu that is opened again shows the last answer while it asks anew", async () => {
  const m = menu();
  m.open("tt1", 1);
  await m.answered(true);
  assert.equal(m.open("tt1", 1).summary.status, "watched");

  let state = m.open("tt1", 2);
  assert.equal(state.summary, null);
  assert.equal(state.expected.status, "watched");
  assert.equal(state.guessed, false);
  await m.answered(false);
  assert.equal(m.open("tt1", 2).summary.status, "unwatched");

  assert.equal(m.open("tt2", 3).guessed, true, "another title");
  m.profile = "two";
  state = m.open("tt1", 4);
  assert.equal(state.guessed, true, "another profile");
  assert.equal(state.expected.status, "unwatched");
});
