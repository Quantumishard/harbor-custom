import assert from "node:assert/strict";
import test from "node:test";
import { act } from "./helpers/picker-dom.tsx";
import { keepsTheKeys, left, named, onTop, openWindow, press } from "./helpers/window-keys.tsx";

const none = () => {};
globalThis.fetch = () => new Promise(() => {});
window.HTMLDialogElement.prototype.showModal = function () {
  this.open = true;
  this.querySelector<HTMLElement>("button:not(.hidden):enabled")?.focus();
};

const { ProfilesProvider } = await import("@/lib/profiles");
const { BookmarksPanel, BookmarkPagePicker } =
  await import("@/views/manga/manga-reader/reader-bookmarks");
const { ReaderMatchPicker } = await import("@/views/manga/manga-reader/reader-match-picker");
const { LocalFolderTutorial } = await import("@/views/manga/manga-sources-panel/local-tutorial");
const { CleanupConfirmation, Preview } = await import("@/views/manga/manga-individual-pages");

test("the help for a folder of manga keeps the keys and starts on choosing one", () =>
  keepsTheKeys(
    (close) => <LocalFolderTutorial onChoose={none} onClose={close} />,
    "Choose folder",
  ));

test("finding the match of a manga keeps the keys and starts on the field", () =>
  keepsTheKeys(
    (close) => <ReaderMatchPicker title="Saga" pid="p" trackers={["anilist"]} onClose={close} />,
    /^Search title/,
  ));

test("a click beside that window closes it, a click in it does not", async () => {
  const view = await openWindow((close) => (
    <ReaderMatchPicker title="Saga" pid="p" trackers={["anilist"]} onClose={close} />
  ));
  try {
    await act(() => onTop()!.click());
    assert.equal(view.times(), 0);
    await act(() => onTop()!.parentElement!.click());
    assert.equal(view.times(), 1);
  } finally {
    await view.unmount();
  }
});

const mark = { mangaId: "m", chapterId: "c", chapterLabel: "Chapter 1", page: 3 } as never;
const marks = (close: () => void) => (
  <ProfilesProvider>
    <BookmarksPanel
      mangaId="m"
      current={mark}
      canPick={false}
      onPickPage={none}
      onJump={none}
      onClose={close}
    />
  </ProfilesProvider>
);

test("the bookmarks keep the keys and start on adding one", () =>
  keepsTheKeys(marks, "Bookmark this page"));

test("Back ends the new name of a bookmark first, then closes the bookmarks", async () => {
  const view = await openWindow(marks);
  try {
    const box = onTop()!;
    await press("Enter");
    const names = [...box.querySelectorAll("button")].map((b) => b.getAttribute("aria-label"));
    assert.match(names.at(-2) ?? "", /^Rename ./);
    assert.match(names.at(-1) ?? "", /^Delete ./);
    const pencil = [...box.querySelectorAll("button")].at(-2)!;
    await act(() => pencil.click());
    assert.ok(box.querySelector("input"));
    await press("Escape");
    assert.equal(box.querySelector("input") === null, true);
    assert.equal(view.times(), 0);
    await press("Escape");
    assert.equal(view.times(), 1);
    assert.equal(left, 0);
  } finally {
    await view.unmount();
  }
});

test("choosing the page to mark starts on a page, and Back goes back without a mark", async () => {
  const picked: number[] = [];
  const view = await openWindow((close) => (
    // The open reader keeps the arrows for turning pages.
    <div data-reader-keyboard-active="true">
      <BookmarkPagePicker pages={[4, 5]} onPick={(p) => picked.push(p)} onCancel={close} />
    </div>
  ));
  try {
    const box = document.querySelector('[role="dialog"]')!;
    assert.ok(box?.getAttribute("aria-label"));
    assert.equal(named(), "Page 4");
    await press("ArrowDown");
    assert.equal(named(), "Page 5");
    await press("Enter");
    assert.deepEqual(picked, [5]);
    await press("Escape");
    assert.equal(view.times(), 1);
    assert.equal(document.activeElement === view.opener, true);
  } finally {
    await view.unmount();
  }
});

const page = (n: number) => ({ path: `/m/${n}.png`, name: `${n}.png`, imageUrl: "", page: n });
const group = { path: "/m", title: "Saga", pages: [page(1), page(2)] } as never;

test("cleaning up originals starts on Cancel, and Back closes the question", () =>
  keepsTheKeys(
    (close) => (
      <CleanupConfirmation
        targets={[{ group, pages: [] }] as never}
        onComplete={none}
        onClose={close}
      />
    ),
    "Cancel",
  ));

test("a saved page turns with left and right, and up and down reach its buttons", async () => {
  const turned: number[] = [];
  let deleted = 0;
  const view = await openWindow((close) => (
    <Preview
      selection={{ group, page: page(1) } as never}
      onNavigate={(by) => turned.push(by)}
      onReveal={none}
      onDelete={async () => void deleted++}
      onClose={close}
    />
  ));
  try {
    const box = onTop()!;
    assert.ok(box);
    await press("ArrowRight");
    await press("ArrowLeft");
    assert.deepEqual(turned, [1, -1]);
    for (let i = 0; i < 9 && named() !== "Delete page"; i++) await press("ArrowDown");
    assert.equal(named(), "Delete page");
    await press("Enter");
    assert.equal(named(), "Cancel");
    await press("Escape");
    assert.equal(view.times(), 0, "only the question is gone");
    assert.equal(named(), "Delete page");
    assert.equal(deleted, 0);
    await press("Escape");
    assert.equal(view.times(), 1);
    assert.equal(left, 0);
    assert.equal(document.activeElement === view.opener, true);
  } finally {
    await view.unmount();
  }
});
