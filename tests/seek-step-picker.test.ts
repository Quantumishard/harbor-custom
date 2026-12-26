// @ts-expect-error Node test types are intentionally outside the browser-only tsconfig.
import assert from "node:assert/strict";
// @ts-expect-error Node test types are intentionally outside the browser-only tsconfig.
import { readFileSync } from "node:fs";
// @ts-expect-error Node test types are intentionally outside the browser-only tsconfig.
import test from "node:test";
import {
  CLIP_LENGTH_PRESETS,
  SEEK_STEP_OPTIONS,
  nudgeStep,
  sanitizeHalfSpeedRate,
  sanitizeSeekStep,
  slowSpeedToggleRate,
  stepPlaybackRate,
} from "../src/lib/seek-step.ts";
import { formatBindingForDisplay } from "../src/lib/hotkeys.ts";

const at = (p: string) => new URL(`../${p}`, import.meta.url);
const btn = readFileSync(at("src/components/player/transport/seek-step-btn.tsx"), "utf8");
const keys = readFileSync(at("src/views/player/hooks/use-keyboard-shortcuts.ts"), "utf8");

test("step seeks use exact mode and retain Linux media notifications", () => {
  const controls = readFileSync(at("src/views/player/hooks/use-playback-controls.ts"), "utf8");
  const step = controls.slice(
    controls.indexOf("const seekStep ="),
    controls.indexOf("const seekTo ="),
  );
  assert.match(step, /seek\(target, "exact"\);\s*notifyMediaSeeked\(target\)/);
  assert.match(step, /observed !== acc.clock && observed < acc.target - SEEK_REBASE_TOLERANCE_SEC/);
  assert.match(step, /clock: observed/);
});

test("the menu offers frame, short and long seeks in that order, not the button's own step", () => {
  const menu = btn.slice(btn.indexOf("const actions: SeekAction[]"), btn.indexOf("const steps:"));
  const frame = menu.indexOf('"playerFrameBack"');
  const short = menu.indexOf('"playerSeekBackShort"');
  const long = menu.indexOf('"playerSeekBack30"');
  assert.ok(frame >= 0 && frame < short && short < long, "frame, then short, then long");
  assert.doesNotMatch(menu, /"playerSeekBack10"/);
  assert.match(btn, /<KeyChips ids=\{\[a\.hotkey\]\} \/>/);
});

