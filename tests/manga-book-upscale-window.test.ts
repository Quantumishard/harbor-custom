import assert from "node:assert/strict";
import test from "node:test";
import { bookUpscaleWindow } from "../src/views/manga/manga-reader/book-upscale-window.ts";
test("book upscale window prioritizes current spread, then four upcoming source pages and two behind", () => {
  assert.deepEqual(bookUpscaleWindow([1, 0], 20), [0, 1, 2, 3, 4, 5]);
  assert.deepEqual(bookUpscaleWindow([3, 2], 20), [2, 3, 4, 5, 6, 7, 1, 0]);
  assert.deepEqual(bookUpscaleWindow([5, 4], 20), [4, 5, 6, 7, 8, 9, 3, 2]);
  assert.deepEqual(bookUpscaleWindow([19], 20), [19, 18, 17]);
  assert.deepEqual(bookUpscaleWindow([2, 2], 3), [2, 1, 0]);
  assert.deepEqual(bookUpscaleWindow([-1, 100], 20), []);
});
