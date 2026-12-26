import assert from "node:assert/strict";
import test from "node:test";
import { hasPageChroma, hasSmoothMonochromeShading } from "../src/lib/manga/upscale/page-color";
const samples = (rgb: number[], count: number, colored = count) => {
  const pixels = new Uint8ClampedArray(count * 4);
  for (let i = 0; i < count; i++)
    pixels.set(i < colored ? [...rgb, 255] : [130, 130, 130, 255], i * 4);
  return pixels;
};
test("grayscale and low JPEG chroma noise stay monochrome", () => {
  assert.equal(hasPageChroma(samples([128, 128, 128], 10000)), false);
  assert.equal(hasPageChroma(samples([128, 130, 132], 10000)), false);
});
test("pastel, tinted and partially colored pages never use the grayscale-only model", () => {
  assert.equal(hasPageChroma(samples([245, 238, 229], 10000)), true);
  assert.equal(hasPageChroma(samples([190, 178, 169], 10000, 100)), true);
  assert.equal(hasPageChroma(samples([130, 180, 190], 10000, 20)), true);
});

const artwork = (fn: (x: number, y: number) => number) => {
  const size = 192;
  const pixels = new Uint8ClampedArray(size * size * 4);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const v = fn(x, y);
      pixels.set([v, v, v, 255], (y * size + x) * 4);
    }
  return hasSmoothMonochromeShading(pixels, size, size);
};
test("smooth digital shading with linework routes to Fast", () => {
  assert.equal(
    artwork((x, y) => (x % 48 === 0 ? 10 : 85 + Math.floor(y / 3))),
    true,
  );
  assert.equal(
    artwork((x) => (x < 48 ? 180 : 255)),
    true,
  );
});
test("traditional linework, screentone and mixed screentone pages keep MangaJaNai", () => {
  assert.equal(
    artwork((x) => (x % 24 < 2 ? 0 : 255)),
    false,
  );
  assert.equal(
    artwork((x, y) => (x % 4 === 1 && y % 4 === 1 ? 0 : 255)),
    false,
  );
  assert.equal(
    artwork((x, y) => (x < 96 ? 170 : x % 4 === 1 && y % 4 === 1 ? 0 : 255)),
    false,
  );
});
