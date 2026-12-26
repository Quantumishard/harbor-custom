import assert from "node:assert/strict";
import test from "node:test";
import { act } from "./helpers/picker-dom.tsx";
import { openWindow } from "./helpers/window-keys.tsx";
import { kawaiiCss } from "../src/lib/theme-kawaii";

const { KidsPlayZone } = await import("@/views/kids/play/play-zone");
const { KidsLearnZone } = await import("@/views/kids/learn/learn-zone");
const { BookmarkPagePicker } = await import("@/views/manga/manga-reader/reader-bookmarks");
const { inApp } = await import("./helpers/in-app.tsx");

const none = () => {};
const PAPER_INK = "rgb(122, 92, 79)";

for (const [what, page] of [
  ["the play zone", <KidsPlayZone onClose={none} />],
  ["the learn lagoon", <KidsLearnZone onClose={none} />],
  ["the page picker of a manga", <BookmarkPagePicker pages={[4]} onPick={none} onCancel={none} />],
] as const)
  test(`Kawaii leaves the white words of ${what} white`, async () => {
    const style = document.head.appendChild(document.createElement("style"));
    style.textContent = kawaiiCss;
    const view = await openWindow(() => inApp(page));
    try {
      await act(() => {});
      const words = [...document.querySelectorAll('[role="dialog"] .text-white')].filter(
        (e) => !/bg-/.test(e.getAttribute("class")!),
      );
      assert.ok(words.length > 0);
      assert.equal(words.filter((e) => getComputedStyle(e).color === PAPER_INK).length, 0);
    } finally {
      await view.unmount();
      style.remove();
    }
  });
