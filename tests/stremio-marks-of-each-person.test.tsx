import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { useState } from "react";
import { down, json } from "./helpers/flaky-service.ts";
import { openHarbor } from "./helpers/harbor-page.tsx";
import { act } from "./helpers/picker-dom.tsx";
import { later, settle } from "./helpers/window-keys.tsx";

const { useAuth } = await import("@/lib/auth");
const { localCwEntry } = await import("@/lib/local-cw");
const { isManuallyWatched, setManualWatched } = await import("@/lib/manual-watched");
const { isMovieWatchedLocal, setMovieWatchedLocal } = await import("@/lib/movie-watched");
const { readPlayback } = await import("@/lib/playback-history");
const { setPlaybackClock } = await import("@/lib/player/playback-clock");
const { useProfiles } = await import("@/lib/profiles");
const { syncSeriesWatchedToStremio } = await import("@/lib/stremio-episode-watched");
const { startMarksRetry } = await import("@/lib/stremio-marks-retry");
const { stremioSessionKey } = await import("@/lib/stremio-session");
const { unsentMarks } = await import("@/lib/stremio-unsent-marks");
const { decodeWatchedEpisodes, encodeWatchedEpisodes } = await import("@/lib/stremio-watched");
const { reconcileRemoteWatched } = await import("@/lib/stremio-watched-pull");
const { flushWriteQueue } = await import("@/lib/stremio-write-queue");
const { getWatchedBy } = await import("@/lib/watched-by");
const { usePlayerExit } = await import("@/views/player/hooks/use-player-exit");
const { useResumeAutosave } = await import("@/views/player/hooks/use-resume-autosave");
const { useStremioSync } = await import("@/views/player/hooks/use-stremio-sync");

type Item = {
  _id: string;
  state: { watched: string | null; timeOffset: number; flaggedWatched?: number };
};
type Person = "anna" | "ben";
/** Something that happens in the house while a service takes its time to answer. */
type Meanwhile = () => Promise<unknown>;

let series = 0;

/**
 * Anna and Ben each have a Stremio account of their own, and both watch the same series, or film.
 * It can be played `byTmdb`: then only Stremio calls it by its IMDb id, which can be a `guess`.
 */
