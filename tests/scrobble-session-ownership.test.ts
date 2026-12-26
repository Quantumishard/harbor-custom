import assert from "node:assert/strict";
import test from "node:test";
import { hookHarness, flushPromises } from "./helpers/hook-harness.ts";
import { hasSeenSome } from "../src/lib/player/just-came.ts";
import { playerLoadIdentity } from "../src/lib/player/load-identity.ts";
import {
  isPlaybackFinished,
  isEndPromptCompletion,
  PLAYBACK_FINISH_RATIO,
} from "../src/lib/player/playback-end.ts";

function clock() {
  let position = 0;
  const listeners = new Set<() => void>();
  const completions = new Set<(event: { positionSec: number; durationSec: number }) => void>();
  return {
    api: {
      getPlaybackPosition: () => position,
      subscribePlaybackClock: (cb: () => void) => {
        listeners.add(cb);
        return () => listeners.delete(cb);
      },
      subscribePlaybackCompletion: (
        cb: (event: { positionSec: number; durationSec: number }) => void,
      ) => {
        completions.add(cb);
        return () => completions.delete(cb);
      },
    },
    set(pos: number) {
      position = pos;
      for (const cb of listeners) cb();
    },
    complete(durationSec: number) {
      for (const cb of completions) cb({ positionSec: position, durationSec });
    },
  };
}
function source(id: string, episode?: number) {
  return {
    url: `fixture:${id}:${episode ?? 0}`,
    meta: { id, type: episode == null ? "movie" : "series", name: id },
    episode: episode == null ? undefined : { season: 1, episode },
    homeServer: {
      connectionId: "c",
      itemId: `${id}:${episode ?? 0}`,
      playbackSessionId: `${id}:${episode ?? 0}`,
    },
  };
}
const snapshot = (status: string, positionSec = 0, durationSec = 1000) => ({
  status,
  positionSec,
  durationSec,
});
const settle = async () => {
  for (let i = 0; i < 8; i++) await flushPromises();
};
function fixtureWindow() {
  const timers: (() => void)[] = [];
  const intervals = new Set<() => void>();
  return {
    timers,
    intervals,
    window: {
      setTimeout: (cb: () => void) => {
        timers.push(cb);
        return timers.length;
      },
      setInterval: (cb: () => void) => {
        intervals.add(cb);
        return cb;
      },
      clearInterval: (cb: () => void) => intervals.delete(cb),
      addEventListener() {},
      removeEventListener() {},
      dispatchEvent() {},
    },
  };
}
function nuvio() {
  const c = clock();
  const w = fixtureWindow();
  const calls: any[][] = [];
  let account = "a",
    slot = 1;
  let release = () => {};
  const delayed = new Promise<boolean>((r) => {
    release = () => r(true);
  });
  const h = hookHarness(
    "src/lib/nuvio/nuvio-scrobble-hook.ts",
    "useNuvioScrobble",
    {
      "./nuvio-client": {
        getNuvioAccountId: () => account,
        loadNuvioState: () => ({ activeProfileIndex: slot }),
      },
      "./nuvio-sync": {
        isNuvioProviderActive: () => true,
        markWatchedInNuvio: async (...args: any[]) => {
          calls.push(["watched", ...args.slice(0, 4)]);
          return true;
        },
        pushWatchProgressToNuvio: (...args: any[]) => {
          calls.push(["progress", ...args.slice(0, 6)]);
          return delayed;
        },
      },
      "@/lib/player/just-came": { hasSeenSome },
      "@/lib/player/load-identity": { playerLoadIdentity },
      "@/lib/player/playback-clock": c.api,
      "@/lib/player/playback-end": { isEndPromptCompletion, PLAYBACK_FINISH_RATIO },
    },
    { window: w.window, CustomEvent: class {} },
  );
  return {
    h,
    c,
    w,
    calls,
    release,
    switchAccount() {
      account = "b";
      slot = 2;
    },
  };
}
function load(h: any, c: ReturnType<typeof clock>, src: ReturnType<typeof source>) {
  c.set(0);
  h.render({ src, snap: snapshot("loading", 0, 0) });
  h.render({ src, snap: snapshot("playing") });
}

