import assert from "node:assert/strict";
import test from "node:test";
import { hookHarness, flushPromises } from "./helpers/hook-harness.ts";
import { playerLoadIdentity } from "../src/lib/player/load-identity.ts";

function harness() {
  const loads: any[] = [];
  const onClock = new Set<() => void>();
  let position = 0;
  let plays = 0,
    pauses = 0,
    resolves = 0,
    prefetches = 0;
  let resolve = async () => ({ ms: 600000, finished: false });
  const settings = { resumePrompt: false, resumePlayback: true };
  const bridge = {
    load: async (src: any) => {
      loads.push(src);
    },
    capabilities: () => ({ engine: "mpv", external: false }),
    play: async () => {
      plays++;
    },
    pause: () => {
      pauses++;
    },
  };
  const args: any = {
    bridgeRef: { current: bridge },
    inRoomRef: { current: false },
    isHostRef: { current: false },
    bridgeReady: true,
    bridgeKey: "mpv",
    transcodedUrl: null,
    season: 1,
    episode: 1,
    authKey: null,
    src: { url: "https://fixture.test/video.mkv", meta: { id: "tt100" }, episode: { runtime: 60 } },
  };
  const h = hookHarness("src/views/player/hooks/use-bridge-load.ts", "useBridgeLoad", {
    "@/lib/settings": { useSettings: () => ({ settings }) },
    "@/lib/watched-threshold": {
      isAnimePlayback: (src: any) => src.meta.type === "anime" || !!src.episode?.kitsuStreamId,
      watchedThreshold: (value: any, anime: boolean) =>
        (anime ? value.animeWatchedThreshold : value.nonAnimeWatchedThreshold) ?? 85,
    },
    "@/lib/stremio": { cloudWriteId: (id: string) => id },
    "./use-stremio-sync": { videoIdFor: () => "tt100:1:1" },
    "@/lib/perf/playback-trace": { markPlaybackTrace() {} },
    "@/lib/player/resume-start": {
      prefetchResumeStart: () => {
        prefetches++;
      },
      resolveStartMs: () => {
        resolves++;
        return resolve();
      },
    },
    "@/lib/player/startup-profile": { playbackStartupProfile: () => "standard" },
    "@/lib/player/live-src": { isLivePlaybackSrc: (src: any) => !!src.live },
    "@/lib/player/load-identity": { playerLoadIdentity },
    "@/lib/player/playback-clock": {
      getPlaybackPosition: () => position,
      getPlaybackStatus: () => args.status,
      subscribePlaybackClock: (cb: () => void) => {
        onClock.add(cb);
        return () => onClock.delete(cb);
      },
    },
    "@/lib/stream-proxy": { releaseStreamProxy() {}, retainStreamProxy() {} },
    "@/lib/playback-history": { isPlaybackActorCurrent: () => true },
    "@/lib/player/track-preferences": { initialTrackSelector: () => () => ({}) },
  });
  return {
    ...h,
    args,
    settings,
    loads,
    get plays() {
      return plays;
    },
    get pauses() {
      return pauses;
    },
    get prefetches() {
      return prefetches;
    },
    get resolves() {
      return resolves;
    },
    clock(sec: number) {
      position = sec;
      for (const tell of onClock) tell();
    },
    resolver(fn: typeof resolve) {
      resolve = fn;
    },
    render: () => h.render(args),
  };
}

test("resume is passed into the initial load and auto-skip stays gated until confirmation", async () => {
  const h = harness();
  h.render();
  await flushPromises();
  assert.equal(h.loads[0].startAtSec, 600);
  const state = h.render();
  assert.equal(state.pendingSeekSec, 600);
  assert.equal(state.resumeReady, false);
  state.clearPendingSeek();
  assert.equal(h.render().resumeReady, true);
  assert.equal(h.loads.length, 1);
});

test("80% of the runtime still resumes; 85% and past is treated as finished and starts over", async () => {
  for (const [ms, expected] of [
    [2_880_000, 2880],
    [3_060_000, undefined],
  ] as const) {
    const h = harness();
    h.resolver(async () => ({ ms, finished: false }));
    h.render();
    await flushPromises();
    assert.equal(h.loads[0].startAtSec, expected, `${ms / 36_000}% of a 60 min episode`);
  }
});

