import assert from "node:assert/strict";
import test from "node:test";
import { hookHarness } from "./helpers/hook-harness.ts";

test("Magic Remote movement brings back hidden controls and releases both listeners on exit", () => {
  const listeners = new Map();
  const window = {
    addEventListener: (name, fn) => listeners.set(name, fn),
    removeEventListener: (name, fn) => {
      if (listeners.get(name) === fn) listeners.delete(name);
    },
    setTimeout: () => 1,
    clearTimeout() {},
  };
  const hook = hookHarness(
    "src/views/big-picture/player/use-bp-player-chrome.ts",
    "useBpPlayerChrome",
    {},
    { window },
  );
  const render = () => hook.render({ playing: true, pinned: false });
  render().hideChrome();
  assert.equal(render().phase, "down");
  listeners.get("pointermove")();
  assert.equal(render().phase, "up");
  render().hideChrome();
  render().peekChrome();
  assert.equal(render().phase, "peek");
  listeners.get("pointerdown")();
  assert.equal(render().phase, "up");
  hook.unmount();
  assert.equal(listeners.size, 0);
});

test("a pointer seek hands control to the D-pad and OK pauses instead of seeking", () => {
  const seeks = [];
  let clock = 30;
  const ticks = [];
  let interaction = 0;
  let direction;
  let focus;
  let commit;
  const jsx = (_, props) => props;
  const hook = hookHarness(
    "src/views/big-picture/player/bp-player-scrub.tsx",
    "BpPlayerScrub",
    {
      "react/jsx-runtime": { jsx, jsxs: jsx },
      "@/lib/player/playback-clock": {
        usePlaybackPositionGated: (tick) => {
          ticks.push(tick);
          return clock;
        },
        usePlaybackBufferedGated: () => 90,
      },
      "@/components/player/transport/transport-utils": { fmtTime: String },
      "@/lib/settings": { useSettings: () => ({ settings: {} }) },
      "../bp-i18n": { useBpT: () => String },
      "../bp-focus-core": {
        markBpInteracted: () => interaction++,
        applyBpFocus: (el) => {
          focus = el;
          el.dataset.bpFocus = "true";
        },
      },
      "./bp-player-key": {
        setBpPlayerKeyHandler: (fn) => {
          direction = fn;
        },
      },
    },
    {
      window: {
        setTimeout: (fn) => {
          commit = fn;
          return 1;
        },
        clearTimeout: () => {
          commit = undefined;
        },
      },
    },
  );
  let toggles = 0;
  const playback = {
    ready: true,
    durationSec: 120,
    positionSec: 20,
    bufferedSec: 50,
    live: false,
    playPause: () => toggles++,
    seekTo: (value) => {
      seeks.push(value);
      clock = value;
    },
  };
  const bar = { dataset: {}, getBoundingClientRect: () => ({ left: 100, width: 600 }) };
  const render = (active = true, tick = active) => {
    const slider = hook.render({ active, playback, tick }).children[0];
    slider.ref.current = bar;
    return slider;
  };
  const event = { detail: 1, clientX: 400, currentTarget: bar, stopPropagation() {} };
  const peek = render(false, true);
  assert.equal(peek["aria-valuenow"], 30);
  const track = peek.children[0].children;
  assert.equal(track[0].style.transform, "translateX(-25%)");
  assert.equal(track[1].style.transform, "translateX(-75%)");
  assert.equal(render(false)["aria-valuenow"], 30, "retain position during fade-out");
  assert.deepEqual(ticks, [true, false]);
  playback.casting = true;
  assert.equal(render()["aria-valuenow"], 20);
  playback.casting = false;
  render().onClick({ ...event, detail: 0, clientX: 0 });
  render(false).onClick(event);
  assert.deepEqual(seeks, []);
  assert.equal(toggles, 1);
  assert.equal(interaction, 0);
  render().onClick(event);
  assert.equal(interaction, 1, "cancel pending autofocus on Play");
  assert.equal(focus, bar);
  assert.deepEqual(seeks, [60]);
  render();
  assert.equal(direction("right"), true);
  render();
  commit();
  assert.deepEqual(seeks, [60, 70]);
  render();
  direction("right");
  render().onClick({ ...event, detail: 0 });
  assert.deepEqual(seeks, [60, 70, 80], "OK lands a seek that is still being chosen");
  assert.equal(toggles, 1);
  playback.live = true;
  render().onClick(event);
  hook.unmount();
  assert.equal(interaction, 1);
  assert.deepEqual(seeks, [60, 70, 80]);
});