async function home(
  t: TestContext,
  type: "series" | "movie" = "series",
  { byTmdb = false, guess = false } = {},
) {
  series += 1;
  const id = `tt900000${series}`;
  const videos = [1, 2, 3, 4].map((episode) => ({
    id: `${id}:1:${episode}`,
    name: `Episode ${episode}`,
    season: 1,
    episode,
    released: `2020-01-0${episode}T00:00:00.000Z`,
  }));
  const meta = { id: byTmdb ? `tmdb:${type}:${series}` : id, type, name: "A title" };
  const played = type === "series" ? { season: 1, episode: 4 } : undefined;
  const accounts = new Map<string, Map<string, Item>>();
  const library = (person: string) => {
    const key = `key-${person}`;
    if (!accounts.has(key)) accounts.set(key, new Map());
    return accounts.get(key)!;
  };
  let slow: { address: string; meanwhile: Meanwhile; answers: (() => void)[] } | null = null;
  let playing = false;
  let silent = false;
  globalThis.fetch = (async (input: string, init?: RequestInit) => {
    const address = String(input);
    const body = init?.body ? JSON.parse(String(init.body)) : {};
    if (slow && address.includes(slow.address))
      await new Promise<void>((answer) => slow!.answers.push(answer));
    if (address.includes(`/meta/series/${id}.json`)) return json({ meta: { ...meta, videos } });
    if (address.endsWith("/login")) {
      const _id = body.email.split("@")[0];
      return json({ result: { authKey: `key-${_id}`, user: { _id, email: body.email } } });
    }
    const held = accounts.get(body.authKey) ?? library(String(body.authKey).slice(4));
    if (address.endsWith("/datastorePut")) {
      if (silent) return down();
      for (const item of body.changes) held.set(item._id, item);
      return json({ result: { success: true } });
    }
    if (address.endsWith("/datastoreGet")) {
      const wait = body.authKey === "key-anna" ? 25_000 : 5_000;
      if (playing) await new Promise((answer) => setTimeout(answer, wait));
      if (silent) return down();
      return json({ result: [...held.values()].filter((item) => body.ids?.includes(item._id)) });
    }
    return json({ result: [] });
  }) as typeof fetch;

  let now!: { auth: ReturnType<typeof useAuth>; profiles: ReturnType<typeof useProfiles> };
  let watch!: (status: "loading" | "playing" | null) => void;
  let close!: () => Promise<void>;
  function Player({ status }: { status: "loading" | "playing" }) {
    const src = {
      url: "file",
      meta,
      episode: played && { ...played, imdbSeason: 1, imdbEpisode: 4 },
    };
    const at = status === "playing" ? 600 : 0;
    const playback = {
      src: src as never,
      snap: { status, positionSec: at, durationSec: at && 3_000 } as never,
      resolvedImdbId: id,
      resolvedImdbVerified: !guess,
    };
    useStremioSync({ ...playback, authKey: useAuth().authKey, resolutionSettled: true });
    useResumeAutosave({ ...playback, season: played?.season, episode: played?.episode });
    const { closePlayer } = usePlayerExit({
      ...playback,
      ...played,
      bridgeRef: { current: null },
      castActiveRef: { current: false },
      liveUrl: "file",
      liveStreamRef: { title: "A file" },
      inRoom: false,
      isHost: false,
      instantPlay: false,
      captureExitSnapshot: async () => {},
      exitPip: async () => {},
      exitPlayback: () => watch(null),
    } as never);
    close = closePlayer;
    return null;
  }
  function House() {
    now = { auth: useAuth(), profiles: useProfiles() };
    const [status, setStatus] = useState<"loading" | "playing" | null>(null);
    watch = setStatus;
    return status && <Player status={status} />;
  }
  const ids = { anna: `p-anna-${series}`, ben: `p-ben-${series}` };
  const view = await openHarbor(<House />, () => {
    const person = { avatar: null, color: "#888888", createdAt: 1, kid: null, passwordHash: null };
    const profiles = (["anna", "ben"] as const).map((name) => ({
      ...person,
      id: ids[name],
      name,
      isPrimary: name === "anna",
      shareStremioWith: null,
    }));
    const settings = JSON.stringify({ profilePromptInterval: "never" });
    localStorage.setItem("harbor.profiles.v1", JSON.stringify({ profiles, activeId: ids.anna }));
    localStorage.setItem("harbor.settings", settings);
    localStorage.setItem("harbor.settings.shared", settings);
    for (const name of ["anna", "ben"] as const)
      localStorage.setItem(
        stremioSessionKey(ids[name]),
        JSON.stringify({ authKey: `key-${name}`, user: { _id: name, email: "" } }),
      );
  });
  t.after(view.unmount);

  /** Lets the page go on until `is` holds; packing the marks takes real time. */
  const until = async (is: () => boolean) => {
    while (!is()) {
      await settle();
      if (!slow?.answers.length) continue;
      const { meanwhile, answers } = slow;
      await meanwhile();
      slow = null;
      for (const answer of answers) answer();
    }
  };
  return {
    opens: async (name: Person) => {
      await act(() => void now.profiles.selectProfile(ids[name]));
      await settle();
    },
    signsIn: async (name: string) => {
      await act(() => now.auth.signIn(`${name}@home.example`, "made up"));
      await settle();
    },
    signsOut: async () => {
      await act(() => now.auth.signOut());
      await settle();
    },
    /** Somebody has ticked an episode on a phone, in that year. */
    hasTicked: async (name: Person, episode: number, year: number) => {
      const watched = await encodeWatchedEpisodes(new Set([`1:${episode}`]), videos as never);
      const item = { ...meta, _id: id, _mtime: `${year}-06-01T00:00:00.000Z` };
      library(name).set(id, { ...item, state: { watched, timeOffset: 0 } });
    },
    /** Home takes over what the account of the one who is there has. */
    arrives: async (meanwhile?: Meanwhile) => {
      const [name] = (["anna", "ben"] as const).filter(
        (person) => ids[person] === now.profiles.activeProfile?.id,
      );
      if (meanwhile) slow = { address: "/meta/", meanwhile, answers: [] };
      reconcileRemoteWatched([...library(name).values()] as never);
      if (meanwhile) await until(() => !slow);
      for (let turn = 0; turn < 10; turn += 1) await settle();
    },
    /** The one who is there ticks an episode; the account hears of it when `sent` is awaited. */
    ticks: (episode: number) => act(() => setManualWatched(id, 1, episode, true)),
    sent: async (at?: "/meta/" | "/datastorePut", meanwhile?: Meanwhile) => {
      if (at && meanwhile) slow = { address: at, meanwhile, answers: [] };
      let over = false;
      const sending = syncSeriesWatchedToStremio(meta as never, id).finally(() => (over = true));
      await until(() => over);
      assert.ok(await sending);
    },
    /** The one who is there watches ten minutes of the last episode. */
    plays: async (name: string, meanwhile?: Meanwhile) => {
      for (const status of ["loading", "playing", null] as const) {
        // What was played is saved when the player closes.
        if (!status && meanwhile) slow = { address: "/datastoreGet", meanwhile, answers: [] };
        await act(() => watch(status));
        await settle();
      }
      await until(() => library(name).has(id));
    },
    /** Stremio does not answer until `isBack`, when Harbor sends what waits. */
    isSilent: () => {
      t.after(startMarksRetry());
      silent = true;
    },
    isBack: async () => {
      silent = false;
      await act(() => {
        window.dispatchEvent(new Event("online"));
        void flushWriteQueue();
      });
      for (let turn = 0; turn < 5; turn += 1) await settle();
    },
    /** Whether its mark waits in the list of the one who is there. */
    waits: () => unsentMarks().some(({ cid }) => cid === id),
    /** It answers again, and nobody has told Harbor. */
    answersAgain: () => void (silent = false),
    /** The window is closed soon after, with questions still open, and Harbor is opened again. */
    isOpenedAgain: async () => {
      window.dispatchEvent(new Event("pagehide"));
      await later(17);
      const kept = Object.entries(localStorage);
      await act(() => watch(null));
      await later(400, 5);
      silent = false;
      playing = false;
      for (const [name, value] of kept) localStorage.setItem(name, value);
      const again = `../src/lib/stremio-write-queue.ts?opened=${series}`;
      await ((await import(again)) as typeof import("@/lib/stremio-write-queue")).flushWriteQueue();
    },
    /** Somebody ticks an episode on a phone at that moment. */
    ticksOnPhone: async (name: Person, episode: number) => {
      const item = library(name).get(id)!;
      const seen = await decodeWatchedEpisodes(item.state.watched, videos as never);
      const watched = await encodeWatchedEpisodes(seen!.add(`1:${episode}`), videos as never);
      const _mtime = new Date().toISOString();
      library(name).set(id, { ...item, _mtime, state: { ...item.state, watched } });
    },
    /** Somebody puts the title into their library, on a phone. */
    keepsOnPhone: (name: Person) => {
      const state = { timeOffset: 0, timesWatched: 0, flaggedWatched: 0 };
      const _mtime = new Date().toISOString();
      const item = { ...meta, _id: id, removed: false, temp: false, _mtime, state };
      library(name).set(id, item as never);
    },
    isKeptBy: (name: Person) => library(name).get(id)?.removed === false,
    /** The one who is there has chosen it, and it is not there yet. */
    loads: () => act(() => watch("loading")),
    /**
     * What is playing goes on, and the one who is there watches it, second by second. The accounts
     * take their time to answer meanwhile, and Anna's most of all.
     */
    watches: async (from: number, to: number) => {
      playing = true;
      if (from === 600) await act(() => watch("loading"));
      await act(() => watch("playing"));
      for (let at = from; at <= to; at += 1) {
        await act(() => setPlaybackClock(at, 0));
        await later(1);
      }
    },
    closes: async () => {
      await act(() => close());
      await act(() => setPlaybackClock(0, 0));
      await later(400, 5);
      playing = false;
    },
    /** The player is gone without anybody closing it, and its clock was so before. */
    stops: async () => {
      await act(() => setPlaybackClock(0, 0));
      await later(1);
      await act(() => watch(null));
      await later(400, 5);
      playing = false;
    },
    /** Where somebody stopped, in seconds: in the account and on this PC. */
    places: (name: Person) =>
      [library(name).get(id)?.state.timeOffset, localCwEntry(id, true, ids[name])?.positionMs].map(
        (ms) => ms && ms / 1_000,
      ),
    hasWatched: (episode: number) => isManuallyWatched(id, 1, episode),
    /** The one who is there has seen the film. */
    seesFilm: () => act(() => setMovieWatchedLocal(id, true)),
    hasSeenFilm: () => isMovieWatchedLocal(id),
    /** The same for the page from which it was played. */
    hasSeenItThere: () => isMovieWatchedLocal(meta.id),
    /** Whether the account of somebody says so. */
    filmIsSeenBy: (name: Person) => !!library(name).get(id)?.state.flaggedWatched,
    timesSeenBy: (name: Person) => library(name).get(id)?.state.timesWatched,
    /** Whether the one who is there has played that file, so that Play takes it again. */
    hasPlayed: () => readPlayback(id, 1, 4) !== null,
    lastSeenBy: () => (getWatchedBy(id) === ids.anna ? "anna" : "ben"),
    ticked: async (name: string) => [
      ...(await decodeWatchedEpisodes(library(name).get(id)?.state.watched, videos as never)),
    ],
  };
}

