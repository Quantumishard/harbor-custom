import assert from "node:assert/strict";
import test from "node:test";
import {
  adaptivePreloadPlan,
  ReadingPace,
  stripPreloadCount,
} from "../src/lib/manga/adaptive-preload.ts";

test("adaptive preload increases lookahead when reading faster or downloads are slow", () => {
  const normal = adaptivePreloadPlan({
    secondsPerPage: 8,
    secondsPerFetch: 1,
    deviceMemoryGiB: 16,
  });
  const fast = adaptivePreloadPlan({ secondsPerPage: 1, secondsPerFetch: 1, deviceMemoryGiB: 16 });
  assert.ok(fast.pages > normal.pages);
  assert.ok(fast.leadPages > normal.leadPages);
  const slowNetwork = adaptivePreloadPlan({
    secondsPerPage: 4,
    secondsPerFetch: 12,
    deviceMemoryGiB: 16,
  });
  assert.ok(slowNetwork.leadPages > normal.leadPages);
});

test("limited memory, data saver and large source pages cap speculative work", () => {
  for (const flags of [{ deviceMemoryGiB: 4 }, { saveData: true }, { effectiveType: "2g" }]) {
    assert.ok(
      adaptivePreloadPlan({ secondsPerPage: 0.4, secondsPerFetch: 10, ...flags }).pages <= 3,
    );
  }
  assert.equal(
    adaptivePreloadPlan({
      secondsPerPage: 0.4,
      secondsPerFetch: 10,
      averageImageBytes: 16 * 1024 * 1024,
    }).pages,
    2,
  );
});

test("reading pace measures sequential forward turns, not seeks, backwards turns or idle time", () => {
  const pace = new ReadingPace();
  assert.equal(pace.sample(0, 0), null);
  assert.equal(pace.sample(1, 1000), 1);
  assert.equal(pace.sample(12, 1500), 1);
  assert.equal(pace.sample(11, 2000), 1);
  assert.equal(pace.sample(12, 90000), 1);
  assert.equal(pace.sample(13, 91000, false), 1);
  assert.equal(pace.sample(14, 100000), 1);
  pace.resetPosition();
  assert.equal(pace.sample(0, 101000), 1);
  assert.equal(pace.sample(2, 103000), 1);
});

test("strip preloads account for artwork length instead of source image count", () => {
  assert.equal(stripPreloadCount([22.6, 23.7, 21.8], 12, 2), 1);
  assert.equal(stripPreloadCount([1.5, 1.5, 1.5, 1.5, 1.5], 12, 2), 4);
  assert.equal(stripPreloadCount([0, 0, 0, 0], 2, 2), 2);
  assert.equal(stripPreloadCount([], 12, 2), 0);
});
