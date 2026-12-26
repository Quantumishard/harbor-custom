import assert from "node:assert/strict";
import test from "node:test";
import type { CustomList, ListStore } from "@/lib/custom-lists";
import { act } from "./helpers/picker-dom.tsx";
import { keepsTheKeys, left, named, onTop, openWindow, press } from "./helpers/window-keys.tsx";

const { DayModal } = await import("@/views/calendar/day-modal");
const { CommunityShareModal } = await import("@/views/collections/community-share-modal");
const { CreateListModal } = await import("@/components/lists/create-list-modal");
const { ScanModeModal } = await import("@/views/library/local-tab/scan-mode-modal");
const { MangaMatchPicker } = await import("@/views/collections/manga-match-picker");
const { MediaLightbox } = await import("@/views/detail/media-lightbox");
const { ListSettingsMenu } = await import("@/views/library/list-detail/list-settings-menu");

const none = () => {};
const out = (id: string) => ({
  id,
  name: `Film ${id}`,
  type: "movie" as const,
  date: "2026-12-24",
  poster: null,
  overview: "",
  voteAverage: 0,
});

test("a day of the calendar keeps the keys and starts on its first release", () =>
  keepsTheKeys(
    (close) => (
      <DayModal
        dateISO="2026-12-24"
        items={[out("1"), out("2")] as never}
        onClose={close}
        onOpenItem={none}
        hideTypeTag
      />
    ),
    "Film 1",
  ));

test("sharing a collection keeps the keys until Back closes it", () =>
  keepsTheKeys((close) => <CommunityShareModal collectionId="c1" onClose={close} />, "Done"));

test("the search for a manga keeps the keys and starts on the field", () =>
  keepsTheKeys(
    (close) => <MangaMatchPicker name="Vinland Saga" onSelect={none} onClose={close} />,
    "Search your manga sources",
  ));

test("a picture in full keeps the keys, starts on the way to the next one, and Back closes it", async () => {
  const view = await openWindow((close) => (
    <MediaLightbox images={["a.jpg", "b.jpg"]} index={0} onClose={close} onDownload={none} />
  ));
  const shown = () => document.querySelector('[role="dialog"] img')?.getAttribute("src");
  try {
    const box = document.querySelector('[role="dialog"]')!;
    assert.ok(box?.getAttribute("aria-label"));
    assert.equal(named(), "Next");
    await press("Enter");
    assert.equal(shown(), "b.jpg");
    for (let i = 0; i < 6; i++) {
      await press("ArrowUp");
      assert.ok(box.contains(document.activeElement), `the keys are on "${named()}"`);
    }
    await press("Escape");
    assert.equal(view.times(), 1);
    assert.equal(left, 0);
    assert.equal(document.activeElement === view.opener, true);
  } finally {
    await view.unmount();
  }
});

const list = { id: "l1", name: "Rainy days", items: [] } as unknown as CustomList;

/** The page of a list, with the keys on the line `choice` of its small menu. */
async function onLine(choice: string) {
  const gone: string[] = [];
  const store = {
    storageKey: "test",
    readLists: () => [list],
    deleteListWithResult: (id: string) => (gone.push(id), { status: "changed" }),
  } as unknown as ListStore;
  const view = await openWindow(() => (
    <ListSettingsMenu list={list} store={store} onDeleted={none} />
  ));
  const settings = document.querySelector<HTMLElement>('[aria-label="List settings"]')!;
  await act(() => settings.focus());
  await press("Enter");
  for (let i = 0; i < 4 && named() !== choice; i++) await press("ArrowDown");
  assert.equal(named(), choice);
  return { ...view, gone, settings };
}

test("deleting a list asks first, and an Enter still held does not answer", async () => {
  const view = await onLine("Delete list");
  try {
    await press("Enter");
    assert.ok(onTop(), "it asks");
    assert.equal(named(), "Keep it");
    const held = new KeyboardEvent("keydown", {
      key: "Enter",
      repeat: true,
      bubbles: true,
      cancelable: true,
    });
    await act(() => document.activeElement!.dispatchEvent(held));
    assert.ok(onTop(), "it still asks");
    await press("Enter");
    assert.equal(onTop() === undefined, true);
    assert.deepEqual(view.gone, []);
    assert.equal(document.activeElement === view.settings, true, `the keys are on "${named()}"`);
  } finally {
    await view.unmount();
  }
});

test("a list can be deleted with the keys", async () => {
  const view = await onLine("Delete list");
  try {
    await press("Enter");
    for (let i = 0; i < 4 && named() !== "Delete"; i++) await press("ArrowDown");
    assert.equal(named(), "Delete");
    await press("Enter");
    assert.equal(onTop() === undefined, true);
    assert.deepEqual(view.gone, ["l1"]);
  } finally {
    await view.unmount();
  }
});

test("renaming a list starts in the name, and Back gives the keys to the button of the menu", async () => {
  const view = await onLine("Rename list");
  try {
    await press("Enter");
    const box = onTop()!;
    assert.ok(box);
    assert.equal((document.activeElement as HTMLInputElement).value, "Rainy days");
    await press("ArrowDown");
    assert.ok(box.contains(document.activeElement));
    await press("Escape");
    assert.equal(onTop() === undefined, true);
    assert.equal(left, 0);
    assert.equal(document.activeElement === view.settings, true, `the keys are on "${named()}"`);
  } finally {
    await view.unmount();
  }
});

test("the window for a new list keeps the keys and starts on its name", () =>
  keepsTheKeys((close) => <CreateListModal onClose={close} />, "Weekend watchlist"));

test("how to import a folder keeps the keys and starts on the first way", () =>
  keepsTheKeys(
    (close) => <ScanModeModal isOpen nfoCount={0} onPick={none} onClose={close} />,
    /^Match with TMDB/,
  ));