test("Nuvio flushes outgoing coordinates even behind a delayed network write", async () => {
  const f = nuvio(),
    a = source("tt100", 4),
    b = source("tt200", 2);
  load(f.h, f.c, a);
  f.c.set(100);
  for (const tick of f.w.intervals) tick();
  f.c.set(950);
  f.c.set(0);
  f.h.render({ src: b, snap: snapshot("playing", 950) }); // old snapshot before the new load
  load(f.h, f.c, b);
  f.c.set(890);
  f.c.complete(1000);
  f.c.set(0);
  f.h.unmount();
  f.release();
  await settle();
  assert.deepEqual(f.calls, [
    ["progress", 1, "tt100", 100, 1000, 1, 4],
    ["watched", 1, "tt100", 1, 4],
    ["progress", 1, "tt100", 950, 1000, 1, 4],
    ["watched", 1, "tt200", 1, 2],
    ["progress", 1, "tt200", 890, 1000, 1, 2],
  ]);
});

test("Nuvio never redirects outgoing progress to a replacement account", async () => {
  const f = nuvio(),
    a = source("tt100", 4);
  load(f.h, f.c, a);
  f.c.set(950);
  f.switchAccount();
  f.h.render({ src: a, snap: snapshot("playing", 950) });
  f.h.unmount();
  f.release();
  await settle();
  assert.deepEqual(f.calls, []);
});

function media(failFirst = false) {
  const c = clock(),
    w = fixtureWindow(),
    calls: any[][] = [];
  let profile = "a";
  const items = [
    { id: "tt100:1", kind: "episode", identity: { imdbId: "tt100", season: 1, episode: 1 } },
    { id: "tt100:2", kind: "episode", identity: { imdbId: "tt100", season: 1, episode: 2 } },
    { id: "tt100:series", kind: "series", identity: { imdbId: "tt100" } },
    { id: "tt200:0", kind: "movie", identity: { imdbId: "tt200" } },
  ].map((i) => ({ ...i, connectionId: "c" }));
  const connection = {
    id: "c",
    enabled: true,
    writeProgress: true,
    fanOut: true,
    userId: "u",
    origin: "fixture",
  };
  const h = hookHarness(
    "src/lib/media-server/progress-sync.ts",
    "useMediaServerProgress",
    {
      "@/lib/active-profile-id": { activeProfileId: () => profile },
      "@/lib/player/load-identity": { playerLoadIdentity },
      "@/lib/player/playback-clock": c.api,
      "@/lib/player/playback-end": { isPlaybackFinished, isEndPromptCompletion },
      "@/lib/watched-threshold": {
        configuredWatchedThresholdForId: () => null,
        isAnimePlayback: () => false,
        watchedThresholdForId: () => 90,
      },
      "./connections": { mediaServerConnections: () => [connection] },
      "./index-store": {
        identityMatches: (a: any, b: any) => a.imdbId === b.imdbId,
        mediaServerItems: async () => items,
      },
      "./sync": {
        mediaServerAdapter: () => ({
          setWatched: async (_c: any, i: any, v: boolean) => {
            calls.push(["watched", i.id, v]);
            if (failFirst) {
              failFirst = false;
              throw Error("fixture failure");
            }
          },
          reportProgress: async (_c: any, i: any, p: any) =>
            calls.push(["progress", i.id, p.positionMs, p.played]),
          stopPlayback: async (_c: any, i: any, _s: string, p: number) =>
            calls.push(["stop", i.id, p]),
        }),
      },
    },
    { window: w.window },
  );
  return {
    h,
    c,
    w,
    calls,
    switchProfile() {
      profile = "b";
    },
  };
}

