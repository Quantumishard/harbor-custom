import assert from "node:assert/strict";
import test from "node:test";
import { act } from "./helpers/picker-dom.tsx";
import {
  keepsTheKeys,
  left,
  named,
  onTop,
  openWindow,
  press,
  settle,
} from "./helpers/window-keys.tsx";

const { AddSourceModal } = await import("@/components/add-source-modal");
const { AgeGateModal } = await import("@/components/age-gate-modal");
const { AnimeGenrePicker } = await import("@/components/anime-genre-picker");
const { EditFolderImagesModal } = await import("@/components/edit-folder-images-modal");
const { SourceFolderCard } = await import("@/components/source-folder-card");
const { inApp } = await import("./helpers/in-app.tsx");

globalThis.fetch = async () => Response.error();
const none = () => {};

test("the age check keeps the keys until Back closes it", () =>
  keepsTheKeys((close) => <AgeGateModal open onClose={close} onPass={none} />, /./));

test("the window for an own source keeps the keys and starts on the link", () =>
  keepsTheKeys((close) => <AddSourceModal isOpen onClose={close} onSave={none} />, /^https/));

test("the pictures of a folder keep the keys and start on the first field", () =>
  keepsTheKeys(
    (close) => <EditFolderImagesModal isOpen onClose={close} onSave={none} />,
    /^https/,
  ));

test("the anime genres keep the keys and start on the first genre", () =>
  keepsTheKeys(
    (close) => <AnimeGenrePicker initial={[]} onSave={none} onClose={close} />,
    /^(?!Close)/,
  ));

for (const [what, folder] of [
  [
    "Missing TMDB Key",
    { sources: [{ provider: "tmdb", tmdbSourceType: "DISCOVER", mediaType: "MOVIE", title: "A" }] },
  ],
  ["Addon not installed", { catalogSources: [{ addonId: "none", type: "movie", catalogId: "c" }] }],
] as const)
  test(`the note "${what}" of a folder keeps the keys and gives them back to the folder`, async () => {
    const view = await openWindow(() =>
      inApp(
        <SourceFolderCard sourceId="s" folder={{ id: "f", title: "Space", ...folder } as never} />,
      ),
    );
    try {
      const card = [...document.querySelectorAll("button")].find((b) => b.textContent === "Space")!;
      await act(() => card.focus());
      await press("Enter");
      await settle();
      assert.equal(onTop()?.getAttribute("aria-label"), what);
      assert.equal(named(), "OK");
      assert.ok(onTop()!.querySelector('button[aria-label="Close"]'), "the X has a name");
      for (const key of ["ArrowDown", "ArrowUp", "ArrowUp"]) {
        await press(key);
        assert.ok(onTop()!.contains(document.activeElement), `the keys are on "${named()}"`);
      }
      await press("Escape");
      assert.ok(!onTop());
      assert.equal(document.activeElement === card, true, `the keys are on "${named()}"`);
      assert.equal(left, 0);
    } finally {
      await view.unmount();
    }
  });