test("who plays a series does not get the episodes that somebody else has ticked", async (t) => {
  const house = await home(t);
  await house.ticks(1);
  await house.sent();
  assert.deepEqual(await house.ticked("anna"), ["1:1"]);

  await house.opens("ben");
  await house.plays("ben");
  assert.deepEqual(await house.ticked("ben"), []);
});

test("nor does another account of the same person", async (t) => {
  const house = await home(t);
  await house.ticks(1);
  await house.sent();
  await house.signsIn("second");
  await house.plays("second");
  assert.deepEqual(await house.ticked("second"), []);
});

test("episodes that are sent while somebody else is opened are those of the one who began", async (t) => {
  const house = await home(t);
  await house.opens("ben");
  await house.ticks(3);
  await house.opens("anna");
  await house.ticks(1);
  await house.sent("/meta/", () => house.opens("ben"));
  assert.deepEqual(await house.ticked("anna"), ["1:1"]);
  assert.deepEqual(await house.ticked("ben"), []);
});

test("episodes that arrive while somebody else is opened are not theirs", async (t) => {
  const house = await home(t);
  await house.hasTicked("anna", 1, 2022);
  await house.arrives(() => house.opens("ben"));
  assert.equal(house.hasWatched(1), false);

  await house.opens("anna");
  await house.arrives();
  assert.equal(house.hasWatched(1), true);
});

