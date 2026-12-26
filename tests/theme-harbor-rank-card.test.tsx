// @ts-expect-error Node test types are intentionally outside the browser-only tsconfig.
import assert from "node:assert/strict";
// @ts-expect-error Node test types are intentionally outside the browser-only tsconfig.
import test from "node:test";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import * as captionSizes from "@/themes/harbor/card-caption";
import { evaluateModule, withDomPage } from "./helpers/module-dom.ts";

const h = React.createElement;
const noop = () => {};

function rankCard(calls: { opened: unknown[]; menus: unknown[] }, settings = {}) {
  return evaluateModule("src/themes/harbor/harbor-rank-card.tsx", {
    "lucide-react": { Bookmark: () => null, Check: () => null },
    "@/components/local-badge": { LocalDot: () => null },
    "@/components/poster": {
      Poster: ({ children }: { children?: React.ReactNode }) =>
        h("div", { "data-poster": "" }, children),
      usePosterChain: () => ({ src: "p.jpg", defaultSrc: "default.jpg", onError: noop }),
    },
    "@/lib/context-menu": {
      useContextMenu: () => ({ open: (_e: unknown, target: unknown) => calls.menus.push(target) }),
    },
    "@/lib/hover-preview/store": {
      hoverPreviewBlur: noop,
      hoverPreviewEnter: noop,
      hoverPreviewFocus: noop,
      hoverPreviewLeave: noop,
    },
    "@/lib/i18n": { useT: () => (key: string) => `[${key}]` },
    "@/lib/settings": {
      useSettings: () => ({
        settings: {
          rpdbKey: "",
          cardTitleScale: 1,
          hidePosterTitles: false,
          watchlistBadge: "topEnd",
          showWatchedBadge: true,
          showLocalLibraryBadge: true,
          ...settings,
        },
      }),
    },
    "@/lib/view": {
      useViewActions: () => ({
        // Every argument, so a test can compare the call with the one TopRankCard makes.
        openMeta: (...args: unknown[]) => calls.opened.push(args),
      }),
    },
    "./card-caption": captionSizes,
    "./poster-facts": {
      PosterFacts: ({ score }: { score?: string }) =>
        score ? h("div", { "data-poster-facts": "" }, score) : null,
    },
    "./use-card-facts": {
      useHarborCardFacts: () => ({
        facts: { score: "8.4" },
        marks: { watched: false, inWatchlist: false, inLocalLibrary: false },
      }),
    },
  });
}

const BLUE_BOX = { id: "anilist:1", type: "series", name: "Blue Box", poster: "p.jpg" };

async function renderPlace(
  place: number,
  check: (button: HTMLButtonElement) => void,
  meta: Record<string, unknown> = BLUE_BOX,
) {
  const calls = { opened: [] as unknown[], menus: [] as unknown[] };
  const { HarborRankCard } = rankCard(calls);
  await withDomPage(async ({ document, render }) => {
    await render(h(HarborRankCard, { meta, place }));
    const button = document.querySelector("#root > *") as HTMLButtonElement;
    check(button);
  });
  return calls;
}

const number = (root: Element) => root.querySelector("[data-place-digits]") as HTMLElement;

test("a chart card shows its own place, also past ten", async () => {
  await renderPlace(1, (button) => {
    assert.equal(number(button).textContent, "1");
    assert.equal(number(button).dataset.placeDigits, "1");
  });
  await renderPlace(23, (button) => {
    assert.equal(number(button).textContent, "23");
    assert.equal(number(button).dataset.placeDigits, "2");
  });
  await renderPlace(100, (button) => {
    assert.equal(number(button).textContent, "100");
    assert.equal(number(button).dataset.placeDigits, "3");
  });
});

test("the place stands on the page's start side and only the first place is marked", async () => {
  await renderPlace(1, (button) => {
    // A direction of its own would pin the logical inset to the left: in a right-to-left page
    // the number then lies under the poster.
    assert.equal(number(button).classList.contains("start-0"), true);
    assert.equal(number(button).closest("[dir]") === null, true);
    assert.equal(number(button).hasAttribute("data-place-first"), true);
  });
  await renderPlace(2, (button) => {
    assert.equal(number(button).hasAttribute("data-place-first"), false);
  });
});

