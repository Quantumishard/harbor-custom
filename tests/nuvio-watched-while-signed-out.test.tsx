import assert from "node:assert/strict";
import test from "node:test";
import { useEffect, useState } from "react";
import { openWithNuvio } from "./helpers/harbor-page.tsx";
import { nuvioFamily } from "./helpers/nuvio-family.ts";
import { act } from "./helpers/picker-dom.tsx";
import { later, settle } from "./helpers/window-keys.tsx";

const { dismissCw } = await import("@/lib/cw-dismiss");
const { clearLocalCw, listLocalCw } = await import("@/lib/local-cw");
const { markMetaWatched, unmarkMetaWatched } = await import("@/lib/mark-watched");
const { watchedProviderWrites, watchlistProviderWrites } =
  await import("@/lib/media-provider-actions");
const { signInWithEmailPassword, signOutNuvio } = await import("@/lib/nuvio/nuvio-auth");
const { getNuvioAccountId, isNuvioSignedIn, loadNuvioState, updateNuvioState } =
  await import("@/lib/nuvio/nuvio-client");
const { pullNuvioLibrarySnapshot, readCachedNuvioLibrary } =
  await import("@/lib/nuvio/nuvio-library");
const { deleteNuvioProfile, pullNuvioProfiles, updateNuvioProfile } =
  await import("@/lib/nuvio/nuvio-profiles");
const { useNuvioScrobble } = await import("@/lib/nuvio/nuvio-scrobble-hook");
const { readCachedDismissedNextUpKeys, startNuvioMutationRetry } =
  await import("@/lib/nuvio/nuvio-sync");
const { setPlaybackClock } = await import("@/lib/player/playback-clock");
const { readResumeMs, saveResumeMs } = await import("@/lib/resume");
const { removeFromWatchlistEntry, toggleWatchlist } = await import("@/lib/watchlist");

const film = (id: string) => ({ id, type: "movie", name: id }) as never;
const HOUR = 100 * 60;

let show!: (state: { id: string; status: string; at: number } | null) => void;

function Player({ id, status, at }: { id: string; status: string; at: number }) {
  const src = { url: `made-up:${id}`, meta: { id, type: "movie", name: id } } as never;
  useNuvioScrobble({ src, snap: { status, positionSec: at, durationSec: at ? HOUR : 0 } });
  return null;
}

/** What Harbor sends what waits with, and its player. */
function Harbor() {
  const [plays, setPlays] = useState<Parameters<typeof show>[0]>(null);
  show = setPlays;
  useEffect(startNuvioMutationRetry, []);
  return plays && <Player {...plays} />;
}

/** Somebody sees `id` up to a minute, in steps, and leaves the player. */
async function play(id: string, minutes: number[], then: () => unknown = () => {}) {
  await act(() => show({ id, status: "loading", at: 0 }));
  for (const minute of minutes) {
    await act(() => setPlaybackClock(minute * 60, minute * 60));
    await act(() => show({ id, status: "playing", at: minute * 60 }));
    await later(31);
    await then();
  }
  await act(() => show(null));
  await settle();
}

type Family = ReturnType<typeof nuvioFamily>;

/** Two is open on this PC, and `run` does something before and after the sign-in ran out. */
async function withTwo(run: (family: Family) => Promise<void>, made?: (family: Family) => void) {
  const { family, unmount } = await openWithNuvio(<Harbor />, () => {
    const family = nuvioFamily();
    made?.(family);
    updateNuvioState({ activeProfileIndex: 2 });
    return family;
  });
  try {
    await run(family);
  } finally {
    await unmount();
  }
}

async function signInRunsOut(family: Family) {
  family.endSignIn();
  await act(() => pullNuvioProfiles());
  await settle();
  assert.equal(isNuvioSignedIn(), false, "the page offers the sign-in");
  family.asked.length = 0;
}

