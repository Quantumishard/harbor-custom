import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const player = readFileSync(new URL("../src/views/player.tsx", import.meta.url), "utf8");

test("same-url switches use one active source identity for wake, reload and cast", () => {
  assert.match(player, /const isSwitchedActive = activeMediaSrc !== src;/);
  assert.match(player, /activeUrlRef\.current = isSwitchedActive/);
  assert.match(
    player,
    /const url = isSwitchedActive \? activeMediaSrc\.url : \(transcodedUrl \?\? src\.url\);/,
  );
  assert.match(player, /!isSwitchedActive && transcodedUrl/);
  assert.doesNotMatch(player, /liveUrl !== src\.url/);
});
