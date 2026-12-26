// @ts-expect-error Node test types are outside the browser tsconfig.
import assert from "node:assert/strict";
// @ts-expect-error Node test types are intentionally outside the browser-only tsconfig.
import test from "node:test";
import { meaningfulChapterTitle } from "../src/lib/manga/chapter-name.ts";

test("label-only chapter names are ignored", () => {
  for (const raw of [
    "Vol.01 Ch.000",
    "Vol.01 Ch.011",
    "Episode 1",
    "Episode 01",
    "Episode 1.5",
    "Ep. 1",
    "Ep.1",
    "EP1",
    "Ep 1",
    "E1",
    "Ep.",
    "Episode",
    "Chapter 1",
    "Chapter 210",
    "Ch. 210",
    "Vol.01 Ch.01",
    "Vol.1 Ch.1",
    "Vol.1 Ch.2",
    "Vol. 1 Chapter 5.5",
    "#210",
    "# 1",
    "# 12",
    "210",
    "210.5",
    "Oneshot",
    "One-Shot",
    "Chapter",
    "Chapter 6 - 6th...",
    "Chapter 10 - 10th...",
    "",
    null,
    undefined,
  ]) {
    assert.equal(meaningfulChapterTitle(raw), undefined, `should ignore ${String(raw)}`);
  }
});

test("chapter names with real words keep their numbers and labels intact", () => {
  assert.equal(meaningfulChapterTitle("The Promise"), "The Promise");
  assert.equal(meaningfulChapterTitle("Chapter 210: The Promise"), "The Promise");
  assert.equal(meaningfulChapterTitle("Ch.210 - The Promise"), "The Promise");
  assert.equal(meaningfulChapterTitle("Vol.01 Ch.001 - Welcome to Morioh"), "Welcome to Morioh");
  assert.equal(meaningfulChapterTitle("Vol.1 Ch.2 - Soft & Wet Part 1"), "Soft & Wet Part 1");
  assert.equal(meaningfulChapterTitle("Chapter 2: Soft & Wet Part 1"), "Soft & Wet Part 1");
  assert.equal(meaningfulChapterTitle("Episode 0 - Prologue"), "Prologue");
  assert.equal(meaningfulChapterTitle("Ep. 1 - The Promise"), "The Promise");
  assert.equal(meaningfulChapterTitle("Ep.1: The Promise"), "The Promise");
  assert.equal(meaningfulChapterTitle("Vol.3 Ch.11 - Family Tree"), "Family Tree");
  assert.equal(meaningfulChapterTitle("Vol.1 Ch.2 - Soft & Wet, Parte 1"), "Soft & Wet, Parte 1");
  assert.equal(meaningfulChapterTitle("Vol.1 Ch.2 - Soft & Wet (1)"), "Soft & Wet (1)");
  assert.equal(meaningfulChapterTitle("Vol.1 Ch.2 - Who am I ?"), "Who am I?");
  assert.equal(meaningfulChapterTitle("Vol.1 Ch.1 - Момо Хото..."), "Момо Хото...");
  assert.equal(meaningfulChapterTitle("Chapter 1 - 1st Punch:◆One..."), "1st Punch: One...");
  assert.equal(meaningfulChapterTitle("210 - The Promise"), "The Promise");
  assert.equal(meaningfulChapterTitle("# 1 - Prologue"), "Prologue");
  assert.equal(meaningfulChapterTitle("Extra"), "Extra");
});

test("a chapter name matching the manga title is ignored", () => {
  assert.equal(meaningfulChapterTitle("Mercenary Enrollment", "Mercenary Enrollment"), undefined);
  assert.equal(meaningfulChapterTitle("Chapter 1", "Mercenary Enrollment"), undefined);
  assert.equal(
    meaningfulChapterTitle("Mercenary Enrollment (Color)", "Mercenary Enrollment"),
    undefined,
  );
});
