import assert from "node:assert/strict";
import test from "node:test";
import * as React from "react";
import { createPortal } from "react-dom";
import { evaluateModule, withDomPage } from "./helpers/module-dom.ts";

const part = (name: string) => () => <div data-part={name} />;
const noop = () => {};

const PEOPLE = [1, 2, 3].map((rank) => ({ id: rank, name: `Person ${rank}`, rank, score: 100 }));

// What the page hands to its filters and tabs, and the list as it stands at the moment.
let filters: Record<string, (value: string | null) => void> = {};
let tabs: Record<string, (value: string) => void> = {};
let clearFilters = noop;
let answer: (list: { status: string; people: typeof PEOPLE }) => void = noop;

const { PeopleView } = evaluateModule("src/views/people.tsx", {
  "@/components/back-to-top": { BackToTop: part("back to top") },
  "@/lib/i18n": { useT: () => (text: string) => text },
  "@/lib/session-state": {
    useSessionState: (_key: string, first: unknown) => React.useState(first),
  },
  "@/lib/view": {
    useScrollMemory: noop,
    useView: () => ({ openPerson: noop, openMeta: noop, openSettings: noop, topKind: "people" }),
  },
  "@/lib/harbor-rank": { fetchRankManifest: async () => null },
  "@/lib/people-rankings": {
    isHarborExplanation: () => true,
    // As in the app: a new ranking or department empties the list first and fills it later.
    usePeopleRankings: ({ source, dept }: { source: string; dept: string }) => {
      const [list, setList] = React.useState({ status: "ready", people: PEOPLE });
      const first = React.useRef(true);
      React.useEffect(() => {
        answer = setList;
        if (!first.current) setList({ status: "loading", people: [] });
        first.current = false;
      }, [source, dept]);
      return list;
    },
  },
  "./people/born-today": { BornToday: part("born today") },
  "./people/people-source-switch": {
    PeopleSourceSwitch: (props: typeof tabs) => {
      tabs = props;
      return <div data-part="tabs" />;
    },
  },
  "./people/people-filter-bar": {
    PeopleFilterBar: (props: typeof filters) => {
      filters = props;
      return <div data-part="filters">{createPortal(<div data-part="menu" />, document.body)}</div>;
    },
  },
  "./people/people-rank-list": {
    PeopleRankList: (props: { onClearFilters: () => void }) => {
      clearFilters = props.onClearFilters;
      return <div data-part="list" />;
    },
  },
  "./people/people-hero": {
    PeopleHero: part("picture"),
    PeopleHeroSkeleton: part("place of the picture"),
  },
  "./people/people-tier-band": { PeopleJumpIndex: part("jumps"), presentBands: () => [] },
  "./people/use-tabs-place": evaluateModule("src/views/people/use-tabs-place.ts", {}),
  "./people/how-harbor-rank-works": { HowHarborRankWorks: part("explanation") },
});

test("the filter line stays inside the list it filters, off the picture and the tabs", async () => {
  await withDomPage(async ({ document, render }) => {
    await render(<PeopleView init={null} />);
    const at = (name: string) => document.querySelector(`[data-part="${name}"]`);
    // A sticky line can stand anywhere inside its parent, and nowhere outside of it.
    const reach = at("filters")!.closest(".sticky")!.parentElement!;
    assert.ok(reach.contains(at("list")), "it follows the list");
    for (const name of ["picture", "tabs", "jumps", "born today"]) {
      assert.ok(at(name), `the page draws its ${name}`);
      assert.ok(!reach.contains(at(name)), `it can stand on the ${name}`);
    }
  });
});

test("the filter line has its own ground before the first scroll as well", async () => {
  await withDomPage(async ({ document, window, render, act }) => {
    await render(<PeopleView init={null} />);
    const page = document.querySelector("main")!;
    const ground = () => document.querySelector('[data-part="filters"]')!.parentElement!.className;
    const atRest = ground();
    page.scrollTop = 400;
    await act(() => void page.dispatchEvent(new window.Event("scroll")));
    assert.equal(atRest, ground(), "rows lie behind the line from the start, not only later");
  });
});

/** Opens the page with the tabs 750px down, or 200px while there is no large picture over them. */
async function scrolledPage(
  scrollTop: number,
  run: (
    tabsTop: () => number,
    act: (step: () => void) => Promise<void>,
    page: HTMLElement,
  ) => Promise<void>,
) {
  await withDomPage(async ({ document, window, render, act }) => {
    await render(<PeopleView init={null} />);
    const page = document.querySelector("main")!;
    const at = (name: string) => document.querySelector(`[data-part="${name}"]`);
    const tabsTop = () => (at("picture") ? 750 : 200) - page.scrollTop;
    window.HTMLElement.prototype.getBoundingClientRect = function (this: HTMLElement) {
      const top = this !== page && this.contains(at("tabs")) ? tabsTop() : 0;
      return { top } as DOMRect;
    };
    page.scrollTo = (({ top }: ScrollToOptions) => void (page.scrollTop = top!)) as never;
    page.scrollTop = scrollTop;
    await run(tabsTop, act, page);
  });
}

