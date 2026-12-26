import assert from "node:assert/strict";
import test from "node:test";
import { JSDOM } from "jsdom";
import { canvasPainter, readInk } from "../src/lib/boot-splash/ink.ts";

const element = {} as Element;
const styled =
  (color: string, opacity = "1") =>
  () => ({ color, opacity });

test("one color written two ways paints the same pixel", () => {
  // Chromium computes Tailwind's text-white/90 as oklab; the splash's ink is rgba.
  const paint = () => new Uint8ClampedArray([255, 255, 255, 230]);
  const rgba = readInk(element, styled("rgba(255, 255, 255, 0.9)"), paint);
  const oklab = readInk(element, styled("oklab(0.999994 0.0000455678 0.0000200868 / 0.9)"), paint);
  assert.equal(rgba.pixel, oklab.pixel);
  assert.notEqual(rgba.color, oklab.color);
  assert.equal(rgba.alpha, 230 / 255);
});

test("different colors paint different pixels", () => {
  const paint = (color: string) =>
    new Uint8ClampedArray(color === "red" ? [255, 0, 0, 255] : [0, 0, 255, 255]);
  assert.notEqual(
    readInk(element, styled("red"), paint).pixel,
    readInk(element, styled("blue"), paint).pixel,
  );
});

test("without a canvas the color's own text is compared, as a solid color", () => {
  for (const paint of [
    () => null,
    () => {
      throw new Error("no canvas");
    },
  ]) {
    const ink = readInk(element, styled("rgb(1, 2, 3)"), paint);
    assert.deepEqual(ink, {
      color: "rgb(1, 2, 3)",
      pixel: "rgb(1, 2, 3)",
      alpha: 1,
      opacity: 1,
      glow: "",
    });
  }
});

test("the element's own opacity is read, and junk counts as fully shown", () => {
  const paint = () => new Uint8ClampedArray([0, 0, 0, 255]);
  assert.equal(readInk(element, styled("black", "0.45"), paint).opacity, 0.45);
  assert.equal(readInk(element, styled("black", "0"), paint).opacity, 0);
  for (const junk of ["", "none", "2", "-1"]) {
    assert.equal(readInk(element, styled("black", junk), paint).opacity, 1, junk);
  }
});

test("a logo's filter is its glow, and none is no glow", () => {
  const paint = () => new Uint8ClampedArray([0, 0, 0, 255]);
  const glow = "drop-shadow(rgba(136, 192, 208, 0.36) 0px 0px 10px)";
  const filtered = (filter?: string) => () => ({ color: "black", opacity: "1", filter });
  assert.equal(readInk(element, filtered(glow), paint).glow, glow);
  for (const none of ["none", "", undefined]) {
    assert.equal(readInk(element, filtered(none), paint).glow, "", String(none));
  }
  // The glow is the element's own filter: a page without a canvas still has it.
  assert.equal(readInk(element, filtered(glow), () => null).glow, glow);
});

test("a page without a 2D canvas gets no painter result", () => {
  // jsdom has no canvas: the same answer as a webview that refuses one.
  const { document } = new JSDOM("<!doctype html>").window;
  assert.equal(canvasPainter(document)("rgb(1, 2, 3)"), null);
});

test("the painter reads back the pixel the canvas painted, starting from a clear one", () => {
  const calls: string[] = [];
  const context = {
    fillStyle: "",
    clearRect: () => void calls.push("clear"),
    fillRect: () => void calls.push(`fill ${context.fillStyle}`),
    getImageData: () => ({ data: new Uint8ClampedArray([1, 2, 3, 4]) }),
  };
  let made = 0;
  const document = {
    createElement: () => {
      made += 1;
      return { width: 0, height: 0, getContext: () => context };
    },
  } as unknown as Document;
  const paint = canvasPainter(document);
  assert.deepEqual([...paint("red")!], [1, 2, 3, 4]);
  assert.deepEqual([...paint("blue")!], [1, 2, 3, 4]);
  assert.deepEqual(calls, ["clear", "fill red", "clear", "fill blue"]);
  assert.equal(made, 1, "one canvas for every color");
});

test("a color the canvas cannot read is not painted with the color before it", () => {
  // A canvas keeps its old fillStyle when it is given a color it does not know.
  const known = new Set(["red", "#010203"]);
  let style = "#000000";
  const fills: string[] = [];
  const context = {
    get fillStyle() {
      return style;
    },
    set fillStyle(value: string) {
      if (known.has(value)) style = value;
    },
    clearRect: () => {},
    fillRect: () => void fills.push(style),
    getImageData: () => ({ data: new Uint8ClampedArray([255, 0, 0, 255]) }),
  };
  const document = {
    createElement: () => ({ width: 0, height: 0, getContext: () => context }),
  } as unknown as Document;
  const paint = canvasPainter(document);
  assert.ok(paint("red"));
  assert.equal(paint("color(some-future-space 1 0 0)"), null);
  assert.deepEqual(fills, ["red"], "nothing is painted for it");
  // So its text is compared instead, and it is not taken for the red before it.
  const ink = readInk(element, styled("color(some-future-space 1 0 0)"), paint);
  assert.equal(ink.pixel, "color(some-future-space 1 0 0)");
});
