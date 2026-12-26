import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

// The player, the episode panel and the source page are too large to run in a harness, so their
// connections to the season lock are checked as text. The functions they call are run for real in
// season-lock-user-choice.test.ts.
const read = (path: string): string =>
  readFileSync(new URL(`../${path}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");

test("the player hands the switcher the season source writer only with the setting on", () => {
  assert.match(
    read("src/views/player.tsx"),
    /onSourceChosen: settings\.seasonSourceLock \? saveChosenSeasonSource : undefined,/,
  );
});

test("a stream picked in the episode panel becomes the season source only with the setting on", () => {
  assert.match(
    read("src/components/player/episode-panel/index.tsx"),
    /if \(settings\.seasonSourceLock\) saveChosenSeasonSource\(playbackMeta, ep, entry\);/,
  );
});

test("the source page hands its play handler the check that protects the kept source", () => {
  const picker = read("src/views/play-picker.tsx");
  const check = picker.match(/const keepSeasonLock = useCallback\([\s\S]*?\n {2}\);/)?.[0] ?? "";
  // The check itself runs in season-lock-user-choice.test.ts; here, what it is rebuilt on and
  // where its resume comes from.
  assert.match(check, /\[meta, episode, attempt, hostSourceForMedia\]/);
  assert.match(
    picker,
    /resumeStartRef\.current = previousMatch;\n\s*onPlay\(previousMatch, true, false, true\);/,
  );
  assert.match(picker, /usePickHandler\(\{[\s\S]*?\n\s*seasonLock,\n\s*keepSeasonLock,\n/);
});
