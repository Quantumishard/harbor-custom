import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (name) =>
  readFileSync(new URL(`../src/views/christmas/${name}`, import.meta.url), "utf8").replace(
    /\s+/g,
    "",
  );
const festival = read("christmas-festival.css");
const frost = read("christmas-frost.css");
const advent = read("christmas-advent.css");

const rule = (css, selector) => {
  const start = css.indexOf(`${selector}{`);
  assert.ok(start !== -1, `no rule for ${selector}`);
  return css.slice(start, css.indexOf("}", start));
};

test("text over a film still keeps a solid shade under it, not the see-through frost", () => {
  const scrim = festival.match(/--xf-scrim:([^;]+);/);
  assert.ok(scrim, "no --xf-scrim token");
  assert.ok(!scrim[1].includes("transparent"), "the scrim must be solid");
  assert.ok(!scrim[1].includes("--xf-surface"), "the scrim must not be the frost fill");
  const shades = [...festival.matchAll(/\.xf-(?:maker-stage|after-art):{1,2}after\{([^}]*)\}/g)]
    .map((match) => match[1])
    .filter((body) => body.includes("gradient"));
  assert.ok(shades.length >= 2);
  for (const body of shades) {
    assert.ok(body.includes("var(--xf-scrim)"), body);
    assert.ok(!body.includes("var(--xf-surface)"), body);
  }
});

test("the app's default window keeps the two-column top, so the doors start on the first screen", () => {
  // The query that turns the top into one column, however it is written.
  const oneColumn = frost.match(
    /@containerchristmas-festival\(([^)]*)\)\{\.xf-frost\{grid-template-columns:minmax\(0,1fr\);[^}]*\}/,
  );
  assert.ok(oneColumn, "no one-column rule for the top");
  const width = /^max-width:(\d+)px$/.exec(oneColumn[1]);
  assert.ok(width, `a query this test cannot read: ${oneColumn[1]}`);
  // 1280px window minus the 240px sidebar leaves a 1040px page.
  assert.ok(Number(width[1]) < 1040, `one column from ${width[1]}px`);
});

test("words around the countdown's number break only where the language allows", () => {
  assert.ok(rule(frost, ".xf-count-before,.xf-count-after").includes("word-break:keep-all"));
  // The greeting that takes the number's place from Christmas Day, too.
  const greeting = rule(frost, ".xf-counth1.xf-count-greeting");
  assert.ok(greeting.includes("word-break:keep-all"));
  assert.ok(greeting.includes("overflow-wrap:break-word"));
  // The component marks the sides that have a space; only the stylesheet can draw it.
  assert.ok(frost.includes(".xf-count-before[data-spaced]{"));
  assert.ok(frost.includes(".xf-count-number[data-spaced]{margin-inline-end:"));
});

test("today's door ring follows the theme on light themes", () => {
  const ring = rule(advent, ".christmas-door[data-today]");
  assert.ok(ring.includes("border-color:var(--christmas-today)"));
  assert.ok(/000\d+pxvar\(--christmas-today\)/.test(ring));
  const today = (selector) => rule(advent, selector).match(/--christmas-today:([^;]+);/)?.[1];
  const dark = today(".christmas-advent");
  const light = today(':root[data-theme-mode="light"].christmas-advent');
  assert.ok(dark && light);
  assert.notEqual(light, dark, "the pale ring would vanish on a light canvas");
});

test("today's badge shows its word whole or not at all, inside its door", () => {
  // One line high and wrapping: a word that doesn't fit drops to the hidden second line.
  const badge = rule(advent, ".christmas-door[data-today].christmas-door-day");
  assert.ok(badge.includes("max-width:calc(100%"));
  assert.ok(badge.includes("flex-wrap:wrap"));
  assert.ok(badge.includes("height:calc(1.5em"));
  assert.ok(badge.includes("overflow:hidden"));
  assert.ok(!badge.includes("text-overflow"), "a cut word reads as a broken badge");
});

test("shut doors and their numbers stay visible on light themes", () => {
  const shut = rule(advent, ':root[data-theme-mode="light"].christmas-door:not(.is-open)');
  assert.ok(shut.includes("border-color:color-mix(insrgb,var(--color-ink)"));
  const number = rule(advent, ':root[data-theme-mode="light"].christmas-door-number');
  assert.ok(number.includes("var(--color-ink)"));
});

