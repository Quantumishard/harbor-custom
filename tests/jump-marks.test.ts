// @ts-expect-error Node test types are intentionally outside the browser-only tsconfig.
import assert from "node:assert/strict";
// @ts-expect-error Node test types are intentionally outside the browser-only tsconfig.
import { readFileSync } from "node:fs";
// @ts-expect-error Node test types are intentionally outside the browser-only tsconfig.
import test from "node:test";

const at = (p: string) => new URL(`../${p}`, import.meta.url);
const read = (p: string) => readFileSync(at(p), "utf8");

test("only the first preview moves away from the exact tenth marks", async () => {
  const { jumpTargets, jumpPreviewTimes } = await import("../src/lib/player/jump-marks.ts");
  assert.deepEqual(jumpTargets(100), [0, 10, 20, 30, 40, 50, 60, 70, 80, 90]);
  assert.deepEqual(jumpPreviewTimes(100), [5, 10, 20, 30, 40, 50, 60, 70, 80, 90]);
  assert.equal(jumpTargets(100.5)[5], 50.25);
  assert.equal(jumpPreviewTimes(600)[0], 10);
});

test("jump marks flash, pin and notify listeners", async () => {
  const marks = await import("../src/lib/player/jump-marks.ts");
  let calls = 0;
  const off = marks.subscribeJumpMarks(() => calls++);
  marks.setJumpMarksPinned(true);
  assert.equal(marks.jumpMarksVisible(), true);
  marks.setJumpMarksPinned(true);
  assert.equal(calls, 1, "an unchanged state does not notify");
  marks.setJumpMarksPinned(false);
  marks.flashJumpMarks(20);
  assert.equal(marks.jumpMarksVisible(), true);
  await new Promise((r) => setTimeout(r, 40));
  assert.equal(marks.jumpMarksVisible(), false);
  off();
});

test("the jump key flashes the marks and the seek bar and chrome follow them", () => {
  assert.match(
    read("src/views/player/hooks/use-keyboard-shortcuts.ts"),
    /if \(digit != null\) \{\s*e\.preventDefault\(\);\s*flashJumpMarks\(\);/,
  );
  assert.match(read("src/components/player/transport/seek-bar.tsx"), /useJumpMarksVisible\(\)/);
  assert.match(read("src/views/player/hooks/use-chrome-visibility.ts"), /subscribeJumpMarks\(/);
});

test("the 0-9 frames are pinned when the source opens, and the grid can ask for a missing one", () => {
  const hook = read("src/views/player/hooks/use-trickplay.ts");
  assert.match(hook, /trickplayPin\(jumpPreviewTimes\(dur\)\)/);
  assert.match(read("src/views/player.tsx"), /pinJumpTargets: jumpDigitsShown/);
  assert.match(read("src/lib/trickplay.ts"), /invoke\("thumbs_pin", \{ session, times \}\)/);
  assert.match(read("src-tauri/src/thumbs.rs"), /pub async fn thumbs_pin/);
  assert.match(read("src-tauri/src/lib.rs"), /thumbs::thumbs_pin,/);
  assert.match(
    read("src/components/player/transport/extra-controls.tsx"),
    /trickplayRequestFrames\(\[bucket \* BUCKET_SECONDS\]\)/,
  );
});
