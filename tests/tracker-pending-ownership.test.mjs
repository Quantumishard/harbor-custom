import assert from "node:assert/strict";
import test from "node:test";
import "./_localstorage-stub.ts";
import * as trakt from "../src/lib/trakt/pending-sync.ts";
import * as simkl from "../src/lib/simkl/pending-sync.ts";
import * as traktSession from "../src/lib/trakt/session.ts";
import * as simklSession from "../src/lib/simkl/session.ts";

const profile = (id) =>
  localStorage.setItem("harbor.profiles.v1", JSON.stringify({ activeId: id }));
for (const [service, setSession, record, list, flush] of [
  [
    "trakt",
    traktSession.setSession,
    (id) => trakt.recordPendingStop(id, undefined, 100),
    trakt.listPendingStops,
    trakt.flushPendingStops,
  ],
  [
    "simkl",
    simklSession.setSession,
    (id) => simkl.recordPendingWatch(id, undefined),
    simkl.listPendingWatches,
    simkl.flushPendingWatches,
  ],
]) {
  const deps = (service, stop) => ({
    hasSession: () => true,
    resolveTarget: (id) => ({ kind: "movie", ids: { imdb: id } }),
    ...(service === "trakt"
      ? { commit: async (_target, metaId) => stop(metaId) }
      : {
          stopScrobble: async (metaId) => stop(metaId),
          recordWatched: async () => true,
        }),
  });
  test(`${service}: pending watches stay with their profile and keep newest 500`, () => {
    localStorage.clear();
    profile("first");
    for (let i = 0; i < 501; i++) record(`tt${i}`);
    assert.equal(list().length, 500);
    assert.equal(list()[0].metaId, "tt500");
    assert.equal(
      list().some((item) => item.metaId === "tt0"),
      false,
    );
    profile("second");
    assert.deepEqual(list(), []);
    record("tt9000");
    profile("first");
    assert.equal(list().length, 500);
    localStorage.clear();
  });
  test(`${service}: a profile switch during replay stops the remaining requests`, async () => {
    localStorage.clear();
    profile("first");
    record("tt1");
    record("tt2");
    let stops = 0;
    let history = 0;
    await flush({
      ...deps(service, async () => {
        stops++;
        profile("second");
        return service === "trakt" ? "recorded" : true;
      }),
      recordWatched: async () => {
        history++;
        return true;
      },
    });
    assert.equal(stops, 1);
    assert.equal(history, 0);
    profile("first");
    assert.equal(list().length, 2);
    localStorage.clear();
  });
  test(`${service}: another account interrupts replay within the same profile`, async () => {
    localStorage.clear();
    const signIn = (username) =>
      setSession({
        accessToken: "made-up",
        refreshToken: "made-up",
        createdAt: 1,
        expiresIn: 1,
        username,
      });
    signIn("first");
    record("tt1");
    record("tt2");
    let stops = 0;
    await flush(
      deps(service, async () => {
        stops++;
        signIn("second");
        record("tt3");
        return service === "trakt" ? "recorded" : true;
      }),
    );
    assert.equal(stops, 1);
    assert.deepEqual(
      list().map((item) => [item.metaId, item.account]),
      [
        ["tt3", "second"],
        ["tt2", "first"],
        ["tt1", "first"],
      ],
    );
    setSession(null);
    localStorage.clear();
  });
}
