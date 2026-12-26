import assert from "node:assert/strict";
import test from "node:test";
import { readThroughPlan, markMangaReadThrough } from "../src/lib/manga/read-through";
import {
  listMangaProgress,
  listReadMangaChapters,
  recordMangaChaptersRead,
  recordMangaProgress,
  subscribeMangaProgress,
} from "../src/lib/manga-progress";
import type { MangaChapter } from "../src/lib/manga/model";

const chapter = (n: number, source = "a", language = "en", suffix = ""): MangaChapter => ({
  id: source + "::" + n + suffix,
  chapter: String(n),
  language,
  pages: 10,
});
const manga = { id: "a::m", title: "Fixture", sourceId: "a" };
const list = Array.from({ length: 301 }, (_, i) => chapter(i + 1));
const label = (c: MangaChapter) => c.chapter ?? "";
test("range is inclusive, independent of ordering, and excludes other sources and languages", () => {
  const target = chapter(200);
  const chapters = [
    ...list,
    chapter(199, "b"),
    chapter(198, "a", "ja", "-ja"),
    chapter(199, "a", "en", "-alt"),
  ].reverse();
  const result = readThroughPlan(chapters, target);
  assert.equal(result?.ids.length, 201);
  assert.ok(result?.ids.includes(target.id));
  assert.ok(result?.ids.includes("a::199-alt"));
  assert.ok(!result?.ids.includes("a::201"));
  assert.ok(!result?.ids.includes("b::199"));
  assert.ok(!result?.ids.includes("a::198-ja"));
  assert.equal(result?.next?.id, "a::201");
  assert.equal(readThroughPlan(list, chapter(400)), undefined);
});
test("bulk read history is persisted once and advances resume without regressing later progress", () => {
  const prior = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  const values = new Map<string, string>();
  let writes = 0,
    notices = 0;
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: {
      get length() {
        return values.size;
      },
      getItem: (k: string) => values.get(k) ?? null,
      setItem: (k: string, v: string) => {
        writes++;
        values.set(k, v);
      },
      removeItem: (k: string) => values.delete(k),
      key: (i: number) => [...values.keys()][i] ?? null,
    },
  });
  const unsubscribe = subscribeMangaProgress(() => notices++);
  try {
    assert.equal(
      recordMangaChaptersRead(
        "test",
        manga.id,
        list.slice(0, 100).map((c) => c.id),
      ),
      true,
    );
    assert.equal(writes, 1);
    assert.equal(notices, 1);
    assert.equal(markMangaReadThrough("test", manga, list, chapter(200), label), true);
    assert.equal(listReadMangaChapters("test", manga.id).length, 200);
    assert.equal(listMangaProgress("test")[0]?.chapterId, "a::201");
    assert.equal(listMangaProgress("test")[0]?.upNext, true);
    assert.deepEqual(listReadMangaChapters("other", manga.id), []);
    recordMangaProgress("test", {
      ...manga,
      chapterId: "a::250",
      chapterNumber: "250",
      chapterLabel: "250",
      page: 5,
      totalPages: 10,
      updatedAt: 1,
    });
    assert.equal(markMangaReadThrough("test", manga, list, chapter(220), label), true);
    assert.equal(listMangaProgress("test")[0]?.chapterId, "a::250");
    assert.equal(listMangaProgress("test")[0]?.page, 5);
    assert.equal(markMangaReadThrough("test", manga, list, chapter(301), label), true);
    assert.equal(listMangaProgress("test")[0]?.completed, true);
    assert.equal(listReadMangaChapters("test", manga.id).length, 301);
  } finally {
    unsubscribe();
    if (prior) Object.defineProperty(globalThis, "localStorage", prior);
    else Reflect.deleteProperty(globalThis, "localStorage");
  }
});