test("a door's present is gone at rest and only shown while it unwraps", () => {
  const gift = rule(advent, ".christmas-door-gift");
  assert.ok(gift.includes("visibility:hidden"));
  assert.ok(gift.includes("backwards"));
  assert.ok(!/animation:[^;]*(forwards|both)/.test(gift));
  assert.ok(advent.includes("@keyframeschristmas-gift-shown{from,to{visibility:visible;}}"));
  // The component sets --gift-delay on the wrap; every part waits on it and fills backwards,
  // so nothing of the poster shows before the part's turn.
  for (const part of [
    ".christmas-door-gift",
    ".christmas-gift-paper",
    ".christmas-gift-ribbon.is-down",
    ".christmas-gift-ribbon.is-across",
    ".christmas-gift-bow",
  ]) {
    const body = rule(advent, part);
    assert.ok(body.includes("var(--gift-delay,0ms)"), part);
    assert.ok(/animation:[^;]*backwards/.test(body), part);
  }
  const reduced = advent.slice(advent.indexOf("@media(prefers-reduced-motion:reduce)"));
  assert.ok(rule(reduced, ".christmas-door-gift").includes("display:none"));
  // Contrast themes keep only the bow's borders, so the present is left out there too.
  const contrast = advent.slice(advent.indexOf("@media(forced-colors:active)"));
  assert.ok(advent.includes("@media(forced-colors:active)"));
  assert.ok(rule(contrast, ".christmas-door-gift").includes("display:none"));
});

test("the countdown's digits keep their gradient up to their tops", () => {
  // The gradient covers only the number's box, and a 0.8 line is shorter than the digits.
  const number = rule(frost, ".xf-count-number");
  assert.ok(/line-height:0\.8;/.test(number));
  assert.ok(/padding-block-start:0?\.\d+em/.test(number));
});

test("the top puts the count over its jump buttons, with today's film beside both", () => {
  const top = rule(frost, ".xf-frost");
  assert.ok(top.includes('grid-template-areas:"countpanel""jumpspanel"'), top);
  assert.ok(rule(frost, ".xf-jumps").includes("grid-area:jumps"));
  assert.ok(rule(frost, ".xf-panel").includes("grid-area:panel"));
  assert.ok(rule(frost, ".xf-count").includes("grid-area:count"));
});

test("a shut door has no lighter box inside it, which read as a poster still loading", () => {
  assert.ok(!advent.includes(".christmas-door:not(.is-open)::before"));
});

test("in one column the top reads count, today's film, then the jump buttons", () => {
  const oneColumn = frost.match(/@containerchristmas-festival\([^)]*\)\{\.xf-frost\{([^}]*)\}/);
  assert.ok(oneColumn, "no one-column rule for the top");
  assert.ok(oneColumn[1].includes('grid-template-areas:"count""panel""jumps"'), oneColumn[1]);
});

test("the ice over today's card lies over the poster glow and under the card's content", () => {
  // Both sit one layer under the card's content; the ice comes later, so it covers the glow.
  assert.ok(rule(frost, ".xf-panel").includes("isolation:isolate"));
  assert.ok(rule(frost, ".xf-panel-glow").includes("z-index:-1"));
  const ice = rule(frost, ".xf-panel::after");
  assert.ok(ice.includes("z-index:-1"));
  assert.ok(ice.includes("pointer-events:none"));
});

test("focusing a button in today's card cannot scroll the card", () => {
  // The glow bleeds past the card, and a box with hidden overflow still scrolls for
  // scrollIntoView, which the app's arrow-key focus calls.
  // The last overflow in the rule wins, so "hidden" may stay as the older engines' fallback.
  const bare = frost.replace(/\/\*.*?\*\//g, "");
  const overflow = [...rule(bare, ".xf-panel").matchAll(/[{;]overflow:([a-z]+)/g)].at(-1)?.[1];
  const scrolls = ["hidden", "auto", "scroll"].includes(overflow);
  const bleeds = /[{;]inset:-/.test(rule(bare, ".xf-panel-glow"));
  assert.ok(
    !(scrolls && bleeds),
    "clip the card, or keep the glow's bleed inside the glow's own box",
  );
});

test("the story in today's card is cut to a few lines", () => {
  assert.ok(/-webkit-line-clamp:\d+;/.test(rule(frost, ".xf-panel-story")));
});
