// @ts-expect-error Node test types are intentionally outside the browser-only tsconfig.
import assert from "node:assert/strict";
// @ts-expect-error Node test types are intentionally outside the browser-only tsconfig.
import { readFileSync } from "node:fs";
// @ts-expect-error Node test types are intentionally outside the browser-only tsconfig.
import test from "node:test";
import { CARD_CAPTION, captionRoom, NUMBER_CARD } from "@/themes/harbor/card-caption";

// The placeholder rules of harbor.css repeat the sizes the Harbor cards draw with. Each rule's
// height is worked out here from the numbers in the stylesheet and from the cards' module.
const css: string = readFileSync(
  new URL("../src/themes/harbor/harbor.css", import.meta.url),
  "utf8",
).replace(/\/\*[\s\S]*?\*\//g, "");

function heightOf(selectorEnd: string): (posterHeight: number, titleScale: number) => number {
  const found = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter((m) =>
    m[1].replace(/\s+/g, " ").trim().endsWith(`${selectorEnd}:not([data-kids="on"] *)`),
  );
  assert.equal(found.length, 1, selectorEnd);
  const height = /height:\s*calc\(([\s\S]*)\);/.exec(found[0][2])?.[1] ?? "";
  return (posterHeight, titleScale) => {
    const sum = height
      .replaceAll("var(--row-poster-height)", String(posterHeight))
      .replaceAll("var(--card-title-scale, 1)", String(titleScale))
      .replace(/([\d.])px/g, "$1");
    assert.match(sum, /^[\d.\s+*]+$/, "only numbers, sums and products");
    return sum
      .split("+")
      .map((term) => term.split("*").reduce((product, n) => product * Number(n), 1))
      .reduce((total, term) => total + term, 0);
  };
}

const c = CARD_CAPTION;
const titleAndFacts = (titleScale: number) =>
  c.titleLines * c.titleLineHeight * c.titleSize * titleScale +
  c.factsGap +
  c.factsLineHeight * c.factsSize;

function same(actual: number, expected: number, what: string) {
  assert.equal(actual.toFixed(3), expected.toFixed(3), what);
}

// Two poster heights and three title scales tell the parts of each sum apart.
const CASES = [
  [216, 1],
  [241.5, 1],
  [216, 1.3],
  [216, 0.8],
] as const;

test("the room a card keeps under its poster holds the longest title and the facts line", () => {
  for (const [, scale] of CASES) same(captionRoom(scale), titleAndFacts(scale), `title × ${scale}`);
});

test("a poster placeholder's caption is as tall as the poster card's caption", () => {
  const height = heightOf('[data-row-skeleton-art="portrait"] + [data-row-skeleton-caption]');
  for (const [poster, scale] of CASES) {
    same(height(poster, scale), c.top + titleAndFacts(scale), `${poster} px, title × ${scale}`);
  }
});

test("a number placeholder is as tall as the number card, with and without its caption", () => {
  const full = heightOf('[data-row-skeleton-art="rank"]');
  const bare = heightOf('[data-row-skeleton-art="rank"][data-row-skeleton-bare]');
  for (const [poster, scale] of CASES) {
    const art = poster * NUMBER_CARD.posterShare;
    const caption = NUMBER_CARD.captionGap + titleAndFacts(scale);
    same(full(poster, scale), art + caption, `${poster} px, title × ${scale}`);
    same(bare(poster, scale), art, `${poster} px without titles`);
  }
});