/** Requests to the account. A change of the watchlist goes to Trakt as well. */
const askedOf = (family: Family) =>
  family.asked.filter((command) => command !== "watchlist" && command !== "remove");

async function signIn() {
  await act(async () => {
    const { ok } = await signInWithEmailPassword("somebody@home.example", "secret");
    assert.ok(ok);
  });
  await later(5);
}

test("what is marked while the sign-in is gone is in the account after the next one", async () => {
  await withTwo(
    async (family) => {
      await signInRunsOut(family);
      await act(() => markMetaWatched(film("tt1")));
      await act(() => unmarkMetaWatched(film("tt2")));
      await later(5);
      assert.deepEqual(askedOf(family), [], "nobody asks the account without a sign-in");
      assert.deepEqual(family.of(2).watched, ["tt2"]);
      await signIn();
      assert.deepEqual(family.of(2).watched, ["tt1"]);
      assert.deepEqual(family.of(1).watched, []);
    },
    (family) => family.tick(2, "tt2", 24),
  );
});

test("marks from the menu of a card arrive as well", async () => {
  await withTwo(async (family) => {
    await signInRunsOut(family);
    const mark = async (meta: never, episodes: object[]) => {
      const options = { episodes, videos: [1, 2].map((episode) => ({ season: 1, episode })) };
      const writes = watchedProviderWrites(meta, true, options as never);
      const nuvio = writes.find(({ provider }) => provider === "Nuvio");
      assert.ok(nuvio, "the account is one of the places");
      await act(() => nuvio.run(() => {}));
    };
    const show = { id: "tt5", type: "series", name: "tt5" } as never;
    await mark(film("tt1"), []);
    await mark(show, [{ season: 1, episode: 1 }]);
    await signIn();
    assert.deepEqual(family.of(2).watched, ["tt1", "tt5_s1e1"]);
  });
});

test("what is taken off Continue watching without a sign-in stays off", async () => {
  await withTwo(
    async (family) => {
      await signInRunsOut(family);
      const state = { timeOffset: 600_000, duration: 6_000_000 };
      const card = { _id: "tt1", type: "movie", name: "tt1", external: "nuvio", state } as never;
      await act(async () => {
        const { sync } = await dismissCw(card, null, { acknowledged: true });
        assert.equal(sync, "queued");
      });
      await later(5);
      assert.deepEqual(askedOf(family), []);
      assert.ok(readCachedDismissedNextUpKeys(2).has("tt1"));
      await signIn();
      assert.deepEqual(family.of(2).stopped, {});
    },
    (family) => family.stop(2, "tt1", 10, 24),
  );
});

test("a film seen without a sign-in, or while it ran out, goes on elsewhere", async () => {
  await withTwo(async (family) => {
    await play("tt1", [10, 20], () => family.endSignIn());
    await signInRunsOut(family);
    await play("tt2", [30]);
    await play("tt3", [97]);
    await later(5);
    assert.deepEqual(askedOf(family), []);
    await signIn();
    const { stopped, watched } = family.of(2);
    assert.deepEqual([stopped.tt1, stopped.tt2], [20, 30]);
    assert.deepEqual(watched, ["tt3"]);
  });
});

test("Continue watching and its places stay the same with and without the sign-in", async () => {
  await withTwo(async (family) => {
    await play("tt1", [10]);
    saveResumeMs("tt1", 10_000);
    const ids = () =>
      listLocalCw()
        .map((entry) => entry.id)
        .sort();
    assert.deepEqual(ids(), ["tt1"]);

    await signInRunsOut(family);
    assert.deepEqual([ids(), readResumeMs("tt1")], [["tt1"], 10_000]);
    saveResumeMs("tt1", 20_000);
    await play("tt2", [30]);

    await signIn();
    assert.deepEqual([ids(), readResumeMs("tt1")], [["tt1", "tt2"], 20_000]);
    clearLocalCw("tt1");
    clearLocalCw("tt2");
  });
});

