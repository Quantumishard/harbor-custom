import assert from "node:assert/strict";
import test from "node:test";
import type { MangaChapter } from "../src/lib/manga/api.ts";
import type { MangaUpdatesInfo } from "../src/lib/manga/mangaupdates.ts";
import { coverageOf } from "../src/views/manga/anime-coverage.tsx";

const chapters = Array.from({ length: 271 }, (_, i) => ({
  id: `c${i + 1}`,
  chapter: String(i + 1),
})) as MangaChapter[];

const ending = (animeEnd: string, list = chapters) => {
  const coverage = coverageOf({ animeEnd } as MangaUpdatesInfo, list);
  return {
    end: coverage?.endChapter,
    read: coverage?.jumpIndex == null ? undefined : list[coverage.jumpIndex].chapter,
    label: coverage?.resumeLabel,
  };
};

test("a series with several seasons resumes after the latest one", () => {
  // Jujutsu Kaisen: the third season stops on page 14, so chapter 181 is only partly covered.
  assert.deepEqual(
    ending("Vol 8, Chap 63 (S1) / Vol 16, Chap 137 (S2) / Vol 21, Chap 181 Page 14 (S3)"),
    { end: 181, read: "181", label: "Chapter 181" },
  );
  assert.equal(ending("Vol 8, Chap 63 (S1) / Vol 16, Chap 137 (S2)").read, "138");
  assert.equal(ending("Vol 16, Chap 137 (S2) / Vol 8, Chap 63 (S1)").read, "138");
});

test("a single ending still resumes at the next chapter", () => {
  assert.equal(ending("Vol 8, Chap 63").read, "64");
  assert.equal(ending("Vol 8, Chapter 62-63").read, "64");
  assert.equal(ending("Vol 8, Chap 63 Part 2").read, "64");
  assert.equal(ending("Vol 8, Chap 63", chapters.slice(0, 63)).label, "Chapter 64");
  assert.equal(ending("Vol 8").label, undefined);
});
