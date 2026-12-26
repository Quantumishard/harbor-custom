import assert from "node:assert/strict";
import test from "node:test";
import { measureLogo, placeLogo, type LogoLook } from "../src/lib/logo-look.ts";

type Color = [r: number, g: number, b: number, a?: number];
const W = 80;
const H = 31;

/** A small picture: `at` says which color a point has, or nothing. */
function picture(at: (x: number, y: number) => Color | undefined): Uint8ClampedArray {
  const data = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const [r, g, b, a = 255] = at(x, y) ?? [0, 0, 0, 0];
      data.set([r, g, b, a], (y * W + x) * 4);
    }
  return data;
}
const look = (at: (x: number, y: number) => Color | undefined) => measureLogo(picture(at), W, H);
/** Letters, so there is clear room between them. */
const letters = (at: (x: number, y: number) => Color | undefined) =>
  look((x, y) => (y % 8 === 7 ? undefined : at(x, y)));
const plain = (...color: Color) => letters(() => color)?.repair;

test("the drawing is found inside the empty room around it", () => {
  const found = look((x, y) =>
    x >= 20 && x < 60 && y >= 10 && y < 20 ? [255, 255, 255] : undefined,
  );
  assert.deepEqual(
    [found?.left, found?.right, found?.top, found?.bottom],
    [20 / W, 60 / W, 10 / H, 20 / H],
  );
});

test("a soft shadow is no part of the drawing", () => {
  const found = look((x) => (x >= 40 ? [255, 255, 255] : [0, 0, 0, 60]));
  assert.equal(found?.left, 0.5);
  assert.equal(found?.repair, undefined);
});

test("a picture with nothing in it has no measure", () => {
  assert.equal(
    look(() => undefined),
    null,
  );
});

test("what can be read keeps its colors", () => {
  assert.equal(plain(255, 255, 255), undefined);
  assert.equal(plain(200, 0, 18), undefined, "a strong red, like Jaws");
  assert.equal(plain(0, 130, 60), undefined, "a green, like The Santa Clause");
  const outlined = letters((x) => (x % 5 < 2 ? [240, 240, 240] : [30, 28, 32]));
  assert.equal(outlined?.repair, undefined, "dark letters with a light line, like South Park");
});

test("a dark logo keeps its color and becomes lighter", () => {
  const lighter = (at: (x: number, y: number) => Color | undefined) => {
    const repair = letters(at)?.repair;
    assert.ok(typeof repair === "number" && repair > 1 && repair <= 2.6, String(repair));
  };
  lighter(() => [48, 78, 112]); // The Odyssey
  lighter(() => [138, 42, 44]); // Black Doves
  lighter((x) => (x % 5 < 2 ? [105, 4, 8] : [4, 4, 6])); // Death Note
});

test("a black logo has no color to make lighter and is drawn in white", () => {
  assert.equal(plain(0, 0, 0), "white");
  assert.equal(plain(24, 24, 24), "white");
});

test("a black logo with a spot of color gets a light edge", () => {
  const found = letters((x) => (x % 14 === 0 ? [250, 200, 0] : [3, 3, 4]));
  assert.equal(found?.repair, "edge");
});

const BOX = { width: 440, height: 124 };
const measured = (part: Partial<LogoLook>): LogoLook => ({
  width: 800,
  height: 310,
  left: 0.0125,
  right: 0.9875,
  top: 0.1,
  bottom: 0.9,
  ...part,
});

test("a logo that fits its place is drawn as before", () => {
  assert.equal(placeLogo(measured({}), BOX), null);
  assert.equal(placeLogo(measured({ left: 0, right: 1, top: 0, bottom: 1 }), BOX), null);
});

test("a logo in the middle of its picture begins at the edge, in the same size", () => {
  const place = placeLogo(measured({ left: 0.25, right: 0.75 }), BOX);
  assert.deepEqual(place, { scale: 1, shift: -0.25 });
});

test("a flat logo grows to half the height, but never wider than its place", () => {
  // 312 x 25 in a place of 440 x 124: 440 wide is all there is.
  const flat = placeLogo(measured({ top: 0.45, bottom: 0.53 }), BOX);
  assert.ok(flat);
  assert.ok(Math.abs(312 * flat.scale - 440) < 0.01);
  const less = placeLogo(measured({ left: 0.2, right: 0.6, top: 0.4, bottom: 0.6 }), BOX);
  assert.ok(less);
  assert.ok(Math.abs(24.8 * less.scale - 124 * 0.48) < 0.01);
});

test("a dark logo with a background of its own is left alone, one of black letters is not", () => {
  const word = (x: number, y: number) => y === 15 && x > 30 && x < 40;
  assert.equal(look((x, y) => (word(x, y) ? [240, 240, 240] : [0, 0, 0]))?.repair, undefined);
  const wide = (x: number, y: number) => y > 10 && y < 14 && x > 5 && x < 75;
  assert.equal(look((x, y) => (wide(x, y) ? [240, 240, 240] : [0, 0, 0]))?.repair, undefined);
  const touchesAllSides = (x: number, y: number) => x % 9 !== 4 || y === 0 || y === H - 1;
  assert.equal(look((x, y) => (touchesAllSides(x, y) ? [0, 0, 0] : undefined))?.repair, "white");
});
