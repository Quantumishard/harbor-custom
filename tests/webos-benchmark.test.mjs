import assert from "node:assert/strict";
import test from "node:test";
import { JSDOM } from "jsdom";
import {
  navigationPlan,
  measureCadence,
  cadenceReport,
  wheelPage,
  inputResponse,
  frameStats,
  bypassArtworkCache,
  motionClock,
  tabReport,
  visitTabs,
} from "../scripts/benchmark-webos.mjs";

test("wheel probes ignore the parked Home scrollport while another catalog is visible", () => {
  const { window } = new JSDOM(`
    <div class="harbor-layer-active" data-layer-inactive><main data-catalog-page></main></div>
    <div class="harbor-layer-active"><main data-catalog-page id="anime"></main></div>
  `);
  try {
    assert.equal(window.document.querySelector(wheelPage)?.id, "anime");
  } finally {
    window.close();
  }
});

test("cadence measures idle and painting separately without sending input or retaining a canvas", async () => {
  const { directions, interval } = navigationPlan("cadence");
  assert.throws(() => navigationPlan("cadence", true));
  assert.throws(() => navigationPlan("cadence", false, "movies"));
  let attached = false;
  let paints = 0;
  const canvas = {
    style: {},
    setAttribute() {},
    getContext: () => ({
      fillRect() {
        assert.ok(attached);
        paints++;
      },
    }),
    remove() {
      attached = false;
    },
  };
  const page = {
    hidden: false,
    querySelectorAll: () => [],
    createElement: () => canvas,
    body: {
      append() {
        attached = true;
      },
    },
  };
  let time = 0,
    tick;
  const clock = {
    requestAnimationFrame(fn) {
      tick = fn;
      return 1;
    },
    cancelAnimationFrame() {
      tick = undefined;
    },
    setTimeout(done, ms) {
      for (let i = 0; i < ms; i += 100) {
        tick(time);
        time += 100;
      }
      done();
    },
  };
  const frames = [];
  const samples = {
    now: () => time,
    frame: () => frames.push(time),
    finish: () => ({ frames }),
  };
  const probe = () => measureCadence(samples, directions, interval, page, clock);
  const result = await probe();
  assert.deepEqual(result.visits, [
    { tab: "idle", start: 0, end: interval },
    { tab: "canvas", start: interval, end: interval * 2 },
  ]);
  assert.equal(paints, 2 * (interval / 100));
  const phases = cadenceReport(result, [interval + 130, interval + 1120, interval + 1200]);
  assert.equal(phases[0].swaps, null);
  assert.equal(phases[1].swaps.frames, 3);
  assert.equal(phases[1].afterFirstSecond.swaps.frames, 2);
  assert.ok(paints > 0);
  assert.equal(attached, false);
  assert.equal(tick, undefined);
  page.body.append = () => {
    attached = true;
    page.hidden = true;
  };
  await assert.rejects(probe(), /hidden/);
  assert.equal(attached, false);
  assert.equal(tick, undefined);
  page.hidden = false;
  page.querySelectorAll = () => [{ paused: true }, { paused: false }];
  await assert.rejects(probe(), /resting/);
});

test("the suggestions test only visits the Big Picture search landing page and Home", () => {
  assert.deepEqual(navigationPlan("suggestions").directions, [
    "search",
    "home",
    "search",
    "home",
    "search",
    "home",
  ]);
  assert.throws(() => navigationPlan("suggestions", true));
  assert.throws(() => navigationPlan("suggestions", false, "shows"));
});

test("tab samples include the first stall and never borrow a swap from the next visit", () => {
  const plan = navigationPlan("tabs");
  assert.deepEqual(plan.directions, ["anime", "home", "anime", "home", "anime", "home"]);
  assert.throws(() => navigationPlan("tabs", false, "movies"));
  const visits = [
    { tab: "anime", start: 10, ready: 315, end: 2010 },
    { tab: "home", start: 2010, ready: null, end: 4010 },
  ];
  const [first, second] = tabReport(visits, [310, 320, 2010, 2060], [300, 2011, 2030]);
  assert.equal(first.readyMs, 305);
  assert.equal(first.animation.frames, 2);
  assert.equal(first.animation.slowestSecond, 0);
  assert.equal(first.nextSwapMs, null);
  assert.equal(second.readyMs, null);
  assert.equal(second.nextSwapMs, null);
  assert.equal(second.swaps.frames, 2);
  assert.equal(tabReport(visits, [310], [330])[0].nextSwapMs, 320);
});

test("an Anime visit times Top Picks independently from the catalog below it", () => {
  const [early, late, missing] = tabReport(
    [
      { tab: "anime", start: 100, heroReady: 180, ready: 300, end: 500 },
      { tab: "anime", start: 500, heroReady: 680, ready: 620, end: 900 },
      { tab: "anime", start: 900, heroReady: null, ready: 950, end: 1200 },
    ],
    [],
    [185, 310, 670, 901],
  );
  assert.equal(early.heroReadyMs, 80);
  assert.equal(early.heroNextSwapMs, 85);
  assert.equal(early.readyMs, 200);
  assert.equal(late.heroReadyMs, 180);
  assert.equal(late.heroNextSwapMs, null);
  assert.equal(missing.heroReadyMs, null);
});

