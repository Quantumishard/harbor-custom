import assert from "node:assert/strict";
import test from "node:test";
import {
  mangaCompletionContext,
  finishedTitleStatus,
  reconcileTitleProgress,
} from "../src/lib/manga/title-completion";
import {
  listMangaProgress,
  listReadMangaChapters,
  recordMangaProgress,
  removeMangaProgress,
  setMangaTitleStatus,
  type MangaProgressEntry,
} from "../src/lib/manga-progress";
import type { MangaChapter } from "../src/lib/manga/model";

const chapter = (n: number, id = "source::ch" + n, language = "en"): MangaChapter => ({
  id,
  chapter: String(n),
  pages: 10,
  language,
});
const first = chapter(1),
  last = chapter(2);
const entry: MangaProgressEntry = {
  id: "source::m",
  title: "Fixture",
  chapterId: last.id,
  chapterNumber: "2",
  chapterLabel: "Chapter 2",
  page: 10,
  totalPages: 10,
  completed: true,
  updatedAt: 1,
};
test("only a known finished publication reaching the real final chapter becomes completed", () => {
  const list = [first, last, chapter(2, "alternate::ch2"), chapter(30, "other-language", "ja")];
  const context = mangaCompletionContext(list, "en", { status: "completed", lastChapter: "2" });
  assert.equal(finishedTitleStatus(first, context), undefined);
  assert.equal(finishedTitleStatus(last, context), "completed");
  assert.equal(
    finishedTitleStatus(last, mangaCompletionContext(list, "en", { status: "ongoing" })),
    "caught-up",
  );
  assert.equal(finishedTitleStatus(last, mangaCompletionContext(list, "en", {})), "caught-up");
  assert.equal(
    finishedTitleStatus(
      last,
      mangaCompletionContext(list, "en", { status: "completed", lastChapter: "3" }),
    ),
    "caught-up",
  );
  assert.equal(finishedTitleStatus(last, undefined), undefined);
});
test("legacy final-chapter records become completed or caught up without inventing a read", () => {
  assert.equal(
    reconcileTitleProgress(entry, [first, last], { status: "completed" })?.titleStatus,
    "completed",
  );
  assert.equal(
    reconcileTitleProgress(entry, [first, last], { status: "ongoing" })?.titleStatus,
    "caught-up",
  );
  assert.equal(
    reconcileTitleProgress({ ...entry, completed: false }, [first, last], { status: "completed" }),
    undefined,
  );
  assert.equal(
    reconcileTitleProgress(entry, [first, chapter(2, "different-edition")], {
      status: "completed",
    }),
    undefined,
  );
  assert.equal(
    reconcileTitleProgress(
      { ...entry, titleStatus: "completed", manualTitleStatus: true },
      [first, last, chapter(3)],
      { status: "ongoing" },
    ),
    undefined,
  );
  const next = reconcileTitleProgress(
    { ...entry, titleStatus: "caught-up" },
    [first, last, chapter(3)],
    { status: "ongoing" },
  );
  assert.equal(next?.chapterId, "source::ch3");
  assert.equal(next?.upNext, true);
  assert.equal(next?.completed, false);
  assert.equal(next?.titleStatus, undefined);
});
test("manual title status persists without marking chapters read, and reopening allows actual progress", () => {
  const pid = "manga-title-status-test";
  const previousStorage = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  const values = new Map<string, string>();
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: {
      get length() {
        return values.size;
      },
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => values.set(key, value),
      removeItem: (key: string) => values.delete(key),
      key: (index: number) => [...values.keys()][index] ?? null,
    },
  });
  const meta = { id: entry.id, title: entry.title };
  try {
    setMangaTitleStatus(pid, meta, "completed");
    assert.equal(listMangaProgress(pid)[0]?.titleStatus, "completed");
    assert.deepEqual(listReadMangaChapters(pid, entry.id), []);
    assert.equal(listMangaProgress(pid)[0]?.chapterId, "");
    recordMangaProgress(pid, { ...entry, chapterId: first.id, page: 2, completed: false });
    assert.equal(listMangaProgress(pid)[0]?.titleStatus, "completed");
    setMangaTitleStatus(pid, meta, "reading");
    assert.equal(listMangaProgress(pid)[0]?.titleStatus, "reading");
    assert.equal(listMangaProgress(pid)[0]?.page, 2);
    recordMangaProgress(pid, { ...entry, titleStatus: "completed" });
    assert.equal(listMangaProgress(pid)[0]?.titleStatus, "completed");
    recordMangaProgress(pid, { ...entry, page: 8, completed: false });
    assert.equal(listMangaProgress(pid)[0]?.titleStatus, "completed");
    assert.equal(listMangaProgress(pid)[0]?.page, 10);
    setMangaTitleStatus(pid, meta, "reading");
    assert.equal(listMangaProgress(pid)[0]?.completed, false);
    assert.equal(listMangaProgress(pid)[0]?.page, 1);
    assert.ok(listReadMangaChapters(pid, entry.id).includes(last.id));
  } finally {
    removeMangaProgress(pid);
    if (previousStorage) Object.defineProperty(globalThis, "localStorage", previousStorage);
    else Reflect.deleteProperty(globalThis, "localStorage");
  }
});
