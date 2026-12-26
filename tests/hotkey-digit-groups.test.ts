// @ts-expect-error Node test types are intentionally outside the browser-only tsconfig.
import assert from "node:assert/strict";
// @ts-expect-error Node test types are intentionally outside the browser-only tsconfig.
import { readFileSync } from "node:fs";
// @ts-expect-error Node test types are intentionally outside the browser-only tsconfig.
import test from "node:test";
import {
  HOTKEYS,
  bindingsOverlap,
  digitFromEvent,
  digitModifier,
  effectiveBinding,
  findHotkeyMatch,
  formatHotkeyBinding,
  sharesKeys,
} from "../src/lib/hotkeys.ts";

function key(k: string, init: Partial<KeyboardEvent> = {}): KeyboardEvent {
  return {
    key: k,
    code: "",
    ctrlKey: false,
    shiftKey: false,
    altKey: false,
    metaKey: false,
    isComposing: false,
    target: null,
    ...init,
  } as KeyboardEvent;
}

test("number-key jumps and room digits keep today's keys by default", () => {
  const jump = effectiveBinding("playerJumpDigits", {});
  const rooms = effectiveBinding("globalRoomDigits", {});
  assert.equal(digitFromEvent(key("5", { code: "Digit5" }), jump), 5);
  assert.equal(digitFromEvent(key("5", { code: "Digit5", ctrlKey: true }), jump), null);
  assert.equal(digitFromEvent(key("3", { code: "Digit3", ctrlKey: true }), rooms), 3);
  assert.equal(formatHotkeyBinding("playerJumpDigits", jump), "0-9");
  assert.equal(formatHotkeyBinding("globalRoomDigits", rooms), "Ctrl + 1-9");
});

test("a digit group is rebound by its modifier, or turned off", () => {
  assert.equal(digitModifier(key("7", { code: "Digit7" })), "none");
  assert.equal(digitModifier(key("3", { code: "Digit3", altKey: true })), "alt");
  assert.equal(digitModifier(key("Delete")), "off");
  assert.equal(digitModifier(key("Alt", { altKey: true })), null);
  assert.equal(digitFromEvent(key("2", { code: "Digit2", altKey: true }), "alt"), 2);
  assert.equal(digitFromEvent(key("2", { code: "Digit2" }), "off"), null);
});

test("the moved keys are table rows and match their old keys", () => {
  assert.equal(findHotkeyMatch(key("F11"), {}, "Global"), "globalWindowFullscreen");
  assert.equal(findHotkeyMatch(key("k", { ctrlKey: true }), {}, "Global"), "globalSearchOverlay");
  assert.equal(findHotkeyMatch(key("Tab", { ctrlKey: true }), {}, "Global"), "globalRoomNext");
  assert.equal(
    findHotkeyMatch(key("Tab", { ctrlKey: true, shiftKey: true }), {}, "Global"),
    "globalRoomPrev",
  );
  assert.equal(
    findHotkeyMatch(key("M", { ctrlKey: true, shiftKey: true }), {}, "Global"),
    "globalMemoryMonitor",
  );
  assert.equal(findHotkeyMatch(key("t"), {}, "Player"), "playerChatCompose");
  assert.equal(findHotkeyMatch(key("f"), {}, "Manga"), "mangaFullscreen");
  assert.equal(findHotkeyMatch(key("F11"), { globalWindowFullscreen: "ctrl+f" }, "Global"), null);
});

test("digit groups collide by digit and never lose all ten to one taken digit", () => {
  assert.equal(bindingsOverlap("globalRoomDigits", "ctrl", "playerAnime4kOn", "ctrl+1"), true);
  assert.equal(bindingsOverlap("globalRoomDigits", "ctrl", "globalUiScaleReset", "ctrl+0"), false);
  assert.equal(bindingsOverlap("playerJumpDigits", "none", "playerStats", "i"), false);
  assert.equal(effectiveBinding("playerJumpDigits", { playerScreenshot: "5" }), "none");
  assert.equal(effectiveBinding("playerChatCompose", { playerScreenshot: "t" }), "");
});

test("the moved rows add no default that collides with a live one", () => {
  const added = new Set([
    "globalSearchOverlay",
    "globalRoomNext",
    "globalRoomPrev",
    "globalRoomDigits",
    "globalWindowFullscreen",
    "globalMemoryMonitor",
    "globalTestError",
    "playerChatCompose",
    "playerJumpDigits",
    "mangaFullscreen",
  ]);
  const live = HOTKEYS.filter((h) => h.defaultBinding);
  const clashes: string[] = [];
  for (const a of live.filter((h) => added.has(h.id))) {
    for (const b of live) {
      if (a.id === b.id || !sharesKeys(a.scope, b.scope)) continue;
      // Room keys are off while the player is open, so they never meet a Player key.
      if (a.id.startsWith("globalRoom") && b.scope === "Player") continue;
      if (bindingsOverlap(a.id, a.defaultBinding, b.id, b.defaultBinding)) {
        clashes.push(`${a.id} / ${b.id}`);
      }
    }
  }
  assert.deepEqual(clashes, []);
});

test("room keys stay off while the player is open", () => {
  const source = readFileSync(new URL("../src/chrome/tab-hotkeys.tsx", import.meta.url), "utf8");
  assert.match(source, /settings\.tabHotkeys !== false && !playsInHarbor\(player\)/);
});
