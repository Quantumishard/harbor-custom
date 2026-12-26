import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import * as chosenParts from "../src/lib/chosen.ts";
import { evaluateModule, quietImports, withDomPage } from "./helpers/module-dom.ts";

const nothing = () => {};
/** A part of a page by its name, also one that the file keeps to itself. */
const part = (file: string, name: string) =>
  evaluateModule(
    file,
    quietImports({ "@/lib/chosen": chosenParts, "@/lib/i18n": { useT: () => (s: string) => s } }),
    `${readFileSync(file, "utf8")}\nexport { ${name} as Part };`,
  ).Part;

const alone: [string, string, string][] = [
  ["the tabs of My Library", "src/views/library/shared.tsx", "TabBtn"],
  ["the filters of My Library", "src/views/library/shared.tsx", "FilterPill"],
  ["the filters of Catalogs", "src/views/catalogs.tsx", "Chip"],
  ["the filters of the search", "src/components/search/empty-state.tsx", "FilterPill"],
  ["the filters of Manga", "src/views/manga/manga-browse.tsx", "FilterButton"],
  ["the leagues of Sports", "src/views/live/live-home/sports/sports-marquee.tsx", "LeagueChip"],
  ["the tabs of a playlist", "src/views/playlist-vod.tsx", "TabButton"],
];
for (const [what, file, name] of alone)
  test(`${what} say which one is chosen`, () =>
    withDomPage(async ({ document, render }) => {
      const Part = part(file, name);
      await render(
        <>
          <Part active onClick={nothing} label="One" count={0} />
          <Part active={false} onClick={nothing} label="Two" count={0} />
        </>,
      );
      const told = [...document.querySelectorAll("button")];
      assert.deepEqual(
        told.map((b) => b.getAttribute("aria-pressed")),
        ["true", "false"],
      );
      assert.deepEqual(
        told.map((b) => b.dataset.chosen),
        ["true", "false"],
      );
    }));

test("the tabs of a folder say which one is chosen", () =>
  withDomPage(async ({ document, render }) => {
    const pressed = () =>
      [...document.querySelectorAll("button")].map((b) => b.getAttribute("aria-pressed"));
    const Tabs = part("src/views/folder-hub.tsx", "FolderHubTabs");
    const options = ["a", "b", "c"].map((id) => ({ id, title: id }));
    await render(<Tabs active="b" options={options} onChange={nothing} />);
    assert.deepEqual(pressed(), ["false", "true", "false"]);
  }));