test("an entire motion run uses one trace anchor and preserves real callback stalls", () => {
  const marks = [];
  let time = 301;
  const clock = motionClock({
    now: () => time,
    mark(name) {
      marks.push(name);
    },
    getEntriesByName: () => [{ startTime: time }],
    clearMarks(name) {
      assert.equal(name, "harborClock");
    },
  });
  time = 350;
  clock.input();
  clock.move();
  time = 361;
  clock.frame();
  time = 499;
  clock.frame();
  time = 670;
  clock.move();
  assert.deepEqual(marks, ["harborClock"]);
  const { frames, motion, input } = clock.finish();
  assert.deepEqual(frames, [60, 198]);
  assert.deepEqual(input, [49]);
  assert.deepEqual(motion, [49, 369]);
  assert.equal(frameStats(frames, ...motion).worstMs, 171);
});

test("the TV show walk exercises actions and episode navigation without activation", () => {
  const { directions, interval } = navigationPlan("episodes");
  assert.equal(interval, 450);
  assert.equal(directions.length, 20);
  assert.deepEqual(directions.slice(0, 4), Array(4).fill("ArrowRight"));
  assert.deepEqual(directions.slice(4, 8), Array(4).fill("ArrowLeft"));
  assert.deepEqual(directions.slice(8, 11), ["ArrowDown", "ArrowRight", "ArrowRight"]);
  assert.deepEqual(directions.slice(11, 15), Array(4).fill("ArrowDown"));
  assert.deepEqual(directions.slice(15), Array(5).fill("ArrowUp"));
  assert.throws(() => navigationPlan("episodes", true), /browser input/i);
  assert.throws(() => navigationPlan("episodes", false, "shows"), /cold/i);
});

test("mixed catalog motion turns across newly visible posters and retraces the path", () => {
  const { directions, interval } = navigationPlan("mixed", false, "shows");
  assert.equal(interval, 320);
  assert.equal(directions.length, 24);
  assert.deepEqual(directions.slice(0, 3), ["ArrowDown", "ArrowDown", "ArrowRight"]);
  const reverse = { ArrowDown: "ArrowUp", ArrowRight: "ArrowLeft" };
  assert.deepEqual(
    directions.slice(12),
    directions
      .slice(0, 12)
      .reverse()
      .map((key) => reverse[key]),
  );
  assert.deepEqual(navigationPlan("mixed", true).directions, directions);
});

test("catalog and wheel plans preserve their input cadence and reversal points", () => {
  for (const [route, count, interval, steps] of [
    ["horizontal", 32, 280, 4],
    ["vertical", 24, 320, 4],
    ["deep", 24, 320, 12],
    ["wheel", 32, 150, 16],
  ]) {
    const plan = navigationPlan(route);
    assert.equal(plan.directions.length, count);
    assert.equal(plan.interval, interval);
    for (const [i, key] of plan.directions.entries()) {
      const forward = i % (steps * 2) < steps;
      assert.equal(
        key,
        route === "horizontal"
          ? forward
            ? "ArrowRight"
            : "ArrowLeft"
          : forward
            ? "ArrowDown"
            : "ArrowUp",
      );
    }
  }
  assert.throws(() => navigationPlan("wheel", true));
  assert.throws(() => navigationPlan("unknown"));
});

test("webOS frame windows count a steady cadence at exact boundaries", () => {
  const times = Array.from({ length: 101 }, (_, i) => i * 20);
  assert.equal(frameStats(times, 0, 1000).slowestSecond, 50);
  assert.deepEqual(frameStats(times.reverse(), 0, 2000), {
    frames: 100,
    durationMs: 2000,
    fps: 50,
    slowestSecond: 50,
    p95Ms: 20,
    p99Ms: 20,
    worstMs: 20,
    over25: 0,
    over50: 0,
  });
});

test("webOS frame windows include stalls between frames and at both ends", () => {
  const result = frameStats([1350, 200, 220, 1360], 100, 1500);
  assert.equal(result.slowestSecond, 0);
  assert.equal(result.worstMs, 1130);
  assert.equal(result.over50, 3);
  assert.equal(frameStats([200], 0, 700).worstMs, 500);
  assert.equal(frameStats([200], 0, 700).slowestSecond, null);
  assert.equal(frameStats([1, 700], 50, 700), null);
  assert.throws(() => frameStats([], 10, 10), /motion interval/i);
});

