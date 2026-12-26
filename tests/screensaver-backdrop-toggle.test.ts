import assert from "node:assert/strict";
import test from "node:test";
import { toggleScreensaverBackdrop } from "../src/lib/screensaver/backdrop-toggle.ts";

const one = { id: "one", path: "one.jpg", kind: "image" as const, name: "One" };
const two = { id: "two", path: "two.jpg", kind: "image" as const, name: "Two" };
const three = { id: "three", path: "three.jpg", kind: "image" as const, name: "Three" };

test("saved backdrops toggle off and maintain the active screensaver selection", () => {
  let result = toggleScreensaverBackdrop([one, two], "one", "one.jpg", "Unused");
  assert.ok(result);
  assert.equal(result.added, false);
  assert.deepEqual(result.screensaverMedia, [two]);
  assert.equal(result.screensaverMediaId, "two");
  result = toggleScreensaverBackdrop([one], "one", "one.jpg", "Unused");
  assert.ok(result);
  assert.equal(result.screensaverMediaId, null);
  result = toggleScreensaverBackdrop([one, two, three], "three", "two.jpg", "Unused");
  assert.ok(result);
  assert.equal(result.screensaverMediaId, "three");
});

test("new backdrops preserve an existing selection or select themselves", () => {
  const path = "https://image.tmdb.org/t/p/w780/three.jpg";
  assert.equal(toggleScreensaverBackdrop([], null, "https://example.test/a.jpg", "A"), null);
  const kept = toggleScreensaverBackdrop([one], "one", path, "Title Backdrop 3");
  assert.ok(kept);
  assert.equal(kept.added, true);
  assert.equal(kept.screensaverMediaId, "one");
  assert.equal(kept.screensaverMedia.at(-1)?.name, "Title Backdrop 3");
  const selected = toggleScreensaverBackdrop([], null, path, "Title Backdrop 3");
  assert.ok(selected);
  assert.equal(selected.added, true);
  assert.equal(selected.screensaverMediaId, selected.screensaverMedia[0].id);
});
