import assert from "node:assert/strict";
import test from "node:test";
import {
  DEFAULT_NIGHT_READING,
  enhancedHdrFilter,
  hdrBrightnessLimit,
  normalizeNightReading,
  nightReadingActive,
  nightReadingFilter,
} from "../src/lib/manga/night-reading.ts";

const at = (hour: number, minute = 0) => new Date(2026, 11, 12, hour, minute);
test("night reading is off by default and sanitizes stored preferences", () => {
  assert.deepEqual(normalizeNightReading(null), DEFAULT_NIGHT_READING);
  assert.deepEqual(
    normalizeNightReading({
      mode: "invalid",
      brightness: -10,
      warmth: 200,
      inverted: "yes",
      start: "24:01",
      end: "09:99",
    }),
    {
      ...DEFAULT_NIGHT_READING,
      brightness: 20,
      warmth: 100,
    },
  );
  assert.equal(normalizeNightReading({ brightness: NaN }).brightness, 65);
  assert.equal(normalizeNightReading({ brightness: 101 }).brightness, 100);
});
test("night reading handles manual, daytime and overnight schedules", () => {
  const p = normalizeNightReading({ mode: "scheduled" });
  for (const [hour, minute, active] of [
    [20, 59, false],
    [21, 0, true],
    [23, 59, true],
    [0, 0, true],
    [6, 59, true],
    [7, 0, false],
  ] as const)
    assert.equal(nightReadingActive(p, at(hour, minute)), active);
  const day = { ...p, start: "09:00", end: "17:00" };
  assert.equal(nightReadingActive(day, at(9)), true);
  assert.equal(nightReadingActive(day, at(17)), false);
  assert.equal(nightReadingActive({ ...day, end: day.start }, at(9)), false);
  assert.equal(nightReadingActive({ ...p, mode: "off" }, at(23)), false);
  assert.equal(nightReadingActive({ ...p, mode: "on" }, at(12)), true);
});
test("night reading restores original display when off and applies filters in the right order", () => {
  const p = normalizeNightReading({ mode: "on", brightness: 20, warmth: 35, inverted: true });
  assert.equal(nightReadingFilter(p, false), "none");
  assert.equal(nightReadingFilter(p, true), "invert(1) sepia(0.35) brightness(0.2)");
  assert.equal(nightReadingFilter(DEFAULT_NIGHT_READING, true), "brightness(0.65)");
  assert.equal(
    nightReadingFilter({ ...p, inverted: false, warmth: 0, brightness: 100 }, true),
    "none",
  );
});

test("enhanced HDR pages cap peak white without stacking dimming or enabling inactive filters", () => {
  const prefs = { ...DEFAULT_NIGHT_READING, inverted: true, warmth: 20, brightness: 100 };
  assert.equal(enhancedHdrFilter(prefs, false, 240), "brightness(0.96)");
  assert.equal(enhancedHdrFilter(prefs, true, 240), "invert(1) sepia(0.2) brightness(0.96)");
  assert.equal(
    enhancedHdrFilter({ ...prefs, brightness: 65 }, true, 240),
    "invert(1) sepia(0.2) brightness(0.65)",
  );
  assert.equal(nightReadingFilter(prefs, true), "invert(1) sepia(0.2)");
});

test("enhanced HDR rendering preserves 96% and caps the jump at 97%", () => {
  for (const brightness of [95, 96, 97, 100]) {
    const prefs = { ...DEFAULT_NIGHT_READING, brightness };
    assert.equal(
      enhancedHdrFilter(prefs, true, 240),
      brightness === 95 ? "brightness(0.95)" : "brightness(0.96)",
    );
  }
});

test("HDR limit follows Windows SDR reference white and the saved target", () => {
  for (const [white, expected] of [
    [80, 100],
    [220, 100],
    [228, 98],
    [232, 98],
    [240, 96],
    [280, 90],
    [320, 85],
    [480, 71],
    [null, 96],
    [0, 96],
    [NaN, 96],
  ] as const)
    assert.equal(hdrBrightnessLimit(white, 220), expected);
  assert.equal(enhancedHdrFilter(DEFAULT_NIGHT_READING, false, 220), "none");
  assert.equal(
    enhancedHdrFilter({ ...DEFAULT_NIGHT_READING, hdrWhiteNits: 240 }, false, 240),
    "none",
  );
  assert.equal(normalizeNightReading({ hdrWhiteNits: NaN }).hdrWhiteNits, 220);
  assert.equal(normalizeNightReading({ hdrWhiteNits: 0 }).hdrWhiteNits, 80);
  assert.equal(normalizeNightReading({ hdrWhiteNits: 510 }).hdrWhiteNits, 480);
  assert.equal(normalizeNightReading({ hdrWhiteNits: 212 }).hdrWhiteNits, 212);
});