test("cold artwork runs include new poster workers and restore the cache after failures", async () => {
  const listeners = new Map();
  const calls = [];
  const cdp = {
    on: (name, fn) => listeners.set(name, fn),
    async send(method, params, session) {
      if (method === "Network.setCacheDisabled") calls.push([session, params.cacheDisabled]);
      if (method === "Target.setAutoAttach" && params.autoAttach)
        listeners.get("Target.attachedToTarget")({
          sessionId: "a",
          targetInfo: { type: "worker" },
        });
    },
  };
  const attach = (sessionId, type = "worker") =>
    listeners.get("Target.attachedToTarget")({ sessionId, targetInfo: { type } });
  await assert.rejects(
    bypassArtworkCache(cdp, async (stats) => {
      attach("b");
      attach("unrelated", "iframe");
      const receive = listeners.get("Network.responseReceived");
      const finish = listeners.get("Network.loadingFinished");
      for (const id of ["a", "b"])
        receive(
          { requestId: "1", response: { mimeType: "image/png", fromDiskCache: id === "a" } },
          id,
        );
      receive({ requestId: "other", response: { mimeType: "application/json" } }, "b");
      finish({ requestId: "1", encodedDataLength: 10 }, "a");
      finish({ requestId: "1", encodedDataLength: 20 }, "b");
      finish({ requestId: "other", encodedDataLength: 100 }, "b");
      assert.deepEqual(stats, { responses: 2, cached: 1, bytes: 30 });
      throw new Error("navigation interrupted");
    }),
    /navigation interrupted/,
  );
  for (const session of [undefined, "a", "b"])
    assert.deepEqual(
      calls.filter(([id]) => id === session).map(([, state]) => state),
      [true, false],
    );
  assert.equal(calls.length, 6);
});

test("the show walk separates time to motion and the following swap from pauses between presses", () => {
  const result = inputResponse(
    [0, 450, 900, 1350, 1800],
    [3, 4, 452, 1357, 1800],
    [480, 1, 19, 902, 1804],
  );
  assert.deepEqual(result.motion, { samples: 4, missing: 1, p95Ms: 7, worstMs: 7, over50: 0 });
  assert.deepEqual(result.swapAfterMotion, {
    samples: 3,
    missing: 2,
    p95Ms: 30,
    worstMs: 30,
    over50: 0,
  });
  assert.equal(inputResponse([100], [], [150]).swapAfterMotion.worstMs, null);
  const slow = inputResponse([10], [90], [20, 35, 168]);
  assert.equal(slow.swapAfterMotion.worstMs, 158);
  assert.equal(slow.motion.over50, 1);
});

test("a focus handler registered before the clock can move during the key dispatch", () => {
  let time = 105;
  const clock = motionClock({
    now: () => time,
    mark() {},
    clearMarks() {},
    getEntriesByName: () => [{ startTime: 100 }],
  });
  clock.move();
  time = 117;
  clock.input({ timeStamp: 102 });
  time = 133;
  clock.input({ timeStamp: 1735942920000 });
  const { input, motion } = clock.finish();
  assert.deepEqual(input, [2, 33]);
  assert.equal(inputResponse(input, motion, [14]).motion.worstMs, 3);
});

test("tab measurements separate selection, first texture, split strips and the combined scene", async () => {
  const { window } = new JSDOM(
    `
    <button data-harbor-nav="anime"></button>
    <div data-scene-catalog="standard-home" data-scene-ready></div>
    <div data-layer-inactive><div data-scene-catalog="standard-anime" data-scene-ready data-scene-textures="1"></div></div>
    <div class="harbor-layer-active">
      <div data-anime-hero-picks><div data-scene-scope="anime:picks" data-scene-catalog="standard-feed" data-scene-ready></div></div>
      <div data-scene-catalog="standard-feed" data-scene-scope="anime:genre" id="strip"></div>
    </div>
  `,
    { pretendToBeVisual: true },
  );
  try {
    const page = window.document;
    const button = page.querySelector("button");
    const host = page.createElement("div");
    host.dataset.sceneCatalog = "standard-anime";
    const frames = [];
    let now = 100,
      tick;
    const clock = {
      requestAnimationFrame(fn) {
        tick = fn;
        return 1;
      },
      cancelAnimationFrame() {
        tick = null;
      },
      setTimeout(done) {
        const step = () => {
          now += 20;
          tick();
        };
        button.setAttribute("aria-current", "page");
        step();
        page.getElementById("strip").dataset.sceneReady = "true";
        step();
        page.body.append(host);
        step();
        host.dataset.sceneTextures = "2";
        step();
        host.dataset.sceneReady = "true";
        step();
        done();
      },
    };
    const samples = { now: () => now, frame: () => frames.push(now), finish: () => ({ frames }) };
    const run = await visitTabs(samples, ["anime"], 100, page, clock);
    const [visit] = tabReport(run.visits, frames, [110, 185, 202, 138, 168]);
    assert.equal(visit.selectedMs, 20);
    assert.equal(visit.selectedSwapMs, 38);
    assert.equal(visit.heroReadyMs, 20);
    assert.equal(visit.stripReadyMs, 40);
    assert.equal(visit.mountedMs, 60);
    assert.equal(visit.mountedSwapMs, 68);
    const [stalled] = tabReport(run.visits, frames, [110, 200]);
    assert.equal(stalled.selectedSwapMs, null);
    assert.equal(stalled.mountedSwapMs, null);
    assert.equal(visit.firstTextureMs, 80);
    assert.equal(visit.firstTextureSwapMs, 85);
    assert.equal(visit.readyMs, 100);
    assert.equal(visit.nextSwapMs, null);
    assert.equal(tick, null);
  } finally {
    window.close();
  }
});