test("every seek size comes from settings, never a literal", () => {
  for (const key of ["seekBackStepSec", "seekBackStepShortSec", "seekBackStepLongSec"]) {
    assert.match(btn, new RegExp(`settings\\.${key}`));
    assert.match(btn, new RegExp(`settings\\.${key.replace("Back", "Forward")}`));
  }
  assert.doesNotMatch(btn, /onSeekStep\(sign \* \d/);
  assert.match(keys, /seekBy\(-seekBackStepShortSec\)/);
  assert.match(keys, /seekBy\(seekForwardStepShortSec\)/);
  assert.doesNotMatch(keys, /seekBy\(-?30\)/);
});

test("the tooltip names both ways in and hides while the menu is open", () => {
  assert.match(btn, /t\("Right-click or hold for more options"\)/);
  assert.match(btn, /hidden=\{pickerOpen\}/);
});

test("the menu's edit mode writes each step back to its own setting", () => {
  assert.match(btn, /update\(\{ \[s\.setting\]: nudgeStep\(s\.value, -1\) \}\)/);
  assert.match(btn, /update\(\{ \[s\.setting\]: nudgeStep\(s\.value, 1\) \}\)/);
  for (const key of ["seekBackStepSec", "seekBackStepShortSec", "seekBackStepLongSec"]) {
    assert.match(btn, new RegExp(`"${key}"`));
    assert.match(btn, new RegExp(`"${key.replace("Back", "Forward")}"`));
  }
});

test("nudging a step moves to the neighbouring preset and stops past the ends", () => {
  assert.equal(nudgeStep(10, 1), 15);
  assert.equal(nudgeStep(10, -1), 5);
  assert.equal(nudgeStep(1, -1), 1);
  assert.equal(nudgeStep(90, 1), 90);
  assert.equal(nudgeStep(7, 1), 10, "a custom step moves to the next preset up");
  assert.equal(nudgeStep(7, -1), 5);
  assert.equal(nudgeStep(0.5, -1), 0.5, "a custom step below every preset stays put");
  assert.equal(nudgeStep(120, 1), 120, "a custom step above every preset stays put");
  assert.equal(nudgeStep(120, -1), 90);
});

test("clip length nudges along its presets", () => {
  assert.equal(nudgeStep(30, 1, CLIP_LENGTH_PRESETS), 60);
  assert.equal(nudgeStep(10, -1, CLIP_LENGTH_PRESETS), 10);
  assert.equal(nudgeStep(25, -1, CLIP_LENGTH_PRESETS), 20);
  const recorder = readFileSync(at("src/views/player/hooks/use-clip-recorder.ts"), "utf8");
  assert.match(recorder, /beforeSec: seconds/);
});

test("both columns offer the same presets and accept any step in range", () => {
  assert.deepEqual([...SEEK_STEP_OPTIONS], [1, 3, 5, 10, 15, 30, 60, 90]);
  for (const s of SEEK_STEP_OPTIONS) assert.equal(sanitizeSeekStep(s, 10), s);
  assert.equal(sanitizeSeekStep(7, 10), 7, "a value between presets is kept");
  assert.equal(sanitizeSeekStep(2.5, 10), 2.5);
  assert.equal(sanitizeSeekStep(0.04, 10), 10, "below the minimum falls back");
  assert.equal(sanitizeSeekStep(601, 10), 10, "above the maximum falls back");
  assert.equal(sanitizeSeekStep(Number.NaN, 10), 10);
  assert.equal(sanitizeSeekStep(undefined, 3), 3);
});

test("the slow speed accepts any rate below 1x", () => {
  assert.equal(sanitizeHalfSpeedRate(0.4, 0.5), 0.4);
  assert.equal(sanitizeHalfSpeedRate(0.755, 0.5), 0.76);
  assert.equal(sanitizeHalfSpeedRate(0.99, 0.5), 0.99);
  assert.equal(sanitizeHalfSpeedRate(1, 0.5), 0.5, "1x would leave the toggle nothing to do");
  assert.equal(sanitizeHalfSpeedRate(1.5, 0.5), 0.5, "the slow speed never speeds up");
  assert.equal(sanitizeHalfSpeedRate(0, 0.5), 0.5);
  assert.equal(sanitizeHalfSpeedRate("0.4", 0.5), 0.5);
});

test("the slow speed toggle goes to the slow speed and back to normal", () => {
  assert.equal(slowSpeedToggleRate(1, 0.5), 0.5);
  assert.equal(slowSpeedToggleRate(1.5, 0.5), 0.5, "from any other speed it goes slow");
  assert.equal(slowSpeedToggleRate(0.5, 0.5), 1);
  assert.equal(slowSpeedToggleRate(0.5004, 0.5), 1, "a rate within the tolerance counts as slow");
  assert.equal(slowSpeedToggleRate(0.51, 0.5), 0.5);
});

test("speed down and up never move the rate the other way", () => {
  assert.equal(stepPlaybackRate(1, -0.25), 0.75);
  assert.equal(stepPlaybackRate(1, 0.25), 1.25);
  assert.equal(stepPlaybackRate(0.3, -0.25), 0.25, "stops at the lowest rate");
  assert.equal(stepPlaybackRate(0.1, -0.25), 0.1, "a slower slow speed is not raised");
  assert.equal(stepPlaybackRate(3, 0.25), 3.25, "reaches past the curated menu's 2x");
  assert.equal(stepPlaybackRate(3.9, 0.25), 4, "stops at the highest custom preset");
  assert.equal(stepPlaybackRate(0.1, 0.25), 0.35);
});

test("a shortcut with no key shows a dash", () => {
  assert.equal(formatBindingForDisplay(""), "—");
  assert.equal(formatBindingForDisplay("shift+ArrowLeft"), "Shift + ←");
});

test("the long seek hotkeys read their own settings", () => {
  assert.match(keys, /seekBy\(-seekBackStepLongSec\)/);
  assert.match(keys, /seekBy\(seekForwardStepLongSec\)/);
});

test("short and long steps fall back to the shipped defaults", () => {
  const defaults = readFileSync(at("src/lib/settings/defaults.ts"), "utf8");
  assert.match(defaults, /seekBackStepShortSec: 3/);
  assert.match(defaults, /seekForwardStepShortSec: 3/);
  assert.match(defaults, /seekBackStepLongSec: 30/);
  assert.match(btn, /DEFAULT\.seekBackStepShortSec/);
});

test("speed steps accept any value from 0.01x to 1x", async () => {
  const { sanitizeSpeedStep } = await import("../src/lib/seek-step.ts");
  assert.equal(sanitizeSpeedStep(0.1, 0.25), 0.1);
  assert.equal(sanitizeSpeedStep(0.333, 0.25), 0.33);
  assert.equal(sanitizeSpeedStep(0, 0.25), 0.25);
  assert.equal(sanitizeSpeedStep(5, 0.25), 0.25);
  assert.equal(sanitizeSpeedStep("x", 0.25), 0.25);
});
