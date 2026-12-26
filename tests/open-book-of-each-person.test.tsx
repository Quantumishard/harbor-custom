import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { cloneElement, useState, type ReactNode } from "react";
import { openHarbor } from "./helpers/harbor-page.tsx";
import { act } from "./helpers/picker-dom.tsx";
import { wholePage } from "./helpers/whole-page.tsx";
import { click, press, settle } from "./helpers/window-keys.tsx";

Object.assign(globalThis, { matchMedia: window.matchMedia });
window.HTMLElement.prototype.scrollBy ??= () => {};

const books = await import("@/lib/ebook/reader-state");
const { DEFAULT_PDF_VIEW } = await import("@/lib/ebook/pdf-view-settings");
const { listMangaProgress } = await import("@/lib/manga-progress");
const { PREFS_KEY } = await import("@/views/manga/manga-reader/reader-prefs");
const { useProfiles } = await import("@/lib/profiles");
const { EBookReader } = await import("@/views/ebook/ebook-reader");
const { MangaReader } = await import("@/views/manga/manga-reader");

let households = 0;

/** Anna and Ben live together, and Anna reads. */
async function annaReads(t: TestContext, reader: ReactNode, before = (_anna: string) => {}) {
  households += 1;
  const [anna, ben] = ["anna", "ben"].map((name) => `p-${name}-${households}`);
  let profiles!: ReturnType<typeof useProfiles>;
  function House() {
    profiles = useProfiles();
    return reader;
  }
  const { unmount } = await openHarbor(wholePage(<House />), () => {
    const person = { avatar: null, color: "#888888", createdAt: 1, kid: null, passwordHash: null };
    const people = [anna, ben].map((id) => ({
      ...person,
      id,
      name: id,
      isPrimary: id === anna,
      shareStremioWith: null,
    }));
    const settings = JSON.stringify({ profilePromptInterval: "never" });
    localStorage.setItem("harbor.settings", settings);
    localStorage.setItem("harbor.settings.shared", settings);
    localStorage.setItem(
      "harbor.profiles.v1",
      JSON.stringify({ profiles: people, activeId: anna }),
    );
    localStorage.setItem(PREFS_KEY, JSON.stringify({ mode: "paged", rtl: false }));
    before(anna!);
  });
  t.after(unmount);
  await settle(400);
  return {
    anna: anna!,
    ben: ben!,
    choosesBen: () => act(() => void profiles.selectProfile(ben!)),
  };
}

const lines = Array.from({ length: 9 }, (_, line) => `What is told in part ${line}.`);
const chapter = { id: "one", title: "One" };
const book = (
  <EBookReader
    bookId="book"
    bookTitle="A book"
    chapter={chapter}
    content={{ text: lines.join("\n\n") }}
    volumes={[{ volume: "", label: "", chapters: [chapter] }]}
    onSelectChapter={() => {}}
    pdfView={DEFAULT_PDF_VIEW}
    onPdfViewChange={() => {}}
    onClose={() => {}}
  />
);
const line = (person: string) => books.loadEBookProgress(person, "book", "one:harbor");

/** To the next line. */
async function turnsAPage() {
  const wheel = new window.WheelEvent("wheel", { deltaY: 40, bubbles: true, cancelable: true });
  const text = [...document.querySelectorAll("p")].find((p) => p.textContent?.includes("part 4"))!;
  await act(() => text.dispatchEvent(wheel));
  await settle(400);
}

test("a late chapter leaves the next reader's place alone", async (t) => {
  let finish!: () => void;
  function LoadingBook() {
    const [ready, setReady] = useState(false);
    finish = () => setReady(true);
    return cloneElement(book, { content: ready ? book.props.content : null });
  }
  const house = await annaReads(t, <LoadingBook />, (anna) => {
    const ben = anna.replace("anna", "ben");
    books.saveEBookProgress(anna, "book", "one:harbor", 6);
    books.saveEBookProgress(ben, "book", "one:harbor", 2);
    books.saveEBookResume(ben, "book", { chapterId: "two", chapterTitle: "Two" });
  });
  await house.choosesBen();
  await act(finish);
  await settle(400);
  assert.equal(books.loadEBookResume(house.ben, "book")?.chapterId, "two");
  assert.deepEqual([line(house.anna), line(house.ben)], [6, 2]);
  await turnsAPage();
  assert.deepEqual([line(house.anna), line(house.ben)], [6, 3]);
});

