import assert from "node:assert/strict";
import test from "node:test";
import {
  canReplayReadingPosition,
  readingScope,
  RemoteReadingDevices,
} from "../src/lib/remote/manga-devices.ts";

test("each device owns its preview request, including disconnect cleanup", () => {
  const devices = new RemoteReadingDevices();
  assert.equal(devices.setHidden(1, true), true);
  assert.equal(devices.setHidden(2, true), false);
  assert.equal(devices.release(1), false);
  assert.equal(devices.hidden, true);
  assert.equal(devices.setHidden(2, false), true);
  assert.equal(devices.hidden, false);
  devices.setHidden(3, true);
  devices.clear();
  assert.equal(devices.hidden, false);
});

test("offline replay preserves local progress only when the authoritative position is unchanged", () => {
  assert.equal(
    canReplayReadingPosition({ page: 2, fraction: 0.42 }, { page: 2, fraction: 0.43 }),
    true,
  );
  assert.equal(
    canReplayReadingPosition({ page: 2, fraction: 0.42 }, { page: 2, fraction: 0.74 }),
    false,
  );
  assert.equal(canReplayReadingPosition({ page: 2 }, { page: 3 }), false);
  assert.equal(canReplayReadingPosition({ page: 2 }, { page: 2 }), true);
  assert.notEqual(readingScope("a:b", "c"), readingScope("a", "b:c"));
});
