import assert from "node:assert/strict";
import test from "node:test";
import { coverCrop, drawCover, posterPlacement } from "../src/lib/poster-scene-layout";

test("GPU covers use the same centered object-fit crop as the shared img", () => {
  assert.deepEqual(coverCrop(200, 300, 600, 300), { x: -200, y: 0, w: 600, h: 300 });
  assert.deepEqual(coverCrop(320, 180, 320, 480), { x: 0, y: -150, w: 320, h: 480 });
});

test("poster positions are relative to the scrolling band and honor both track edges", () => {
  const surface = { left: 20, top: -100, width: 800, height: 800 };
  const track = { left: 60, top: 50, width: 700, height: 400 };
  const card = { left: 65, top: 60, width: 200, height: 300 };
  assert.deepEqual(posterPlacement(card, surface, track), { x: 45, y: 160, w: 200, h: 300 });
  assert.equal(posterPlacement({ ...card, left: 50 }, surface, track), null);
  assert.equal(posterPlacement({ ...card, left: 561 }, surface, track), null);
  assert.equal(posterPlacement(card, { ...surface, top: 61 }, track), null);
  assert.equal(posterPlacement(card, { ...surface, height: 459 }, track), null);
  assert.equal(posterPlacement({ ...card, width: 0 }, surface, track), null);
});

test("WebGL cover artwork samples only the visible source and honors object-position", () => {
  let args: number[] = [];
  const c = {
    drawImage(_image: HTMLImageElement, ...values: number[]) {
      args = values;
    },
  } as unknown as CanvasRenderingContext2D;
  const image = { naturalWidth: 3360, naturalHeight: 800 } as HTMLImageElement;
  drawCover(c, image, 10, 15, 576, 324);
  assert.deepEqual(args.map(Math.round), [969, 0, 1422, 800, 10, 15, 576, 324]);
  drawCover(c, image, 0, 0, 400, 400, 1, 0);
  assert.deepEqual(args, [2560, 0, 800, 800, 0, 0, 400, 400]);
  drawCover(
    c,
    { naturalWidth: 300, naturalHeight: 600 } as HTMLImageElement,
    0,
    0,
    200,
    200,
    0.5,
    0.25,
  );
  assert.deepEqual(args, [0, 75, 300, 300, 0, 0, 200, 200]);
});

test("a fractional CSS origin keeps the image stationary during a native focus handoff", () => {
  let args: number[] = [];
  const c = {
    drawImage(_image: HTMLImageElement, ...values: number[]) {
      args = values;
    },
  } as unknown as CanvasRenderingContext2D;
  const image = { naturalWidth: 200, naturalHeight: 200 } as HTMLImageElement;
  const box = { left: 1570, top: 247.5, width: 137, height: 76.1875 };
  drawCover(c, image, 1, 1, 137, 76, 0.5, 0.5, box);
  // The image starts at 217 and the visible area at 248 in CSS pixels.
  assert.deepEqual(args.map(Math.round), [0, 45, 200, 111, 1, 1, 137, 76]);
  drawCover(c, image, 1, 1, 137, 76, 0.5, 0.5, { ...box, top: 247 });
  assert.deepEqual(args.map(Math.round), [0, 44, 200, 111, 1, 1, 137, 76]);
  drawCover(c, image, 1, 1, 137, 76, 0.5, 1, box);
  assert.deepEqual(args.map(Math.round), [0, 89, 200, 111, 1, 1, 137, 76]);
});
