import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";

function harness() {
  const timers = new Map();
  let nextId = 0;
  const code = ts.transpileModule(
    readFileSync(new URL("../src/lib/player/playback-clock.ts", import.meta.url), "utf8"),
    { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } },
  ).outputText;
  const api = {};
  new Function("require", "exports", "setTimeout", "clearTimeout", code)(
    () => ({ useSyncExternalStore: (subscribe, snapshot) => ({ subscribe, snapshot }) }),
    api,
    (cb, ms) => {
      assert.equal(ms, 100);
      timers.set(++nextId, cb);
      return nextId;
    },
    (id) => timers.delete(id),
  );
  return {
    api,
    timers,
    flush() {
      const pending = [...timers.values()];
      timers.clear();
      for (const cb of pending) cb();
    },
  };
}

test("bursty telemetry notifies once with current position and buffer", () => {
  const h = harness();
  let notifications = 0;
  h.api.subscribePlaybackClock(() => notifications++);
  for (let i = 1; i <= 1000; i++) h.api.setPlaybackClock(i, i * 2);
  assert.equal(notifications, 0);
  assert.equal(h.timers.size, 1);
  assert.equal(h.api.getPlaybackPosition(), 1000);
  assert.equal(h.api.getPlaybackBuffered(), 2000);
  h.flush();
  assert.equal(notifications, 1);
  h.api.setPlaybackClock(1000, 2000);
  assert.equal(h.timers.size, 0);
  h.api.setPlaybackDownloaded(0.5);
  h.api.setPlaybackClock(1001, 2001);
  h.flush();
  assert.equal(notifications, 2);
  assert.equal(h.api.getPlaybackDownloaded(), 0.5);
});

test("unsubscribing cancels pending UI work, including between playback sessions", () => {
  const h = harness();
  let calls = 0;
  const off = h.api.subscribePlaybackClock(() => calls++);
  h.api.setPlaybackClock(10, 20);
  off();
  assert.equal(h.timers.size, 0);
  h.flush();
  assert.equal(calls, 0);
  h.api.setPlaybackClock(0, 0);
  assert.equal(h.timers.size, 0);
  h.api.subscribePlaybackClock(() => calls++);
  h.api.setPlaybackClock(1, 2);
  h.flush();
  assert.equal(calls, 1);
});

test("persistence observes the outgoing position even if reset precedes the batched UI tick", () => {
  const h = harness();
  const positions = [];
  const ui = [];
  const off = h.api.subscribePlaybackClock(() => positions.push(h.api.getPlaybackPosition()), true);
  h.api.subscribePlaybackClock(() => ui.push(h.api.getPlaybackPosition()));
  h.api.setPlaybackClock(960, 990);
  h.api.setPlaybackClock(960, 1000);
  h.api.setPlaybackClock(0, 0);
  assert.deepEqual(positions, [960, 0]);
  assert.deepEqual(ui, []);
  h.flush();
  assert.deepEqual(ui, [0]);
  off();
  h.api.setPlaybackClock(20, 40);
  assert.deepEqual(positions, [960, 0]);
});

test("end prompt completion captures the outgoing clock without faking playback position", () => {
  const h = harness();
  const events = [];
  const off = h.api.subscribePlaybackCompletion((event) => events.push(event));
  h.api.setPlaybackClock(890, 1000);
  h.api.requestPlaybackCompletion(1000);
  h.api.setPlaybackClock(0, 0);
  assert.deepEqual(events, [{ positionSec: 890, durationSec: 1000 }]);
  off();
  h.api.requestPlaybackCompletion(1000);
  assert.equal(events.length, 1);
});

test("time labels keep full seek precision and only change at their own second boundaries", () => {
  const { api, flush, timers } = harness();
  const elapsed = api.usePlaybackSample(true, Math.floor);
  const remaining = api.usePlaybackSample(true, (pos) => Math.floor(30.5 - pos));
  const hidden = api.usePlaybackSample(false, Math.floor);
  const offHidden = hidden.subscribe(() => assert.fail("hidden clock notified"));
  api.setPlaybackClock(5.3, 7);
  assert.equal(timers.size, 0);
  const off = elapsed.subscribe(() => {});
  assert.deepEqual([elapsed.snapshot(), remaining.snapshot()], [5, 25]);
  api.setPlaybackClock(5.8, 8);
  flush();
  assert.deepEqual([elapsed.snapshot(), remaining.snapshot()], [5, 24]);
  assert.equal(api.getPlaybackPosition(), 5.8);
  off();
  offHidden();
});
