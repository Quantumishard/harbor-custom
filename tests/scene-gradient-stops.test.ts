import assert from "node:assert/strict";
import test from "node:test";
import { addStops, clearOf } from "../src/lib/scene/css-gradient.ts";

test("a colour fades to its own see-through version, not to black", () => {
  for (const [color, clear] of [
    ["rgb(253, 239, 224)", "rgba(253, 239, 224, 0)"],
    ["rgba(253, 239, 224, 0.78)", "rgba(253, 239, 224, 0)"],
    ["oklab(0.92 0.008 0.022 / 0.88)", "oklab(0.92 0.008 0.022 / 0)"],
    ["color(srgb 0.9 0.8 0.7)", "color(srgb 0.9 0.8 0.7 / 0)"],
    ["#fdefe0", "#fdefe000"],
    ["#fff", "#fff0"],
    ["white", "transparent"],
  ])
    assert.equal(clearOf(color), clear);
});

test("a transparent stop between two colours fades to each of them", () => {
  const stops: [number, string][] = [];
  addStops({ addColorStop: (at, color) => void stops.push([at, color]) }, [
    { at: 0, color: "rgb(1, 2, 3)" },
    { at: 0.5, color: "rgba(0, 0, 0, 0)" },
    { at: 1, color: "rgb(7, 8, 9)" },
  ]);
  assert.deepEqual(stops, [
    [0, "rgb(1, 2, 3)"],
    [0.5, "rgba(1, 2, 3, 0)"],
    [0.5, "rgba(7, 8, 9, 0)"],
    [1, "rgb(7, 8, 9)"],
  ]);
});