test("home-server completion and deferred stop preserve outgoing episode and position", async () => {
  const f = media(),
    a = source("tt100", 1),
    b = source("tt100", 2);
  load(f.h, f.c, a);
  f.c.set(950);
  f.h.render({ src: a, snap: snapshot("ended", 950) });
  f.c.set(0);
  load(f.h, f.c, b);
  f.c.set(20);
  for (const cb of f.w.timers.splice(0)) cb();
  await settle();
  assert.deepEqual(f.calls, [
    ["watched", "tt100:1", true],
    ["stop", "tt100:1", 950000],
  ]);
  f.c.set(980);
  f.h.render({ src: b, snap: snapshot("ended", 980) });
  f.h.unmount();
  for (const cb of f.w.timers.splice(0)) cb();
  await settle();
  assert.deepEqual(f.calls.slice(2), [
    ["watched", "tt100:2", true],
    ["stop", "tt100:2", 980000],
  ]);
});

test("home-server progress precedes final watched and targets only the movie", async () => {
  const f = media(),
    a = source("tt200");
  load(f.h, f.c, a);
  f.c.set(100);
  for (const tick of f.w.intervals) tick();
  f.c.set(950);
  f.h.render({ src: a, snap: snapshot("ended", 950) });
  f.h.unmount();
  await settle();
  assert.deepEqual(f.calls, [
    ["progress", "tt200:0", 100000, false],
    ["watched", "tt200:0", true],
  ]);
});

test("Nuvio resumes on a new profile after a fresh clock tick without a reload", async () => {
  const f = nuvio(),
    a = source("tt100", 4);
  load(f.h, f.c, a);
  f.c.set(300);
  f.switchAccount();
  f.h.render({ src: a, snap: snapshot("playing", 300) });
  for (const tick of f.w.intervals) tick();
  assert.deepEqual(f.calls, []);
  f.c.set(310);
  for (const tick of f.w.intervals) tick();
  assert.deepEqual(f.calls, [["progress", 2, "tt100", 310, 1000, 1, 4]]);
  f.h.unmount();
  f.release();
  await settle();
});
for (const [who, came, left] of [
  ["only closes it", 300, 304],
  ["comes for the credits", 950, 990],
  ["comes for the last minutes", 880, 920],
] as const)
  test(`Nuvio counts nothing for a new profile that ${who}`, async () => {
    const f = nuvio(),
      a = source("tt100", 4);
    load(f.h, f.c, a);
    f.c.set(came);
    f.switchAccount();
    f.h.render({ src: a, snap: snapshot("playing", came) });
    f.c.set(left);
    for (const tick of f.w.intervals) tick();
    f.h.unmount();
    f.release();
    await settle();
    assert.deepEqual(f.calls, []);
  });

test("Nuvio counts nothing for a new profile that is chosen while it still loads", async () => {
  const f = nuvio(),
    a = source("tt100", 4);
  f.c.set(0);
  f.h.render({ src: a, snap: snapshot("loading", 0, 0) });
  f.switchAccount();
  f.h.render({ src: a, snap: snapshot("loading", 0, 0) });
  f.h.render({ src: a, snap: snapshot("playing") });
  // It begins at the place of the one before.
  for (const second of [300, 304]) f.c.set(second);
  for (const tick of f.w.intervals) tick();
  assert.deepEqual(f.calls, []);
  f.c.set(306);
  for (const tick of f.w.intervals) tick();
  assert.deepEqual(f.calls, [["progress", 2, "tt100", 306, 1000, 1, 4]]);
  f.h.unmount();
  f.release();
  await settle();
});

test("home-server failure preserves explicit completion below normal threshold and retries", async () => {
  const f = media(true),
    a = source("tt100", 1);
  load(f.h, f.c, a);
  f.c.set(890);
  f.c.complete(1000);
  await settle();
  assert.deepEqual(f.calls, [["watched", "tt100:1", true]]);
  for (const tick of f.w.intervals) tick();
  await settle();
  assert.deepEqual(f.calls, [
    ["watched", "tt100:1", true],
    ["watched", "tt100:1", true],
  ]);
  for (const tick of f.w.intervals) tick();
  await settle();
  assert.equal(f.calls.length, 2);
  f.h.unmount();
  await settle();
});
