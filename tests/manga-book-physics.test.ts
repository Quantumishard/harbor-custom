import assert from "node:assert/strict";
import test from "node:test";
import {
  mangaPaperOptions,
  paperReturnProgress,
  physicalBookTurn,
} from "../src/lib/manga/book-physics.ts";
import { readingDir } from "../src/views/mobile/manga-remote/gesture-math.ts";

test("manga paper has finer, more flexible geometry with a bounded mobile/long-book mesh", () => {
  const desktop = mangaPaperOptions(32, false, false);
  assert.ok(desktop.pageSegmentsW > 10);
  assert.ok(desktop.pageSegmentsH > 1);
  assert.ok(desktop.pageHardness < 2);
  assert.ok(desktop.pageFlipDuration > 0);
  const mobile = mangaPaperOptions(32, true, false);
  const long = mangaPaperOptions(200, false, false);
  assert.ok(
    mobile.pageSegmentsW * mobile.pageSegmentsH < desktop.pageSegmentsW * desktop.pageSegmentsH,
  );
  assert.equal(mobile.antialias, false);
  assert.equal(long.pageSegmentsW, mobile.pageSegmentsW);
  assert.equal(mangaPaperOptions(32, false, true).pageFlipDuration, 0);
});

test("released paper settles continuously and does not overshoot", () => {
  const samples = Array.from({ length: 101 }, (_, i) => paperReturnProgress(i / 100));
  assert.equal(paperReturnProgress(-1), 0);
  assert.equal(paperReturnProgress(2), 1);
  assert.equal(paperReturnProgress(0.5), 0.5);
  assert.ok(samples.every((value, i) => i === 0 || value >= samples[i - 1]));
  assert.ok(samples[1] < 0.001);
  assert.ok(1 - samples[99] < 0.001);
});

test("book swipe directions agree with logical next and previous in both reading directions", () => {
  for (const rtl of [false, true]) {
    for (const dx of [-100, 100]) {
      const logical = readingDir(dx, rtl);
      const physical = physicalBookTurn(logical, rtl);
      assert.equal(physical, dx < 0 ? "next" : "prev");
    }
    assert.equal(physicalBookTurn("next", rtl), rtl ? "prev" : "next");
  }
});
