import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { evaluateModule, quietImports, withDomPage } from "./helpers/module-dom.ts";

const mocks = quietImports({
  "react-dom": { createPortal: (children: React.ReactNode) => children },
  "@/lib/i18n": { useT: () => (text: string) => text },
  "@/lib/providers/anime-detail": {
    franchiseTags: (all: unknown[]) => all.map((_, i) => ({ kind: "season", short: `S${i + 1}` })),
    isFranchiseExtra: () => false,
  },
});
const { SeasonArcPicker } = evaluateModule(
  "src/views/detail/series-episodes/season-arc-picker.tsx",
  mocks,
);
const { TvdbOrderPanel } = evaluateModule(
  "src/views/detail/series-episodes/tvdb-order-panel.tsx",
  mocks,
);
const { AnimeSeasonPicker } = evaluateModule(
  "src/views/detail/anime-episodes/anime-season-picker.tsx",
  mocks,
);
const episodes = "src/views/detail/cinemeta-episodes.tsx";
const { SeasonDropdown } = evaluateModule(
  episodes,
  mocks,
  `${readFileSync(episodes, "utf8")}\nexport { SeasonDropdown };`,
);

const nothing = () => {};
const numbers = Array.from({ length: 20 }, (_, i) => i + 1);
const items = numbers.map((n) => ({ key: `${n}`, name: `Season ${n}`, count: 10 }));
const franchise = numbers.map((n) => ({ meta: { id: `${n}`, name: `Part ${n}` } }));

const lists = {
  "seasons and arcs": (
    <SeasonArcPicker
      items={items}
      activeKey="1"
      onSelect={nothing}
      mode="seasons"
      onModeChange={nothing}
    />
  ),
  "the seasons of an anime": (
    <AnimeSeasonPicker franchise={franchise} activeEntryId="1" onSelectEntry={nothing} />
  ),
  "the seasons an addon gives": (
    <SeasonDropdown seasons={numbers} items={items} active={1} onChange={nothing} />
  ),
  "the seasons in another order": (
    <TvdbOrderPanel
      items={items}
      activeKey="1"
      onSelect={nothing}
      orderTypes={[
        { value: "aired", label: "Aired" },
        { value: "dvd", label: "DVD" },
      ]}
      activeType="aired"
      onSelectType={nothing}
    />
  ),
};

for (const [name, list] of Object.entries(lists))
  for (const height of [800, 667, 400])
    test(`the list of ${name} ends in a window ${height} high, head and frame included`, () =>
      withDomPage(async ({ document, window, act, render }) => {
        Object.assign(window, { innerWidth: 1067, innerHeight: height });
        await render(list);
        const button = document.querySelector("button")!;
        for (const part of [0.1, 0.45, 0.6, 0.9]) {
          const top = Math.round((height - 40) * part);
          button.getBoundingClientRect = () =>
            ({ left: 700, right: 900, width: 200, top, bottom: top + 40, height: 40 }) as DOMRect;
          await act(() => button.click());
          const box = document.querySelector<HTMLElement>("#root .fixed")!;
          const at = (edge: string) => (edge ? Number.parseFloat(edge) : 0);
          // The whole box has to know how high it may be, not only the list in it.
          const most = at(box.style.maxHeight);
          assert.ok(most > 0, "the box may be as high as it likes");
          const end = at(box.style.top) + at(box.style.bottom) + most;
          assert.ok(end <= height - 8, `it ends ${end - height} from the edge, button at ${top}`);
          assert.match(box.className, /(^| )flex( |$).*(^| )flex-col( |$)/);
          assert.ok(box.querySelector(".min-h-0.overflow-y-auto"), "the list gives way");
          await act(() => button.click());
        }
      }));