test("a book that stays open is the next one's from the page they turn", async (t) => {
  const house = await annaReads(t, book, (anna) =>
    books.saveEBookProgress(anna, "book", "one:harbor", 4),
  );
  assert.equal(line(house.anna), 4);
  assert.equal(books.loadEBookResume(house.anna, "book")?.chapterId, "one");
  await house.choosesBen();
  await settle(400);
  assert.equal(books.loadEBookResume(house.ben, "book"), null);
  assert.equal(line(house.ben), 0);
  await turnsAPage();
  assert.deepEqual([line(house.anna), line(house.ben)], [4, 5]);
});

for (const turns of [true, false])
  test(`a chapter somebody opens begins where they were in it, ${turns}`, async (t) => {
    const chapters = [chapter, { id: "two", title: "Two" }];
    let opens!: (chapter: number) => void;
    function Book() {
      const [at, setAt] = useState(0);
      opens = setAt;
      return cloneElement(book, {
        chapter: chapters[at],
        volumes: [{ volume: "", label: "", chapters }],
      });
    }
    const of = (person: string) => books.loadEBookProgress(person, "book", "two:harbor");
    const house = await annaReads(t, <Book />, (anna) => {
      books.saveEBookProgress(anna, "book", "one:harbor", 6);
      books.saveEBookProgress(anna.replace("anna", "ben"), "book", "two:harbor", 2);
    });
    await house.choosesBen();
    await settle(400);
    if (turns) await turnsAPage();
    await act(() => opens(1));
    await settle(400);
    await turnsAPage();
    assert.deepEqual([of(house.anna), of(house.ben)], [0, 3]);
    await act(() => opens(0));
    await settle(400);
    await turnsAPage();
    assert.deepEqual([line(house.anna), line(house.ben)], [6, turns ? 8 : 1]);
  });

for (const what of ["Bookmarks", "Notes and highlights"])
  test(`the ${what.toLowerCase()} in an open book are those of whoever is there`, async (t) => {
    const mark = { chapterId: "one", line: 2, title: "Marked by Anna", body: "", text: "" };
    const house = await annaReads(t, book, (anna) => {
      if (what === "Bookmarks")
        books.addEBookBookmark(anna, {
          ...mark,
          bookId: "book",
          chapterTitle: "",
          preview: "Marked by Anna",
        });
      else
        books.saveEBookAnnotation(anna, "book", {
          ...mark,
          ranges: [{ line: 2, start: 0, end: 4 }],
          color: "#ffee00",
          density: 1,
          tags: [],
          reference: false,
        });
    });
    const shown = () => document.body.textContent!.includes("Marked by Anna");
    await click(what);
    assert.equal(shown(), true);
    await house.choosesBen();
    await settle();
    assert.equal(shown(), false);
  });

const pages = ["1", "2", "3", "4", "5"].map((name) => ({ url: `https://pages.test/${name}.jpg` }));
const manga = (
  <MangaReader
    chapters={[{ id: "one", chapter: "1", language: "en", pages: 5 }] as never}
    index={0}
    manga={{ id: "manga", title: "A manga" }}
    pagesOverride={pages}
    onExit={() => {}}
    onChangeIndex={() => {}}
  />
);
const page = (person: string) => listMangaProgress(person)[0]?.page;

test("a manga that stays open is the next one's from the page they turn", async (t) => {
  const house = await annaReads(t, manga);
  await act(() => press("ArrowRight"));
  await settle(1000);
  assert.equal(page(house.anna), 2);
  // One more page, and somebody else is chosen before it was written down.
  await act(() => press("ArrowRight"));
  await house.choosesBen();
  await settle(1000);
  assert.deepEqual([page(house.anna), page(house.ben)], [3, undefined]);
  await act(() => press("ArrowRight"));
  await settle(1000);
  assert.deepEqual([page(house.anna), page(house.ben)], [3, 4]);
  await act(() => press("ArrowLeft"));
  await settle(1000);
  assert.deepEqual([page(house.anna), page(house.ben)], [3, 3]);
});

test("a page that is written down is not written again when somebody else is chosen", async (t) => {
  const house = await annaReads(t, manga);
  await act(() => press("ArrowRight"));
  await settle(1000);
  const before = listMangaProgress(house.anna);
  assert.equal(before[0]?.page, 2);
  await house.choosesBen();
  await settle(1000);
  assert.deepEqual(listMangaProgress(house.anna), before);
});