test("what has come in for somebody else holds nothing back", async (t) => {
  const house = await home(t);
  for (const name of ["ben", "anna"] as const) {
    await house.opens(name);
    await house.hasTicked(name, 1, 2021);
    await house.arrives();
    assert.equal(house.hasWatched(1), true);
  }
  await house.hasTicked("anna", 1, 2024);
  await house.arrives();

  // Ben has taken the first episode back on a phone, and ticked the second.
  await house.opens("ben");
  await house.hasTicked("ben", 2, 2022);
  await house.arrives();
  assert.deepEqual([house.hasWatched(1), house.hasWatched(2)], [false, true]);
});

test("another tick that comes meanwhile is sent along", async (t) => {
  const house = await home(t);
  await house.ticks(1);
  await house.sent("/meta/", async () => house.ticks(2));
  assert.deepEqual(await house.ticked("anna"), ["1:1", "1:2"]);
});

test("who plays a series does not send the episodes of the one who is opened by then", async (t) => {
  const house = await home(t);
  await house.opens("ben");
  await house.ticks(3);
  await house.sent();
  await house.opens("anna");
  await house.plays("anna", () => house.opens("ben"));
  assert.deepEqual(await house.ticked("anna"), []);
});

test("an answer that comes late is not kept for the one who is there by then", async (t) => {
  const house = await home(t);
  await house.ticks(1);
  await house.sent("/datastorePut", () => house.opens("ben"));
  assert.deepEqual(await house.ticked("anna"), ["1:1"]);

  await house.plays("ben");
  assert.deepEqual(await house.ticked("ben"), []);
});

test("nor is it kept for another account of the same person", async (t) => {
  const house = await home(t);
  await house.ticks(1);
  await house.sent("/datastorePut", () => house.signsIn("second"));
  assert.deepEqual(await house.ticked("anna"), ["1:1"]);

  await house.plays("second");
  assert.deepEqual(await house.ticked("second"), []);
});

