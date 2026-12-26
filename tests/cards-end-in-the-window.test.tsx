import assert from "node:assert/strict";
import test from "node:test";
import { besideAnchor } from "../src/lib/beside-anchor.ts";
import { stopClock } from "./helpers/flaky-service.ts";
import { evaluateModule, quietImports, withDomPage, type DomPage } from "./helpers/module-dom.ts";

const shared = {
  "react-dom": { createPortal: (children: React.ReactNode) => children },
  "@/lib/i18n": { useT: () => (text: string) => text },
  "@/lib/beside-anchor": { besideAnchor },
};
const load = (file: string, mocks: Record<string, unknown> = {}) =>
  evaluateModule(file, quietImports({ ...shared, ...mocks }));

const { KnownTileHover } = load("src/views/people/person-known-hover.tsx", {
  "@/lib/cinemeta": { meta: async () => null, narrowMediaType: (type: string) => type },
});
const personCard = load("src/components/person-hover-card.tsx", {
  "@/lib/settings": { useSettings: () => ({ settings: {} }) },
  "@/lib/providers/tmdb/tmdb-people": {
    tmdbDepartmentLabelKey: () => undefined,
    tmdbPersonCached: () => undefined,
    tmdbPerson: () => new Promise(() => {}),
  },
  "@/lib/providers/wikidata": { awardSummary: () => [], useAwards: () => [] },
});

const { FormatBadge } = load("src/components/format-badge.tsx");
const { TierStrip } = load("src/views/play-picker/tier-strip.tsx");
const { SportsHoverPreview } = load("src/views/live/live-home/sports/sports-hover-preview.tsx");
const { TitleSuggestDropdown } = load("src/components/player/subtitle-menu/title-suggest.tsx");
const { PersonHoverCard } = personCard;
const { PersonLink } = load("src/components/person-link.tsx", {
  "./person-hover-card": personCard,
});

const box = (top: number, height: number) =>
  ({ left: 300, right: 420, width: 120, top, bottom: top + height, height }) as DOMRect;
const film = { id: "tmdb:1", type: "movie", name: "A film" };

type Card = {
  height: number;
  gap?: number;
  open: (page: DomPage, anchor: DOMRect) => Promise<HTMLElement>;
};
const last = ({ document }: DomPage) => document.querySelector<HTMLElement>("#root .fixed")!;

/** What comes up when the mouse rests on the element `find` names, drawn at `anchor`. */
const resting =
  (element: React.ReactElement, find: string) => async (page: DomPage, anchor: DOMRect) => {
    await page.render(element);
    const on = page.document.querySelector<HTMLElement>(find)!;
    on.getBoundingClientRect = () => anchor;
    await page.act(() => {
      on.dispatchEvent(new page.window.MouseEvent("mouseover", { bubbles: true }));
    });
    return last(page);
  };
const side = { name: "Side", abbr: "SID" };

const cards: Record<string, Card> = {
  "the note on a badge": {
    height: 24,
    gap: 8,
    open: resting(<FormatBadge kind="cam" />, "[tabindex]"),
  },
  "the note on the qualities": {
    height: 13,
    open: resting(<TierStrip tiers={[]} selected={null} byTier={{}} debrids={[]} />, "[tabindex]"),
  },
  "the small card of a match": {
    height: 96,
    gap: 22,
    open: resting(
      <SportsHoverPreview game={{ id: "1", league: "A", home: side, away: side }}>
        {null}
      </SportsHoverPreview>,
      ".inline-flex",
    ),
  },
  "the titles under the search for subtitles": {
    height: 40,
    gap: 6,
    open: async (page, anchor) => {
      const field = { current: { getBoundingClientRect: () => anchor } };
      await page.render(<TitleSuggestDropdown anchorRef={field} items={[]} loading />);
      return last(page);
    },
  },
  "the card of a film a person is known for": {
    height: 170,
    open: async (page, anchor) => {
      await page.render(<KnownTileHover meta={film} rect={anchor} />);
      return last(page);
    },
  },
  "the small card of a person": {
    height: 18,
    open: async (page, anchor) => {
      const nothing = () => {};
      await page.render(
        <PersonHoverCard personId={1} anchor={anchor} onEnter={nothing} onLeave={nothing} />,
      );
      return last(page);
    },
  },
};

const windows = [
  { width: 1280, height: 800 },
  { width: 1067, height: 667 },
  { width: 640, height: 400 },
];

for (const [name, { height, gap: apart = 10, open }] of Object.entries(cards))
  for (const size of windows)
    test(`${name} ends in a window of ${size.width} by ${size.height}, next to what it belongs to`, async () => {
      for (const part of [0.02, 0.25, 0.5, 0.75, 1])
        await withDomPage(async (page) => {
          Object.assign(page.window, { innerWidth: size.width, innerHeight: size.height });
          const anchor = box(Math.round((size.height - height) * part), height);
          const { style } = await open(page, anchor);
          const at = `at ${anchor.top}`;
          const most = Number.parseFloat(style.maxHeight);
          const upwards = style.bottom !== "";
          // Above, it has to hang from its lower edge: only then does a short one begin at its name.
          const gap = upwards
            ? anchor.top - (size.height - Number.parseFloat(style.bottom))
            : Number.parseFloat(style.top) - anchor.bottom;
          assert.equal(gap, apart, `${gap} away, ${at}`);
          const room = (upwards ? anchor.top : size.height - anchor.bottom) - gap;
          assert.ok(most > 0 && most <= room - 8, `${most} high where ${room} is free, ${at}`);
          const other = (upwards ? size.height - anchor.bottom : anchor.top) - gap;
          assert.ok(most >= 120 || room >= other, `on the side with less room, ${at}`);
        });
    });

test("the small card of a person stays while it is scrolled, and goes when the page is", (t) =>
  withDomPage(async (page) => {
    const { document, window, act, render } = page;
    stopClock(t, window);
    await render(<PersonLink id={1} name="A name" onClick={() => {}} />);
    const card = () => document.querySelector(".fixed");
    await act(() => {
      const over = new window.MouseEvent("mouseover", { bubbles: true });
      document.querySelector("button")!.dispatchEvent(over);
      t.mock.timers.tick(450);
    });
    assert.ok(card(), "the card is open");
    await act(() => void card()!.dispatchEvent(new window.Event("scroll")));
    assert.ok(card(), "its own scrolling closed it");
    await act(() => void document.body.dispatchEvent(new window.Event("scroll")));
    assert.equal(card(), null);
  }));

test("in a low window the picture of the film card gets lower, not its words", () =>
  withDomPage(async (page) => {
    const card = await cards["the card of a film a person is known for"].open(page, box(200, 170));
    const [picture, words] = [...card.children];
    assert.match(card.className, /(^| )flex flex-col( |$)/);
    assert.match(picture.className, /(^| )min-h-0 shrink( |$)/);
    assert.match(words.className, /(^| )shrink-0( |$)/);
  }));