test("the watchlist keeps what changes without a sign-in, and the account gets it", async () => {
  await withTwo(
    async (family) => {
      await act(() => pullNuvioLibrarySnapshot(2));
      await signInRunsOut(family);
      const listed = () =>
        readCachedNuvioLibrary(2)
          .map((item) => item.content_id)
          .sort();
      assert.deepEqual(listed(), ["tt2"]);
      await act(() => toggleWatchlist(film("tt1")));
      await act(() => removeFromWatchlistEntry(film("tt2")));
      const nuvio = watchlistProviderWrites(film("tt3"), true).find(
        ({ provider }) => provider === "Nuvio",
      );
      assert.ok(nuvio);
      await act(() => nuvio.run(() => {}));
      await later(5);
      assert.deepEqual(askedOf(family), []);
      assert.deepEqual(listed(), ["tt1", "tt3"]);
      await signIn();
      assert.deepEqual(family.listed(2), ["tt1", "tt3"]);
      assert.deepEqual(listed(), ["tt1", "tt3"]);
    },
    (family) => family.list(2, "tt2"),
  );
});

test("somebody else who signs in gets nothing of it", async () => {
  await withTwo(async (family) => {
    await signInRunsOut(family);
    await act(() => markMetaWatched(film("tt1")));
    await act(() => toggleWatchlist(film("tt1")));
    await play("tt2", [30]);
    saveResumeMs("tt2", 10_000);
    family.changeAccount("22222222-2222-4222-8222-222222222222");
    await signIn();
    await act(() => updateNuvioState({ activeProfileIndex: 2 }));
    await later(5);
    assert.deepEqual(family.of(2), { watched: [], stopped: {} });
    assert.deepEqual(family.listed(2), []);
    assert.deepEqual([listLocalCw(), readResumeMs("tt2")], [[], 0]);
  });
});

test("after signing out nothing is kept for the account that was here", async () => {
  await withTwo(async (family) => {
    const { profiles } = loadNuvioState();
    await act(() => signOutNuvio());
    localStorage.setItem("harbor.account-provider", "nuvio");
    await act(() => markMetaWatched(film("tt1")));
    await play("tt2", [30]);
    await later(5);
    const kept = Object.keys(localStorage).filter((name) => name.includes(profiles[0].user_id));
    assert.deepEqual(kept, []);
    await signIn();
    assert.deepEqual([family.of(1), family.of(2)], Array(2).fill({ watched: [], stopped: {} }));
  });
});

test("a change of the profiles that waits its turn while the sign-in runs out is not sent", async () => {
  await withTwo(async (family) => {
    family.endSignIn();
    family.asked.length = 0;
    let done: boolean[] = [];
    await act(async () => {
      const changes = [updateNuvioProfile(1, { name: "New" }), deleteNuvioProfile(2)];
      done = await Promise.all(changes);
    });
    assert.equal(isNuvioSignedIn(), false);
    assert.deepEqual([...new Set(family.asked)], ["token"], "it only tried to renew the sign-in");
    assert.deepEqual(done, [false, false]);
    assert.deepEqual(family.names, { 1: "One", 2: "Two" });
  });
});

test("whose things are on this PC: who is signed in, else whose profiles are here, else nobody", () => {
  const whose = (session: string | null, profiles: string | null) => {
    const state = {
      session: session && { user: { id: session } },
      profiles: profiles ? [{ user_id: profiles }] : [],
    };
    localStorage.setItem("harbor.nuvio.state.v1", JSON.stringify(state));
    return getNuvioAccountId();
  };
  assert.deepEqual(
    [whose("b", "a"), whose("b", null), whose(null, "a"), whose(null, null)],
    ["b", "b", "a", null],
  );
  localStorage.setItem("harbor.nuvio.state.v1", "{half");
  assert.equal(getNuvioAccountId(), null);
});
