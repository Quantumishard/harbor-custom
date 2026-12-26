import assert from "node:assert/strict";
import test from "node:test";
import "./_localstorage-stub.ts";
import { createContext, createElement as h } from "react";
import * as customization from "../src/lib/home-customization.ts";
import * as failures from "../src/lib/recent-failures.ts";
import { DEFAULT } from "../src/lib/settings/defaults.ts";
import { useStateOf } from "../src/lib/use-state-of.ts";
import { evaluateModule, withDomPage } from "./helpers/module-dom.ts";

// Stands for everything Home asks for and this test does not. It can be called, read and walked
// through, and a promise it stands for never answers.
const anything = new Proxy(function () {}, {
  get: (_all, key) => {
    if (key === Symbol.iterator) return () => [][Symbol.iterator]();
    if (key === Symbol.toPrimitive) return () => "";
    if (key === "length" || key === "size") return 0;
    return anything;
  },
  apply: () => anything,
  construct: () => anything,
});
const rest = new Proxy(
  {},
  {
    has: () => true,
    get: (_all, key) => {
      if (key === "__esModule") return true;
      return /^[A-Z]/.test(key) ? () => null : anything;
    },
  },
);
const known = (all) => new Proxy(all, { has: () => true, get: (own, name) => own[name] ?? rest });

let settings = DEFAULT;
let closed = false;
const shared = {
  "@/assets/addon-logos/tmdb.png": { default: "tmdb.png" },
  "@/lib/settings": { useSettings: () => ({ settings, update() {} }) },
  "@/lib/platform": { isMobilePhoneLayout: () => false, isTvBuild: () => false },
  "@/lib/tmdb-page-settings": { useTmdbKeyRefused: () => false },
  "@/lib/onboarding": {
    useOnboarding: () => ({ onboarded: true, isDismissed: () => closed, dismiss() {} }),
  },
  "@/lib/i18n": { useT: () => (text) => text, t: (text) => text, useUiLanguage: () => "en" },
};
const { Home } = evaluateModule(
  "src/views/home.tsx",
  known({
    ...shared,
    "@/lib/home-customization": customization,
    "@/lib/recent-failures": failures,
    "@/lib/use-state-of": { useStateOf },
    "@/lib/anime-hide": { useHideAnimeRows: (rows) => rows, useHideAnimeSlides: (all) => all },
    "@/components/nudge": evaluateModule("src/components/nudge.tsx", known(shared)),
    "@/components/row": { Row: () => null, ScrollRootContext: createContext(null) },
  }),
);

/** Where Home lays the TMDB bar and the seasonal box. */
async function top({ bar = true, homeRows = {}, placement = "small", ...more } = {}) {
  settings = { ...DEFAULT, tmdbKey: "", ...more, homeRows: { ...DEFAULT.homeRows, ...homeRows } };
  closed = !bar;
  let seen;
  await withDomPage(async ({ document, window, render }) => {
    window.HTMLElement.prototype.scrollTo = () => {};
    const seasonalInvitation = h("b", null, "Christmas");
    await render(
      h(Home, { active: false, seasonalInvitation, seasonalInvitationPlacement: placement }),
    );
    const [box] = document.querySelectorAll("b");
    const [close] = document.querySelectorAll("[aria-label='Dismiss']");
    // Two things in one layer stand below each other; a layer of its own lies on what is there.
    const layer = (el) => el.closest(".absolute");
    seen = {
      boxes: document.querySelectorAll("b").length,
      bar: !!close,
      barLiesOnPage: !!close && !!layer(close),
      together: !!close && layer(close) === layer(box),
      barFirst: !!close && !!(close.compareDocumentPosition(box) & 4),
      boxOnHero: !!box.closest("[data-scroll-anchor='hero']"),
      // The remote's arrows go from the picture's buttons to the box only inside one zone.
      boxInHeroZone: !!box.closest("[data-tv-hero-zone]"),
    };
  });
  return seen;
}

test("the seasonal box stands under the TMDB bar, not behind it", async () => {
  for (const [name, given] of Object.entries({
    "on the picture": {},
    "on a large picture": { heroFull: true },
    "without the picture": { homeRows: { hidden: ["hero"] } },
  })) {
    const { boxes, bar, together, barFirst } = await top(given);
    assert.deepEqual(
      { boxes, bar, together, barFirst },
      { boxes: 1, bar: true, together: true, barFirst: true },
      name,
    );
  }
});

test("the bar lies on the picture only where the picture comes first", async () => {
  const first = await top();
  assert.deepEqual([first.barLiesOnPage, first.boxInHeroZone], [true, true]);
  assert.equal((await top({ homeRows: { hidden: ["hero"] } })).barLiesOnPage, false);
  const below = await top({ homeRows: { cwTop: true } });
  assert.deepEqual([below.barLiesOnPage, below.boxOnHero], [false, true]);
});

test("the box is on the picture when there is no bar, and below it when that is chosen", async () => {
  for (const given of [{ bar: false }, { tmdbKey: "key" }]) {
    const { bar, boxes, boxOnHero } = await top(given);
    assert.deepEqual([bar, boxes, boxOnHero], [false, 1, true]);
  }
  const under = await top({ placement: "below-hero" });
  assert.deepEqual([under.boxes, under.boxOnHero, under.together], [1, false, false]);
});