test("relative seek reads the clock at activation and uses the receiver position when casting", () => {
  for (const cast of [false, true]) {
    const seeks = [];
    let clock = 25;
    const hook = hookHarness("src/views/big-picture/player/use-bp-playback.ts", "useBpPlayback", {
      "@/components/anime-hero/use-hero-logos": { useHeroLogos: () => ({}) },
      "@/lib/player/playback-clock": {
        getPlaybackPosition: () => clock,
        usePlaybackPositionGated: () => clock,
        usePlaybackBufferedGated: () => 92,
      },
      "@/lib/remote/session": {
        buildRemoteSnapshot: () => ({
          idle: false,
          positionSec: 12,
          durationSec: 100,
          target: { kind: cast ? "cast" : "local" },
        }),
        dispatchRemoteCommand: (c) => seeks.push(c.positionSec),
      },
    });
    const playback = hook.render(null, false);
    clock = 50;
    playback.seekBy(10);
    playback.seekBy(100);
    playback.seekBy(-80);
    assert.deepEqual(seeks, [cast ? 22 : 60, 99, 0]);
    hook.unmount();
  }
});

test("continuous pointer and key activity extend one idle timeout until the last input", () => {
  const listeners = new Map();
  const timers = new Map();
  let now = 0;
  let serial = 0;
  const window = {
    addEventListener: (name, fn) => listeners.set(name, fn),
    removeEventListener: (name) => listeners.delete(name),
    setTimeout: (fn, delay) => {
      timers.set(++serial, { fn, delay });
      return serial;
    },
    clearTimeout: (id) => timers.delete(id),
  };
  const hook = hookHarness(
    "src/views/big-picture/player/use-bp-player-chrome.ts",
    "useBpPlayerChrome",
    {},
    { window, performance: { now: () => now } },
  );
  const render = (playing = true, pinned = false) => hook.render({ playing, pinned });
  const fire = () => {
    assert.equal(timers.size, 1);
    const [id, timer] = timers.entries().next().value;
    timers.delete(id);
    timer.fn();
  };
  render();
  const idle = timers.get(1).delay;
  now = idle - 120;
  listeners.get("pointermove")();
  render();
  now += 100;
  listeners.get("keydown")();
  render();
  assert.equal(serial, 1);
  now = idle;
  fire();
  assert.equal(render().phase, "up");
  assert.equal(timers.get(2).delay, idle - 20);
  now += idle - 20;
  fire();
  assert.equal(render().phase, "down");
  render().wakeChrome();
  assert.equal(render(false).phase, "up");
  render(true, true);
  assert.equal(timers.size, 0);
  render().holdChrome(true);
  render();
  assert.equal(timers.size, 0);
  render().holdChrome(false);
  render();
  assert.equal(timers.size, 1);
  hook.unmount();
  assert.equal(timers.size, 0);
});

test("retained transport fades without scheduling a redundant unmount", () => {
  const timers = new Map();
  let serial = 0;
  const window = {
    addEventListener() {},
    removeEventListener() {},
    setTimeout(fn, delay) {
      timers.set(++serial, { fn, delay });
      return serial;
    },
    clearTimeout: (id) => timers.delete(id),
  };
  const hook = hookHarness(
    "src/views/big-picture/player/use-bp-player-chrome.ts",
    "useBpPlayerChrome",
    {},
    { window },
  );
  const render = (retain) => hook.render({ playing: true, pinned: false, retain });
  render(true).hideChrome();
  assert.equal(render(true).phase, "down");
  assert.equal(timers.size, 0);
  assert.equal(render(true).mounted, true);
  render(false);
  assert.equal(timers.size, 1);
  const [fade] = timers.values();
  fade.fn();
  assert.equal(render(false).mounted, false);
  render(true).wakeChrome();
  assert.equal(render(true).phase, "up");
  hook.unmount();
});