test("cancelled resume lookup cannot skip the replacement load, even for the same URL", async () => {
  const h = harness();
  let finish!: (value: any) => void;
  h.resolver(
    () =>
      new Promise((r) => {
        finish = r;
      }),
  );
  h.render();
  h.resolver(async () => ({ ms: 300000, finished: false }));
  h.args.src = { ...h.args.src, subtitles: [] };
  h.render();
  await flushPromises();
  finish({ ms: 900000, finished: false });
  await flushPromises();
  assert.equal(h.loads.length, 1);
  assert.equal(h.loads[0].startAtSec, 300);
  assert.equal(h.render().pendingSeekSec, 300);
});

test("resume prompt waits for the user's choice", async () => {
  const h = harness();
  h.settings.resumePrompt = true;
  h.render();
  await flushPromises();
  assert.equal(h.loads[0].startAtSec, undefined);
  assert.equal(h.loads[0].startPaused, true);
  const state = h.render();
  assert.equal(state.pendingResumeSec, 600);
  assert.equal(state.resumeReady, false);
  assert.equal(h.plays, 0);
  state.acknowledgeResume("start-over");
  assert.equal(h.render().pendingSeekSec, 0);
});

test("live, start-over, disabled resume and room guests do not load at saved progress", async () => {
  for (const mode of ["live", "start-over", "disabled", "guest"]) {
    const h = harness();
    if (mode === "live") h.args.src.live = true;
    if (mode === "start-over") h.args.src.startFromZero = true;
    if (mode === "disabled") h.settings.resumePlayback = false;
    if (mode === "guest") h.args.inRoomRef.current = true;
    h.render();
    await flushPromises();
    assert.equal(h.loads[0].startAtSec, undefined, mode);
    assert.equal(h.render().pendingSeekSec, null, mode);
    if (mode === "guest") {
      assert.equal(h.plays, 0);
      assert.equal(h.loads[0].startPaused, true);
    }
  }
});

test("explicit paused source replacement retains its position with auto-resume disabled", async () => {
  const h = harness();
  h.settings.resumePlayback = false;
  h.args.src.startPositionMs = 900000;
  h.args.src.startPaused = true;
  h.render();
  await flushPromises();
  assert.equal(h.loads[0].startAtSec, 900);
  assert.equal(h.loads[0].startPaused, true);
  assert.equal(h.plays, 0);
});

test("Android HDR reload keeps the live position and pause choice, even after Start over", async () => {
  for (const paused of [true, false]) {
    const h = harness();
    h.settings.resumePlayback = false;
    h.args.src.startFromZero = true;
    h.args.src.startPaused = !paused;
    h.args.androidSrc = h.args.src;
    h.render();
    await flushPromises();
    h.clock(paused ? 3 : 3500);
    h.args.status = paused ? "paused" : "playing";
    h.args.bridgeKey = "mpv|sdr";
    h.args.bridgeReady = false;
    h.render();
    h.clock(0);
    h.args.status = "idle";
    h.args.bridgeReady = true;
    h.render();
    await flushPromises();
    assert.equal(h.loads[1].startAtSec, paused ? 3 : 3500);
    assert.equal(h.loads[1].startPaused, paused);
    assert.equal(h.render().startPaused, paused);
    assert.equal(h.render().initialSeek, true);
    assert.equal(h.resolves, 0);
    h.unmount();
  }
});

test("a place handed over counts once: opened again, the film goes on where it was", async () => {
  for (const again of ["another engine", "the player opened anew"]) {
    const h = harness();
    h.args.src = { ...h.args.src, startPositionMs: 1_200_000 };
    h.settings.resumePlayback = false;
    h.render();
    await flushPromises();
    h.clock(2400);
    if (again === "another engine") h.args.bridgeKey = "mpv|other";
    else h.unmount();
    h.render();
    await flushPromises();
    assert.deepEqual(
      h.loads.map((load) => load.startAtSec),
      [1200, 2400],
      again,
    );
  }
});

