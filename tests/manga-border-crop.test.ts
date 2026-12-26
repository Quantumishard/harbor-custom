import assert from "node:assert/strict";
import test from "node:test";
import { cropPixels, detectBlankBorders } from "../src/lib/manga/border-crop.ts";

function scan(width = 300, height = 400, margin = 24, blank = 255) {
  const pixels = new Uint8ClampedArray(width * height * 4);
  const fill = (x: number, y: number, rgb: number) => {
    const i = (y * width + x) * 4;
    pixels.set([rgb, rgb, rgb, 255], i);
  };
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      fill(
        x,
        y,
        x < margin || y < margin || x >= width - margin || y >= height - margin ? blank : 100,
      );
    }
  return { pixels, width, height, fill };
}

test("white and black scan borders are removed conservatively with a safety margin", () => {
  for (const blank of [0, 255]) {
    const { pixels, width, height } = scan(300, 400, 24, blank);
    const crop = detectBlankBorders(pixels, width, height);
    assert.ok(crop);
    assert.deepEqual(cropPixels(width, height, crop), { x: 22, y: 22, width: 256, height: 356 });
    assert.deepEqual(cropPixels(width * 2, height * 2, crop), {
      x: 44,
      y: 44,
      width: 512,
      height: 712,
    });
  }
});

test("a tiny mark near the edge prevents clipping nearby content", () => {
  const { pixels, width, height, fill } = scan();
  fill(5, 100, 0);
  const crop = detectBlankBorders(pixels, width, height);
  assert.ok(crop);
  assert.equal(crop.left, 0);
  assert.ok(crop.right > 0);
});

test("full-bleed, all-blank, unusually wide margins and colored edges are preserved", () => {
  for (const margin of [0, 80, 300]) {
    const { pixels, width, height } = scan(300, 400, margin);
    assert.equal(detectBlankBorders(pixels, width, height), null);
  }
  const { pixels, width, height } = scan();
  for (let i = 0; i < pixels.length; i += 4)
    if (pixels[i] === 255) pixels.set([255, 220, 120, 255], i);
  assert.equal(detectBlankBorders(pixels, width, height), null);
});

test("vertical reading and tall webtoon panels keep their top and bottom spacing", () => {
  for (const [width, height, preserve] of [
    [300, 400, true],
    [300, 1000, false],
  ] as const) {
    const { pixels } = scan(width, height, 24);
    const crop = detectBlankBorders(pixels, width, height, preserve);
    assert.ok(crop);
    assert.equal(crop.top, 0);
    assert.equal(crop.bottom, 0);
    assert.ok(crop.left > 0 && crop.right > 0);
  }
});