test("a filter chosen far down brings the tabs back into view, not the top of the page", async () => {
  await scrolledPage(3000, async (tabsTop, act) => {
    await act(() => filters.onDept("Directing"));
    assert.equal(tabsTop(), 80, "right under the search bar, while the new list loads");
    await act(() => answer({ status: "ready", people: [...PEOPLE] }));
    assert.equal(tabsTop(), 80, "and when it is there, with its large picture");
  });
});

for (const [what, choose] of [
  ["genre", () => filters.onGenre("Comedy")],
  ["country", () => filters.onCountry("SE")],
  ["ranking", () => tabs.onSource("trending")],
] as const) {
  test(`choosing a ${what} leaves the tabs where they are in the window`, async () => {
    await scrolledPage(300, async (tabsTop, act) => {
      const before = tabsTop();
      await act(choose);
      await act(() => answer({ status: "ready", people: [...PEOPLE] }));
      assert.equal(tabsTop(), before);
    });
  });
}

for (const [what, choose] of [
  ["genre", () => filters.onGenre("Comedy")],
  ["country", () => filters.onCountry("SE")],
] as const) {
  test(`a ${what} chosen while the list still loads leaves the tabs in view as well`, async () => {
    // The large picture only comes back if somebody in the new list fits the second choice.
    const fitting = PEOPLE.map((person) => ({ ...person, genres: ["Comedy"], country: "SE" }));
    await scrolledPage(3000, async (tabsTop, act) => {
      await act(() => filters.onDept("Directing"));
      await act(choose);
      await act(() => answer({ status: "ready", people: fitting }));
      assert.equal(tabsTop(), 80);
    });
  });
}

test("clearing the filters brings the tabs back into view as well", async () => {
  await scrolledPage(300, async (tabsTop, act, page) => {
    await act(() => filters.onGenre("Comedy"));
    page.scrollTop = 3000;
    await act(() => clearFilters());
    assert.equal(tabsTop(), 80);
  });
});

test("after the list has come the page is the person's own to scroll", async () => {
  await scrolledPage(3000, async (_tabsTop, act, page) => {
    await act(() => filters.onDept("Directing"));
    await act(() => answer({ status: "ready", people: [...PEOPLE] }));
    page.scrollTop = 1500;
    await act(() => filters.onQuery("a"));
    assert.equal(page.scrollTop, 1500);
    await act(() => filters.onDept("Directing"));
    await act(() => filters.onQuery("ab"));
    assert.equal(page.scrollTop, 1500, "what was chosen already is no choice");
    await act(() => filters.onGenre("Comedy"));
    page.scrollTop = 1500;
    await act(() => filters.onQuery("abc"));
    assert.equal(page.scrollTop, 1500, "a genre asks for no new list");
  });
});

const inWindow = (type: string) => new (globalThis as any).window.Event(type, { bubbles: true });

for (const [how, move] of [
  [
    "the wheel over the list",
    (page) => page.querySelector('[data-part="list"]')!.dispatchEvent(inWindow("wheel")),
  ],
  [
    "a finger on the list",
    (page) => page.querySelector('[data-part="list"]')!.dispatchEvent(inWindow("touchmove")),
  ],
  // A press on the scroll bar is a press on the page itself.
  ["the scroll bar", (page) => page.dispatchEvent(inWindow("pointerdown"))],
] as [string, (page: HTMLElement) => void][]) {
  test(`whoever scrolls on with ${how} while the list loads is not pulled back`, async () => {
    await scrolledPage(3000, async (_tabsTop, act, page) => {
      await act(() => filters.onDept("Directing"));
      await act(() => move(page));
      page.scrollTop = 1500;
      await act(() => answer({ status: "ready", people: [...PEOPLE] }));
      assert.equal(page.scrollTop, 1500);
    });
  });
}

test("opening the next filter while the list loads leaves the tabs in view", async () => {
  await scrolledPage(3000, async (tabsTop, act, page) => {
    await act(() => filters.onDept("Directing"));
    await act(
      () =>
        void page.querySelector('[data-part="filters"]')!.dispatchEvent(inWindow("pointerdown")),
    );
    // Its menu hangs on the window, but React passes the wheel in it on to the page.
    await act(
      () => void document.querySelector('[data-part="menu"]')!.dispatchEvent(inWindow("wheel")),
    );
    await act(() => answer({ status: "ready", people: [...PEOPLE] }));
    assert.equal(tabsTop(), 80);
  });
});