test("who goes on with an episode of somebody else keeps their own episodes and place", async (t) => {
  const house = await home(t);
  await house.hasTicked("anna", 1, 2022);
  await house.hasTicked("ben", 2, 2021);
  await house.watches(600, 639);
  await house.opens("ben");
  await house.watches(640, 719);
  await house.closes();
  assert.equal(house.hasPlayed(), true);
  assert.equal(house.lastSeenBy(), "ben");
  assert.deepEqual([await house.ticked("anna"), await house.ticked("ben")], [["1:1"], ["1:2"]]);
  assert.deepEqual(
    [house.places("anna"), house.places("ben")],
    [
      [639, 639],
      [719, 719],
    ],
  );
});

test("nor does somebody without the series get the episodes of the one before", async (t) => {
  const house = await home(t);
  await house.hasTicked("anna", 1, 2022);
  await house.watches(600, 639);
  await house.opens("ben");
  await house.watches(640, 719);
  await house.closes();
  assert.deepEqual([await house.ticked("anna"), await house.ticked("ben")], [["1:1"], []]);
  assert.deepEqual(
    [house.places("anna"), house.places("ben")],
    [
      [639, 639],
      [719, 719],
    ],
  );
});

test("a film that somebody has seen stays seen when another one leaves it", async (t) => {
  const house = await home(t, "movie");
  await house.opens("ben");
  await house.seesFilm();
  await house.opens("anna");
  await house.watches(600, 639);
  await house.opens("ben");
  assert.equal(house.hasSeenFilm(), true);
});

for (const end of ["closes", "stops"] as const)
  test(`who only comes when what somebody else left open ${end} has watched nothing`, async (t) => {
    const house = await home(t);
    await house.watches(600, 639);
    await house.opens("ben");
    await house.watches(640, 642);
    await house[end]();
    assert.deepEqual(
      [house.places("anna"), house.places("ben")],
      [
        [639, 639],
        [undefined, undefined],
      ],
    );
    assert.equal(house.hasPlayed(), false);
    assert.equal(house.lastSeenBy(), "anna");
  });

test("nor has who comes when only the credits are left", async (t) => {
  const house = await home(t);
  await house.watches(600, 603);
  await house.watches(2_800, 2_803);
  assert.equal(house.hasWatched(4), true);

  await house.opens("ben");
  await house.watches(2_804, 2_830);
  await house.closes();
  assert.equal(house.hasWatched(4), false);
  assert.equal(house.hasPlayed(), false);
  assert.deepEqual(house.places("ben"), [undefined, undefined]);
});

test("who is chosen while a film still loads has not seen it at its first second", async (t) => {
  const house = await home(t, "movie");
  await house.loads();
  await house.opens("ben");
  await house.watches(601, 603);
  await house.closes();
  assert.deepEqual(house.places("ben"), [undefined, undefined]);
});

test("who comes back to a film that has not moved meanwhile goes on with it", async (t) => {
  const house = await home(t, "movie");
  await house.watches(600, 610);
  await house.opens("ben");
  await house.opens("anna");
  await house.watches(611, 640);
  await house.closes();
  assert.deepEqual(house.places("anna"), [640, 640]);
  assert.deepEqual(house.places("ben"), [undefined, undefined]);
});

test("who comes for the last minutes of a film has not seen it, here or in the account", async (t) => {
  const house = await home(t, "movie");
  await house.watches(600, 603);
  await house.watches(2_640, 2_643);
  assert.equal(house.hasSeenFilm(), true);

  await house.opens("ben");
  await house.watches(2_644, 2_720);
  await house.closes();
  assert.equal(house.hasSeenFilm(), false);
  assert.equal(house.filmIsSeenBy("ben"), false);
});

test("a film that is over by then counts, also when its record is changed on a phone meanwhile", async (t) => {
  const house = await home(t, "movie");
  house.isSilent();
  await house.watches(600, 603);
  await house.watches(2_800, 2_840);
  await house.closes();
  house.keepsOnPhone("anna");
  await house.isBack();
  assert.equal(house.timesSeenBy("anna"), 1);
  assert.equal(house.isKeptBy("anna"), true);
});