test("the clock of the file before does not move a place that is handed over", async () => {
  const h = harness();
  h.render();
  await flushPromises();
  h.args.src = { ...h.args.src, url: "https://fixture.test/next.mkv", startPositionMs: 60_000 };
  h.args.bridgeReady = false;
  h.render();
  h.clock(2400);
  h.args.bridgeReady = true;
  h.render();
  await flushPromises();
  assert.equal(h.loads.at(-1).startAtSec, 60);
});

test("a replacement episode passes its current title to the reused bridge", async () => {
  const h = harness();
  h.args.src = { ...h.args.src, title: "Show", subtitle: "Episode 1" };
  h.render();
  await flushPromises();
  assert.equal(h.loads[0].title, "Show - Episode 1");

  h.args.src = {
    ...h.args.src,
    url: "https://fixture.test/episode-2.mkv",
    subtitle: "Episode 2",
  };
  h.render();
  await flushPromises();
  assert.equal(h.loads[1].title, "Show - Episode 2");
});

test("unmount before resume resolution prevents any playback side effects", async () => {
  const h = harness();
  let finish!: (value: any) => void;
  h.resolver(
    () =>
      new Promise((r) => {
        finish = r;
      }),
  );
  h.render();
  h.unmount();
  finish({ ms: 600000, finished: false });
  await flushPromises();
  assert.equal(h.loads.length, 0);
  assert.equal(h.plays, 0);
});

test("resume lookup starts before the bridge is ready without loading early", async () => {
  const h = harness();
  h.args.bridgeReady = false;
  h.render();
  await flushPromises();
  assert.equal(h.prefetches, 1);
  assert.equal(h.resolves, 0);
  assert.equal(h.loads.length, 0);
  h.args.bridgeReady = true;
  h.render();
  await flushPromises();
  assert.equal(h.prefetches, 1);
  assert.equal(h.loads[0].startAtSec, 600);
});

test("explicit starts, live streams and disabled resume do not prefetch cloud progress", () => {
  for (const mode of ["explicit", "live", "restart", "disabled"]) {
    const h = harness();
    h.args.bridgeReady = false;
    if (mode === "explicit") h.args.src.startPositionMs = 1000;
    if (mode === "live") h.args.src.live = true;
    if (mode === "restart") h.args.src.startFromZero = true;
    if (mode === "disabled") h.settings.resumePlayback = false;
    h.render();
    assert.equal(h.prefetches, 0, mode);
  }
});

test("Android keeps its bridge for live shader edits but reloads for Force SDR", () => {
  const deps = {
    "@/lib/player/bridge": { initialPlayerSnapshot: () => ({}) },
    "@/lib/platform": {
      isLinuxDesktop: () => false,
      usesAndroidMpv: () => true,
      isWeb: () => false,
    },
    "@/lib/player/mpv-window-policy": { mpvWindowPolicy: () => ({}) },
    "@/lib/player/live-src": { isLivePlaybackSrc: () => false },
    "@/lib/devices/processing": { androidPlaybackEngine: () => "mpv" },
    "@/lib/player/svp-policy": { isSvpActiveForMedia: () => false },
    "@/lib/player/external-mpv": { externalMpvEnabled: () => false },
    "./use-anime4k": { anime4kWantedFor: () => false },
    "@/lib/player/shader-chain": {
      generalShaderKey: (settings: { shader: string }) => settings.shader,
    },
  };
  const h = hookHarness(
    "src/views/player/hooks/use-player-bridge.ts",
    "usePlayerBridge",
    new Proxy(deps, { has: () => true }),
  );
  const params = {
    bridgeRef: { current: null },
    videoMountRef: { current: null },
    src: { url: "https://example.test/movie.mp4", meta: {} },
    settings: { shader: "off", playerHdrToSdr: false },
  };
  const key = h.render(params).bridgeKey;
  params.settings.shader = "fsr";
  assert.equal(h.render(params).bridgeKey, key);
  params.settings.playerHdrToSdr = true;
  assert.notEqual(h.render(params).bridgeKey, key);
  h.unmount();
});
