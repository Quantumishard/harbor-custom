// @ts-expect-error Node test types are intentionally outside the browser-only tsconfig.
import assert from "node:assert/strict";
// @ts-expect-error Node test types are intentionally outside the browser-only tsconfig.
import { readFileSync } from "node:fs";
// @ts-expect-error Node test types are intentionally outside the browser-only tsconfig.
import test from "node:test";
// @ts-expect-error jsdom has no types in this project.
import { JSDOM } from "jsdom";
import { cssRules, cssValue } from "./helpers/css-rules.ts";
import { pageLevelHasSelectors } from "./helpers/page-level-has.ts";
import { THEME_PRESETS } from "../src/lib/theme.ts";

// Harbor's stylesheet may only reach the Harbor theme outside Big Picture, and its row names only
// shells that are neither a kid shell nor one with TV-style cards. These are selector checks.
const css: string = readFileSync(
  new URL("../src/themes/harbor/harbor.css", import.meta.url),
  "utf8",
);

const ROOT = 'html[data-theme-card="harbor"]:not([data-big-picture="true"])';
const SHELL = '[data-harbor-shell]:not([data-kids="on"]):not([data-row-cards="tv"])';
const NOT_IN_KIDS_PAGE = ':not([data-kids="on"] *)';

const all = cssRules(css);
const tokens = THEME_PRESETS.harbor.tokens as Record<string, string>;
// Row names: the heading, the gap of the row, the picks heading, the headings that callers draw
// themselves (harbor-row-heading), and the size variable.
const rowNameRules = all.filter(
  (rule) =>
    /--row-title-size/.test(rule.body) ||
    rule.selectors.some((s) =>
      /harbor-row-title|harbor-row-shell|harbor-picks-heading|harbor-row-heading/.test(s),
    ),
);

