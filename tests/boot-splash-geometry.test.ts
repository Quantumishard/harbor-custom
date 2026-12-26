import assert from "node:assert/strict";
import test from "node:test";
import { fitViewBox, flipFor, type Box } from "../src/lib/boot-splash/geometry.ts";

const near = (actual: number, expected: number, what: string, tolerance = 0.01) =>
  assert.ok(Math.abs(actual - expected) <= tolerance, `${what}: ${actual} != ${expected}`);

// A CSS `translate(tx, ty) scale(s)` with its transform-origin at `origin`.
function apply(
  origin: { x: number; y: number },
  t: { tx: number; ty: number; scale: number },
  p: { x: number; y: number },
) {
  return {
    x: origin.x + t.tx + t.scale * (p.x - origin.x),
    y: origin.y + t.ty + t.scale * (p.y - origin.y),
  };
}

function assertLands(origin: { x: number; y: number }, from: Box, to: Box) {
  const t = flipFor(origin, from, to);
  near(t.scale, to.width / from.width, "scale", 1e-9);
  const topLeft = apply(origin, t, { x: from.x, y: from.y });
  const bottomRight = apply(origin, t, { x: from.x + from.width, y: from.y + from.height });
  near(topLeft.x, to.x, "left");
  near(topLeft.y, to.y, "top");
  near(bottomRight.x, to.x + to.width, "right");
  near(bottomRight.y, to.y + to.height, "bottom");
}

test("fits the mark's viewBox centered", () => {
  const drawn = fitViewBox({ x: 0, y: 0, width: 40, height: 40 }, 700, 642.88);
  near(drawn.x, 0, "x");
  near(drawn.y, 1.63, "y");
  near(drawn.width, 40, "width");
  near(drawn.height, 36.74, "height");
});

test("fits a wide viewBox in a tall box centered across", () => {
  const drawn = fitViewBox({ x: 10, y: 20, width: 40, height: 100 }, 200, 100);
  near(drawn.x, 10, "x");
  near(drawn.width, 40, "width");
  near(drawn.height, 20, "height");
  near(drawn.y, 60, "y");
});

test("maps a splash mark onto the sidebar mark", () => {
  const from = { x: 912, y: 492, width: 96, height: 96 };
  assertLands({ x: from.x, y: from.y }, from, { x: 28, y: 20, width: 40, height: 40 });
});

test("works right to left", () => {
  const from = { x: 912, y: 492, width: 96, height: 96 };
  assertLands({ x: from.x, y: from.y }, from, { x: 1852, y: 20, width: 40, height: 40 });
});

test("origin inside a larger box", () => {
  const from = { x: 150, y: 130, width: 96, height: 96 };
  assertLands({ x: 100, y: 100 }, from, { x: 28, y: 20, width: 40, height: 40 });
});

test("a word box keeps its aspect on the way down", () => {
  const from = { x: 1012.8, y: 487.2, width: 271.2, height: 105.6 };
  assertLands({ x: 912, y: 487.2 }, from, { x: 72, y: 18, width: 113, height: 44 });
});
