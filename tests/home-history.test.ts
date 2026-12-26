import assert from "node:assert/strict";
import test from "node:test";
import "./_localstorage-stub.ts";
import { savePlayback, clearPlayback } from "../src/lib/playback-history.ts";
import { clearLocalCw, saveLocalCw, localCwVersion } from "../src/lib/local-cw.ts";
import { animeCwIdsVersion, notifyAnimeCwIds, animeCwIdsReady } from "../src/lib/anime-cw-ids";
import { homeHistory } from "../src/views/home/home-history.ts";

test("parked Home coalesces history changes and catches up before becoming visible", () => {
  const history = homeHistory();
  const first = history.snapshot();
  const states = [first];
  const stop = history.subscribe(() => states.push(history.snapshot()));
  history.setActive(false);
  savePlayback("tt113", { title: "First film" });
  savePlayback("tt114", { title: "Second film" });
  clearPlayback("tt113");
  assert.strictEqual(history.snapshot(), first);
  assert.equal(states.length, 1);
  history.setActive(true);
  assert.equal(states.length, 2);
  assert.equal(states[1].localWatched.ids.has("tt113"), false);
  assert.equal(states[1].localWatched.ids.has("tt114"), true);
  history.setActive(false);
  history.setActive(true);
  assert.equal(states.length, 2);
  clearPlayback("tt114");
  assert.equal(states.length, 3);
  stop();
  savePlayback("tt115", { title: "New film" });
  assert.equal(states.length, 3);
  const again = history.subscribe(() => states.push(history.snapshot()));
  assert.equal(history.snapshot().localWatched.ids.has("tt115"), true);
  again();
  clearPlayback("tt115");
});

test("progress updates while away retain the watched index and publish the latest progress on return", () => {
  const history = homeHistory();
  let updates = 0;
  const off = history.subscribe(() => updates++);
  const before = history.snapshot();
  history.setActive(false);
  for (const positionMs of [5000, 9000])
    saveLocalCw({
      id: "tt138",
      type: "movie",
      name: "Film",
      positionMs,
      durationMs: 90000,
      t: Date.now(),
    });
  assert.strictEqual(history.snapshot(), before);
  history.setActive(true);
  assert.equal(updates, 1);
  assert.equal(history.snapshot().localCwVer, localCwVersion());
  assert.strictEqual(history.snapshot().localWatched, before.localWatched);
  off();
  clearLocalCw("tt138");
});

test("alias changes wait for Home to become visible and reuse its playback index", async () => {
  await animeCwIdsReady();
  const history = homeHistory();
  let calls = 0;
  const off = history.subscribe(() => calls++);
  const first = history.snapshot();
  history.setActive(false);
  notifyAnimeCwIds();
  await Promise.resolve();
  notifyAnimeCwIds();
  await Promise.resolve();
  assert.equal(calls, 0);
  assert.strictEqual(history.snapshot(), first);
  history.setActive(true);
  assert.equal(calls, 1);
  assert.equal(history.snapshot().animeIdsVersion, animeCwIdsVersion());
  assert.strictEqual(history.snapshot().localWatched, first.localWatched);
  notifyAnimeCwIds();
  await Promise.resolve();
  assert.equal(calls, 2);
  off();
  notifyAnimeCwIds();
  await Promise.resolve();
  assert.equal(calls, 2);
});