test("the stylesheet is plain rules the scan can read", () => {
  assert.doesNotMatch(css.replace(/\/\*[\s\S]*?\*\//g, ""), /@/);
  assert.ok(all.length > 5);
});

test("every rule is scoped to the Harbor theme outside Big Picture", () => {
  const outside = all
    .flatMap((rule) => rule.selectors)
    .filter((s) => !(s === ROOT || s.startsWith(`${ROOT} `)));
  assert.deepEqual(outside, []);
});

test("row names change only in grown-up shells without TV-style cards", () => {
  for (const kind of [
    "harbor-row-title",
    "harbor-row-shell",
    "harbor-picks-heading",
    "harbor-row-heading",
  ]) {
    assert.ok(
      rowNameRules.some((rule) => rule.selectors.some((s) => s.includes(kind))),
      `a rule for ${kind}`,
    );
  }
  assert.ok(rowNameRules.some((rule) => /--row-title-size/.test(rule.body)));
  const unscoped = rowNameRules
    .flatMap((rule) => rule.selectors)
    .filter((s) => !s.startsWith(`${ROOT} ${SHELL} `) || !s.includes(NOT_IN_KIDS_PAGE));
  assert.deepEqual(unscoped, []);
});

test("the heading classes take Harbor's size, not only its variable", () => {
  for (const kind of ["harbor-picks-heading", "harbor-row-heading"]) {
    assert.ok(
      all.some(
        (rule) =>
          rule.selectors.some((s) => s.includes(kind)) &&
          /(^|[;\s])font-size\s*:\s*var\(--row-title-size\)/.test(rule.body),
      ),
      `${kind} sets font-size`,
    );
  }
});

const ART = "[data-row-skeleton-art]";
const POSTER_ART = '[data-row-skeleton-art="portrait"]';
const RANK_ART = '[data-row-skeleton-art="rank"]';
const CAPTION = "[data-row-skeleton-caption]";
const bodyOf = (pick: (s: string) => boolean) =>
  all.filter((rule) => rule.selectors.some(pick)).map((rule) => rule.body.replace(/\s+/g, " "));

test("a placeholder in a cell wider than one column is never taller than a poster", () => {
  // Every poster-like placeholder (not the number row's), inside a row's track.
  const selectors = all
    .flatMap((rule) => rule.selectors)
    .filter((s) => s.includes(`.harbor-row-track ${ART}:not(${RANK_ART})`));
  assert.ok(selectors.length > 0, "a rule for the placeholder's poster box");
  for (const s of selectors) assert.ok(s.startsWith(`${ROOT} `), s);
  const bodies = bodyOf((s) => s.includes(`${ART}:not(${RANK_ART})`));
  assert.ok(
    bodies.some(
      (b) => /aspect-ratio: auto/.test(b) && /height: var\(--row-poster-height\)/.test(b),
    ),
  );
});

// Row marks the track of a row that holds poster cards; rows of people, manga or games do not
// have a Harbor caption and keep Row's own placeholder.
test("only a row of poster cards reserves the room of a Harbor caption", () => {
  const captions = all
    .filter((rule) => /(^|[;\s])height\s*:/.test(rule.body))
    .flatMap((rule) => rule.selectors)
    .filter((s) => s.includes(CAPTION));
  assert.ok(captions.length > 0);
  const unmarked = captions.filter(
    (s) => !s.includes(" .harbor-row-track[data-row-poster-cards] "),
  );
  assert.deepEqual(unmarked, []);
});

test("a number placeholder without a caption is as tall as the number card's poster", () => {
  const bare = `${RANK_ART}[data-row-skeleton-bare]`;
  const selectors = all.flatMap((rule) => rule.selectors).filter((s) => s.includes(bare));
  assert.equal(selectors.length, 1);
  assert.ok(selectors[0].startsWith(`${ROOT} ${SHELL} .harbor-row-track `), selectors[0]);
  assert.ok(selectors[0].includes(NOT_IN_KIDS_PAGE), selectors[0]);
  // It has to win over the rule with the caption: more specific, and nothing else sets a height.
  const [body] = bodyOf((s) => s.includes(bare));
  assert.match(body, /height: calc\(var\(--row-poster-height\) \* [\d.]+\)/);
  assert.doesNotMatch(body, /--card-title-scale/);
});

test("in grown-up shells a placeholder reserves the room of a Harbor card under its poster", () => {
  const isRank = (s: string) => s.includes(RANK_ART) && !s.includes(`:not(${RANK_ART})`);
  const selectors = all
    .flatMap((rule) => rule.selectors)
    .filter((s) => s.includes(`${POSTER_ART} + ${CAPTION}`) || isRank(s));
  assert.ok(
    selectors.some((s) => s.includes(`${POSTER_ART} + ${CAPTION}`)),
    "shelf caption rule",
  );
  assert.ok(selectors.some(isRank), "number row rule");
  // Kid shells, TV-style cards and the kids page keep TopRankCard and today's poster cards.
  for (const s of selectors) {
    assert.ok(s.startsWith(`${ROOT} ${SHELL} `), s);
    assert.ok(s.includes(NOT_IN_KIDS_PAGE), s);
  }
  const caption = bodyOf((s) => s.includes(`${POSTER_ART} + ${CAPTION}`)).join(" ");
  assert.match(caption, /height: calc\(/);
  assert.match(caption, /var\(--card-title-scale, 1\)/);
  const rank = bodyOf(isRank).join(" ");
  assert.match(rank, /aspect-ratio: auto/);
  assert.match(rank, /var\(--row-poster-height\)/);
  assert.match(rank, /var\(--card-title-scale, 1\)/);
});

// Harbor's ground is nearly black: a third to a half of a card's grey cannot be seen on it.
test("a placeholder stands out about as much as a card", () => {
  const grey = (name: string) => parseInt(tokens[name].slice(1, 3), 16);
  const mixed = /^color-mix\(in srgb, var\((--[\w-]+)\) (\d+)%, var\((--[\w-]+)\)\)$/;
  const valueOf = (text: string): number => {
    const mix = mixed.exec(text);
    if (mix) return (grey(mix[1]) * Number(mix[2]) + grey(mix[3]) * (100 - Number(mix[2]))) / 100;
    const name = text.slice("var(".length, -1);
    if (name in tokens) return grey(name);
    return valueOf(cssValue(all, document.documentElement, name) ?? "");
  };
  const { document } = new JSDOM(`<!doctype html><html data-theme-card="harbor"><body>
    <div data-fill="40" class="animate-pulse bg-elevated/40"></div>
    <div data-fill="30" class="animate-pulse bg-elevated/30"></div>
    <div data-fill="50" class="harbor-skel bg-elevated/50"></div>
    <div data-fill="40" class="bg-elevated/40" data-row-skeleton-art="portrait"></div>
    <div data-fill="30" class="bg-elevated/30" data-row-skeleton-art="rank"></div>
    <div data-row-skeleton-caption=""><i data-fill="35" class="bg-elevated/35"></i></div>
    <div data-fill="100" class="animate-pulse bg-elevated"></div>
    <div data-fill="100" class="harbor-skel bg-elevated"></div>
    <div class="animate-pulse">
      <i data-fill="100" class="bg-elevated"></i><i data-fill="40" class="bg-elevated/40"></i>
    </div>
    <div data-fill="55" class="harbor-shimmer relative"></div>
    <div data-loading-boxes="">
      <i data-fill="25" class="bg-elevated/25"></i><i data-fill="60" class="bg-elevated/60"></i>
      <i data-fill="40" data-grey="--color-raised" class="bg-raised/40"></i>
    </div>
    <span data-fill="100" class="games-skeleton"></span>
    <span data-fill="100" class="music-skeleton-fill"></span>
    <span data-fill="42" class="music-skeleton-fill music-skeleton-subtitle"></span>
    <span data-fill="65" data-grey="--color-surface" class="games-skeleton"></span>
    <span data-fill="100" data-grey="--color-surface" class="games-skeleton"></span>
    <div data-card class="bg-elevated"></div>
    <span data-card class="harbor-shimmer absolute inset-0"></span>
    <button data-card class="bg-elevated/40"></button>
  </body></html>`).window;
  /** Games draws most of its boxes in the second darkest grey, and they breathe down to 65 %. So do
   * those of Music, and its second lines are drawn in 65 % from the start. */
  const greyOf = (box: Element | null) => box?.getAttribute("data-grey") ?? "--color-elevated";
  /** The grey a box draws with: the last rule on it or on what it stands in. */
  const drawnWith = (box: Element | null, name = greyOf(box)): string => {
    if (!box) return `var(${name})`;
    const own = all.filter(
      (rule) =>
        rule.body.includes(`${name}:`) && rule.selectors.some((selector) => box.matches(selector)),
    );
    const last = own.at(-1)?.body.replace(/\s+/g, " ").split(`${name}:`)[1];
    return last ? last.split(";")[0].trim() : drawnWith(box.parentElement, name);
  };
  const ground = grey("--color-canvas");
  const card = grey("--color-elevated") - ground;
  for (const box of document.querySelectorAll("[data-fill]")) {
    const share = Number(box.getAttribute("data-fill")) / 100;
    const step = ((valueOf(drawnWith(box)) - ground) * share) / card;
    assert.ok(step > 0.6 && step < 1.7, `${step.toFixed(2)} of a card's: ${box.outerHTML}`);
  }
  for (const box of document.querySelectorAll("[data-card]"))
    assert.equal(drawnWith(box), "var(--color-elevated)", box.outerHTML);

  for (const [name, value] of [
    ["data-theme-card", "cool-grey"],
    ["data-big-picture", "true"],
  ]) {
    document.documentElement.setAttribute("data-theme-card", "harbor");
    document.documentElement.setAttribute(name, value);
    for (const box of document.querySelectorAll("[data-fill]"))
      assert.equal(drawnWith(box), `var(${greyOf(box)})`, `${name}=${value}`);
  }
});

test("no rule asks a :has() question of the whole page", () => {
  assert.deepEqual(pageLevelHasSelectors(css), []);
});
