import assert from "node:assert/strict";
import test from "node:test";
import { evaluateModule, withDomPage } from "./helpers/module-dom.ts";

const nothing = () => null;

for (const words of ["Filter by name or title", "Filter berdasarkan nama atau judul"]) {
  test(`the field for a name is as wide as its own words: ${words}`, async () => {
    await withDomPage(async ({ document, render }) => {
      const { PeopleFilterBar } = evaluateModule("src/views/people/people-filter-bar.tsx", {
        "@/components/icons/search-icon": { Search: nothing },
        "@/components/dropdown": { Dropdown: nothing },
        "@/lib/i18n": {
          useT: () => (text: string) => (text === "Filter by name or title" ? words : text),
        },
      });
      const changes: string[] = [];
      await render(
        <PeopleFilterBar
          dept="Acting"
          countries={[]}
          query=""
          onQuery={(query: string) => changes.push(query)}
          resultCount={null}
        />,
      );
      const field = document.querySelector("input")!;
      assert.equal(field.placeholder, words);
      // The browser cannot size a field by its placeholder: unseen words beside it hold the room.
      const holder = field.parentElement!;
      const room = [...holder.children].find((el) => el !== field && el.textContent === words)!;
      assert.ok(room, "its words hold the room for it");
      assert.ok(room.classList.contains("invisible") && room.getAttribute("aria-hidden"));
      // A width of its own would push the words aside; it lies over them instead.
      assert.ok(field.classList.contains("absolute"));
    });
  });
}
