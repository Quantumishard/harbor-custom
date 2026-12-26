import assert from "node:assert/strict";
import test from "node:test";
import { preserveBestTone } from "../src/lib/manga/upscale/tone-preservation.ts";

function gray(width: number, height: number, value: (x: number, y: number) => number) {
  const pixels = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      pixels[i] = pixels[i + 1] = pixels[i + 2] = value(x, y);
      pixels[i + 3] = 255;
    }
  return pixels;
}

test("Best tone correction restores flat midtones in either direction", () => {
  for (const [original, altered] of [
    [64, 85],
    [128, 157],
    [192, 212],
    [128, 110],
  ]) {
    const source = gray(32, 32, () => original);
    const result = gray(64, 64, () => altered);
    preserveBestTone(source, result, 32, 32);
    assert.deepEqual(
      result,
      gray(64, 64, () => original),
    );
  }
});

test("Best tone correction retains fine restored detail rather than copying source pixels", () => {
  const source = gray(32, 32, () => 128);
  const enhanced = gray(64, 64, (x) => (x % 2 ? 167 : 147));
  preserveBestTone(source, enhanced, 32, 32);
  assert.deepEqual(
    enhanced,
    gray(64, 64, (x) => (x % 2 ? 138 : 118)),
  );
});

test("black ink and white paper remain at their endpoints", () => {
  const source = gray(32, 32, () => 120);
  const enhanced = gray(64, 64, (x) => (x % 16 === 0 ? 0 : x % 16 === 1 ? 255 : 150));
  preserveBestTone(source, enhanced, 32, 32);
  for (let y = 0; y < 64; y++) {
    assert.equal(enhanced[y * 64 * 4], 0);
    assert.equal(enhanced[(y * 64 + 1) * 4], 255);
  }
});

test("unchanged tones and alpha stay unchanged, including odd and small tile sizes", () => {
  const source = gray(7, 3, () => 90);
  const enhanced = gray(14, 6, () => 90);
  enhanced[3] = 127;
  const before = enhanced.slice();
  preserveBestTone(source, enhanced, 7, 3);
  assert.deepEqual(enhanced, before);
});

test("local tone correction does not darken an already accurate adjacent region", () => {
  const source = gray(96, 32, (x) => (x < 48 ? 64 : 192));
  const enhanced = gray(192, 64, (x) => (x < 96 ? 85 : 192));
  preserveBestTone(source, enhanced, 96, 32);
  assert.equal(enhanced[(32 * 192 + 32) * 4], 64);
  assert.equal(enhanced[(32 * 192 + 160) * 4], 192);
});
