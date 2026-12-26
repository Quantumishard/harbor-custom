import assert from "node:assert/strict";
import test from "node:test";
import {
  displaySharpenStrength,
  sharpenDisplayPixels,
} from "../src/lib/manga/upscale/display-render";

test("display sharpening preserves flat fields and alpha", () => {
  const a = new Uint8ClampedArray(Array.from({ length: 25 }, () => [100, 110, 120, 255]).flat());
  const b = a.slice();
  sharpenDisplayPixels(a, 5, 5, 0.85);
  assert.deepEqual(a, b);
});
test("edge enhancement is bounded and does not create new extrema", () => {
  const a = new Uint8ClampedArray(
    Array.from({ length: 25 }, (_, i) => {
      const x = i % 5,
        v = [25, 55, 95, 160, 220][x];
      return [v, v, v, 255];
    }).flat(),
  );
  const before = a.slice();
  sharpenDisplayPixels(a, 5, 5, 0.85);
  assert.notDeepEqual(a, before);
  for (let i = 0; i < a.length; i += 4) {
    assert.ok(Math.abs(a[i] - before[i]) <= 12);
    assert.equal(a[i], a[i + 1]);
    assert.equal(a[i], a[i + 2]);
    assert.equal(a[i + 3], 255);
  }
});
test("sharpening is display-scale dependent and disabled at native enhanced resolution", () => {
  assert.equal(displaySharpenStrength("best", 1), 0);
  assert.ok(displaySharpenStrength("best", 0.5) > displaySharpenStrength("fast", 0.5));
  assert.ok(displaySharpenStrength("best", 0.75) < displaySharpenStrength("best", 0.5));
});
