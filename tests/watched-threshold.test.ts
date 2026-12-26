import assert from "node:assert/strict";
import test from "node:test";
import "./_localstorage-stub.ts";
import { DEFAULT } from "../src/lib/settings/defaults.ts";
import { configuredWatchedThreshold, watchedThreshold } from "../src/lib/watched-threshold.ts";

test("a profile without a chosen threshold keeps every caller's own cut-off", () => {
  assert.equal(DEFAULT.animeWatchedThreshold, null);
  assert.equal(DEFAULT.nonAnimeWatchedThreshold, null);
  assert.equal(configuredWatchedThreshold(DEFAULT, true), null);
  assert.equal(watchedThreshold(DEFAULT, false, 70), 70);
  assert.equal(watchedThreshold(DEFAULT, true, 90), 90);
});

test("a chosen threshold applies to its kind of title and stays within 50-100", () => {
  const settings = { animeWatchedThreshold: 75, nonAnimeWatchedThreshold: 120 };
  assert.equal(watchedThreshold(settings, true, 90), 75);
  assert.equal(watchedThreshold(settings, false, 90), 100);
  assert.equal(watchedThreshold({ ...settings, animeWatchedThreshold: 10 }, true, 90), 50);
});