for (const byTmdb of [false, true]) {
  const where = byTmdb ? "in a row of TMDB" : "on its page";
  test(`a film that is played ${where} while Stremio is silent counts there later`, async (t) => {
    const house = await home(t, "movie", { byTmdb });
    house.isSilent();
    await house.watches(600, 603);
    await house.watches(2_800, 2_840);
    await house.closes();
    assert.equal(house.filmIsSeenBy("anna"), false);

    await house.isBack();
    assert.equal(house.filmIsSeenBy("anna"), true);
    assert.equal(house.timesSeenBy("anna"), 1);
  });

  test(`a film that is left in the middle ${where} meanwhile does not count`, async (t) => {
    const house = await home(t, "movie", { byTmdb });
    house.isSilent();
    await house.watches(600, 640);
    await house.closes();
    assert.equal(house.places("anna")[0], undefined);

    await house.isBack();
    assert.equal(house.filmIsSeenBy("anna"), false);
    assert.equal(house.places("anna")[0], 640, "but its place is there");
  });

  test(`a film that is over ${where} is so everywhere here, until it begins again`, async (t) => {
    const house = await home(t, "movie", { byTmdb });
    await house.watches(600, 603);
    await house.watches(2_800, 2_803);
    await house.closes();
    assert.deepEqual([house.hasSeenFilm(), house.hasSeenItThere()], [true, true]);

    await house.watches(600, 640);
    assert.deepEqual([house.hasSeenFilm(), house.hasSeenItThere()], [false, false]);
  });
}

test("an episode that is left in the middle while Stremio is silent goes on there later", async (t) => {
  const house = await home(t);
  await house.hasTicked("anna", 2, 2020);
  house.isSilent();
  await house.watches(600, 640);
  await house.closes();
  await house.isBack();
  assert.deepEqual(house.places("anna"), [640, 640]);
  assert.deepEqual(await house.ticked("anna"), ["1:2"]);
});

test("what a phone ticks while an episode is played without Stremio stays ticked", async (t) => {
  const house = await home(t);
  await house.hasTicked("ben", 2, 2020);
  await house.opens("ben");
  await house.watches(600, 640);
  house.isSilent();
  await house.watches(641, 700);
  await house.ticksOnPhone("ben", 3);
  await house.watches(701, 780);
  house.answersAgain();
  await house.watches(781, 860);
  await house.closes();
  assert.deepEqual(await house.ticked("ben"), ["1:2", "1:3"]);
  assert.equal(house.places("ben")[0], 860);
});

test("the place is kept when Harbor is closed while Stremio takes its time", async (t) => {
  const house = await home(t, "movie");
  house.isSilent();
  await house.watches(600, 640);
  await house.isOpenedAgain();
  assert.equal(house.places("anna")[0], 640);
});

test("a film that was watched on a phone and begins again here in a row of TMDB is not watched any more", async (t) => {
  const house = await home(t, "movie", { byTmdb: true });
  await house.seesFilm();
  await house.watches(600, 640);
  assert.equal(house.hasSeenFilm(), false);
});

test("nor is a film watched that only may be the one that is over", async (t) => {
  const house = await home(t, "movie", { byTmdb: true, guess: true });
  await house.watches(600, 603);
  await house.watches(2_800, 2_803);
  assert.deepEqual([house.hasSeenFilm(), house.hasSeenItThere()], [false, true]);
});

test("a film counts for whoever has watched it, also when somebody else has the same account", async (t) => {
  const house = await home(t, "movie");
  await house.opens("ben");
  await house.signsIn("anna");
  house.isSilent();
  await house.watches(600, 603);
  await house.watches(2_800, 2_840);
  await house.closes();
  assert.equal(house.waits(), true);
  await house.isBack();
  assert.equal(house.filmIsSeenBy("anna"), true);
});

test("a film that is over is not that of the one who comes when its owner has signed out", async (t) => {
  const house = await home(t, "movie");
  house.isSilent();
  await house.watches(600, 603);
  await house.watches(2_710, 2_711);
  await house.signsOut();
  await house.opens("ben");
  await house.stops();
  await house.isBack();
  assert.deepEqual([house.hasSeenFilm(), house.filmIsSeenBy("ben")], [false, false]);
  assert.equal(house.filmIsSeenBy("anna"), true);
});

test("a film that is over while Stremio is silent is not that of the one who comes then", async (t) => {
  const house = await home(t, "movie");
  house.isSilent();
  await house.watches(600, 603);
  await house.watches(2_710, 2_711);
  await house.opens("ben");
  await house.stops();
  await house.isBack();
  assert.equal(house.filmIsSeenBy("ben"), false);

  await house.opens("anna");
  await house.isBack();
  assert.equal(house.filmIsSeenBy("anna"), true);
});