test("the whole card is one button that opens the title and its menu", async () => {
  let clicked = false;
  const calls = await renderPlace(7, (button) => {
    assert.equal(button.tagName, "BUTTON");
    assert.equal(button.querySelectorAll("button").length, 0);
    assert.match(button.textContent ?? "", /Blue Box/);
    assert.ok(button.querySelector("[data-poster-facts]"));
    button.click();
    button.dispatchEvent(new window.MouseEvent("contextmenu", { bubbles: true }));
    clicked = true;
  });
  assert.equal(clicked, true);
  assert.equal(calls.opened.length, 1);
  assert.deepEqual(calls.menus, [
    {
      kind: "meta",
      meta: { id: "anilist:1", type: "series", name: "Blue Box", poster: "p.jpg" },
      posterForPicker: "default.jpg",
    },
  ]);
});

test("the number card's poster and caption take the sizes of the shared module", () => {
  const { CARD_CAPTION, NUMBER_CARD } = captionSizes;
  const render = (settings: Record<string, unknown>): string =>
    renderToStaticMarkup(
      h(rankCard({ opened: [], menus: [] }, settings).HarborRankCard, { meta: BLUE_BOX, place: 1 }),
    );
  const html = render({ cardTitleScale: 1.2 });
  // Poster and caption start after the same share of the card, the place's room.
  const start = `padding-inline-start:${Math.round(100 - NUMBER_CARD.posterShare * 100)}%`;
  assert.equal(html.split(start).length - 1, 2);
  assert.ok(html.includes(`margin-top:${NUMBER_CARD.captionGap}px`));
  assert.ok(html.includes(`min-height:${captionSizes.captionRoom(1.2)}px`));
  assert.ok(
    html.includes(
      `font-size:${CARD_CAPTION.titleSize * 1.2}px;line-height:${CARD_CAPTION.titleLineHeight}`,
    ),
  );
  assert.ok(html.includes(`line-clamp-${CARD_CAPTION.titleLines} `));
  assert.equal(render({ hidePosterTitles: true }).includes("margin-top"), false);
});

test("place 10 reads 10", async () => {
  await renderPlace(10, (button) => {
    assert.equal(number(button).textContent, "10");
    assert.equal(number(button).dataset.placeDigits, "2");
    assert.equal(number(button).hasAttribute("data-place-first"), false);
  });
});

// The real TopRankCard, its imports replaced, recording the same calls.
function topRankCard(calls: { opened: unknown[]; menus: unknown[] }) {
  return evaluateModule("src/components/top-rank-card.tsx", {
    "./rank-numeral": { RankNumeral: () => null },
    "lucide-react": { Bookmark: () => null },
    "@/lib/anime-awards": {
      awardSourceMeta: () => ({}),
      findTopAward: () => null,
      parseAwardYear: () => undefined,
    },
    "@/lib/award-icons": { resolveAwardIcon: () => null, useAwardPacks: noop },
    "@/lib/context-menu": {
      useContextMenu: () => ({ open: (_e: unknown, target: unknown) => calls.menus.push(target) }),
    },
    "@/lib/hover-preview/store": {
      hoverPreviewBlur: noop,
      hoverPreviewEnter: noop,
      hoverPreviewFocus: noop,
      hoverPreviewLeave: noop,
    },
    "@/lib/i18n": { useT: () => (key: string) => key },
    "@/lib/providers/tmdb": { useTmdbImdbId: () => null },
    "@/lib/settings": { useSettings: () => ({ settings: { rpdbKey: "" } }) },
    "@/lib/view": {
      useViewActions: () => ({ openMeta: (...args: unknown[]) => calls.opened.push(args) }),
    },
    "@/lib/watchlist": { useInWatchlist: () => false },
    "./poster": {
      Poster: () => null,
      usePosterChain: () => ({ src: "p.jpg", defaultSrc: "default.jpg", onError: noop }),
    },
  });
}

test("a movie or series opens and offers its menu through the same calls as TopRankCard", async () => {
  for (const meta of [
    { id: "tt0816692", type: "movie", name: "Interstellar", poster: "p.jpg" },
    { id: "tmdb:1399", type: "series", name: "Game of Thrones", poster: "p.jpg" },
  ]) {
    const harbor = await renderPlace(
      3,
      (button) => {
        button.click();
        button.dispatchEvent(new window.MouseEvent("contextmenu", { bubbles: true }));
      },
      meta,
    );
    const top = { opened: [] as unknown[], menus: [] as unknown[] };
    const { TopRankCard } = topRankCard(top);
    await withDomPage(async ({ document, render }) => {
      await render(h(TopRankCard, { meta, rank: 3 }));
      const button = document.querySelector("#root > button") as HTMLButtonElement;
      button.click();
      button.dispatchEvent(new window.MouseEvent("contextmenu", { bubbles: true }));
    });
    assert.deepEqual(top.opened, [[meta]], meta.id);
    assert.deepEqual(harbor.opened, top.opened, meta.id);
    assert.deepEqual(harbor.menus, top.menus, meta.id);
  }
});
