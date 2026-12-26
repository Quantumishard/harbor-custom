// @ts-expect-error Node test types are intentionally outside the browser-only tsconfig.
import assert from "node:assert/strict";
// @ts-expect-error Node test types are intentionally outside the browser-only tsconfig.
import test from "node:test";
import { matchPlayerKey, storedHotkeyOverrides, type HotkeyId } from "../src/lib/hotkeys.ts";

function key(k: string, init: Partial<KeyboardEvent> = {}): KeyboardEvent {
  return {
    key: k,
    ctrlKey: false,
    shiftKey: false,
    altKey: false,
    metaKey: false,
    ...init,
  } as KeyboardEvent;
}

const PIP: HotkeyId[] = [
  "playerPlayPause",
  "playerSeekBack10",
  "playerSeekForward10",
  "playerMute",
];

function withStorage(value: string | null, run: () => void) {
  const g = globalThis as { localStorage?: unknown };
  const previous = g.localStorage;
  g.localStorage = { getItem: (k: string) => (k === "harbor.settings" ? value : null) };
  try {
    run();
  } finally {
    g.localStorage = previous;
  }
}

test("windows outside the player follow its default keys", () => {
  assert.equal(matchPlayerKey(key(" "), {}, PIP), "playerPlayPause");
  assert.equal(matchPlayerKey(key("ArrowLeft"), {}, PIP), "playerSeekBack10");
  assert.equal(matchPlayerKey(key("m"), {}, PIP), "playerMute");
  assert.equal(matchPlayerKey(key("u"), {}, PIP), null, "an action the window does not offer");
});

test("a rebound player key carries over and frees the old key", () => {
  const overrides = { playerMute: "q", playerPlayPause: "k" };
  assert.equal(matchPlayerKey(key("q"), overrides, PIP), "playerMute");
  assert.equal(matchPlayerKey(key("m"), overrides, PIP), null);
  assert.equal(matchPlayerKey(key("k"), overrides, PIP), "playerPlayPause");
  assert.equal(matchPlayerKey(key(" "), overrides, PIP), null);
});

test("PiP windows read the user's keys from the settings mirror", () => {
  withStorage(JSON.stringify({ hotkeys: { playerMute: "q" } }), () => {
    assert.deepEqual(storedHotkeyOverrides(), { playerMute: "q" });
    assert.equal(matchPlayerKey(key("q"), storedHotkeyOverrides(), PIP), "playerMute");
  });
  withStorage("not json", () => assert.deepEqual(storedHotkeyOverrides(), {}));
  withStorage(null, () => assert.deepEqual(storedHotkeyOverrides(), {}));
});
