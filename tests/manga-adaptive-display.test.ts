import assert from "node:assert/strict";
import test from "node:test";
import {
  adaptivePageAction,
  hasConsistentlySoftEdges,
} from "../src/lib/manga/upscale/adaptive-display";
test("native monitor and high-DPI television get different paths at identical reader zoom", () => {
  assert.equal(adaptivePageAction(760, 1200, 760, 1200, 1, false), "preserve");
  assert.equal(adaptivePageAction(760, 1200, 760, 1200, 1, true), "restore");
  assert.equal(adaptivePageAction(760, 1200, 760, 1200, 2.25, false), "fast");
  assert.equal(adaptivePageAction(760, 1200, 760, 1200, 2.25, true), "fast");
  assert.equal(adaptivePageAction(760, 1200, 950, 1500, 1, false), "fast");
  assert.equal(adaptivePageAction(100, 100, 400, 400, 2.25, true), "preserve");
});
test("edge profiles distinguish crisp artwork, soft transitions and flat areas", () => {
  const w = 512,
    h = 512;
  function pixels(soft: boolean, flat = false) {
    const p = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const phase = x % 32;
        const v = flat
          ? 128
          : soft
            ? Math.max(0, Math.min(255, phase < 16 ? (phase - 4) * 42 : (28 - phase) * 42))
            : phase < 16
              ? 0
              : 255;
        p.set([v, v, v, 255], (y * w + x) * 4);
      }
    return p;
  }
  assert.equal(hasConsistentlySoftEdges(pixels(false), w, h), false);
  assert.equal(hasConsistentlySoftEdges(pixels(false, true), w, h), false);
  assert.equal(hasConsistentlySoftEdges(pixels(true), w, h), true);
});
