import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import "./_localstorage-stub.ts";
import { JSDOM } from "jsdom";
import { createContext, createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import * as imgSize from "../src/lib/img-size.ts";
import { SPOILER_THUMB_CLASS } from "../src/lib/spoilers.ts";
import { cssRules } from "./helpers/css-rules.ts";
import { evaluateModule, withDomPage } from "./helpers/module-dom.ts";

const PICTURE = "https://art.example/episode.jpg";
const nothing = new Proxy({}, { get: (_all, key) => (key === "__esModule" ? true : () => null) });
const withKnown = (known) =>
  new Proxy(known, { has: () => true, get: (all, name) => all[name] ?? nothing });

const { Poster } = evaluateModule(
  "src/components/poster.tsx",
  withKnown({
    "@/lib/settings": {
      useSettings: () => ({ settings: { posterEffect: "off", posterQuality: "high" } }),
    },
    "@/lib/remote-image-proxy": {
      useProxiedImageSrc: (url) => url,
      answeredFile: () => undefined,
      forgetAnsweredFile() {},
    },
    "@/lib/img-size": imgSize,
    // A row tells the card its width, so nothing here waits for being seen or measured.
    "@/lib/visibility": { observeWithin: () => () => {}, observeResize: () => () => {} },
    "./row": { ScrollRootContext: createContext(null), resolveRowScrollRoot: () => undefined },
  }),
);

/** The number the picture's box says when it has no picture to show. */
async function missing(props, { fails = false } = {}) {
  let found;
  await withDomPage(async ({ document, window, render, act }) => {
    await render(h(Poster, { seed: "one", ratio: "landscape", cardWidth: 200, ...props }));
    if (fails)
      await act(() => document.querySelector("img").dispatchEvent(new window.Event("error")));
    const el = document.querySelector(".harbor-poster");
    found = el.getAttribute("data-missing-episode");
  });
  return found;
}

test("an episode whose picture is missing says its number, and only then", async () => {
  assert.equal(await missing({ episodeNumber: 11 }), "11", "no picture at all");
  assert.equal(await missing({ episodeNumber: 0 }), "0", "a special can be number 0");
  const failed = await missing({ src: PICTURE, episodeNumber: 11 }, { fails: true });
  assert.equal(failed, "11", "a picture that does not load");
  assert.equal(await missing({ src: PICTURE, episodeNumber: 11 }), null);
  assert.equal(await missing({}), null, "a film has no number");
});

// Every way a title page draws an episode, with a stand-in that shows what the picture was told.
const episodes = withKnown({
  "@/components/poster": {
    Poster: ({ episodeNumber }) =>
      h("div", { className: "harbor-poster", "data-missing-episode": String(episodeNumber) }),
  },
  "@/components/drag-strip": { DragStrip: ({ children }) => children },
  "@/components/hover-tooltip": { HoverTooltip: ({ children }) => children ?? null },
  "@/lib/i18n": { useT: () => (text) => text },
  "@/lib/bidi": { bidiIsolate: (text) => text },
  "@/lib/settings": { useSettings: () => ({ settings: {} }) },
  "@/lib/view": { useView: () => ({}) },
});
const meta = { id: "tt1", type: "series", name: "Show" };
const progress = { ratio: 0, watched: false, startedAt: 0 };
const spoiler = { thumb: false, title: false, desc: false };
const drawn = (file, name, props) => {
  const Shown = evaluateModule(`src/views/detail/${file}.tsx`, episodes)[name];
  return renderToStaticMarkup(h(Shown, { meta, progress, spoiler, ...props }));
};
const lists = (more = {}) => {
  const told = (file, name, props) => drawn(file, name, { ...props, ...more });
  const ep = { id: 7, number: 11, episodeNumber: 11, episode: 11, seasonNumber: 1, season: 1 };
  const g = { key: "7", number: 11, season: 1, stills: [], title: "Eleven", play() {} };
  return {
    "anime row": told("anime-episodes/episode-row", "AnimeEpisodeRow", { ep }),
    "anime strip": told("anime-episode-strip", "AnimeEpisodeStrip", {
      episodes: [ep],
      progressFor: () => progress,
    }),
    "add-on row": told("cinemeta-episodes", "CinemetaEpisodeRow", { ep }),
    grid: told("episode-grid-card", "EpisodeGridCard", { g }),
    "grid preview": told("episode-grid-card", "EpisodePreview", { g, t: (text) => text }),
    strip: told("episode-strip", "EpisodeStrip", {
      episodes: [ep],
      progressFor: () => progress,
      thumbnailFor: () => undefined,
    }),
    row: told("series-episode-row", "EpisodeRow", { ep }),
    "search result": told("series-episodes/episode-result-row", "EpisodeResultRow", { video: ep }),
  };
};

test("every list of episodes tells the picture which episode it is", () => {
  for (const [name, html] of Object.entries(lists())) {
    const told = [...html.matchAll(/data-missing-episode="([^"]*)"/g)].map((match) => match[1]);
    assert.deepEqual(told, ["11"], name);
  }
});

const rules = cssRules(
  readFileSync(new URL("../src/themes/harbor/harbor.css", import.meta.url), "utf8"),
);
const TILE = '<div class="harbor-poster" data-missing-episode="11" style="background: red"></div>';

/** What Harbor's stylesheet says about the tile and about the number in it. */
function tile({ html = 'data-theme-card="harbor"', shell = "" } = {}) {
  const { document } = new JSDOM(
    `<html ${html}><body><div data-harbor-shell ${shell}>${TILE}</div></body></html>`,
  ).window;
  const el = document.querySelector(".harbor-poster");
  const said = (pseudo) =>
    rules
      .filter((rule) =>
        rule.selectors.some(
          (s) => s.endsWith("::after") === pseudo && el.matches(s.replace(/::after$/, "")),
        ),
      )
      .map((rule) => rule.body)
      .join(" ");
  return { box: said(false), number: said(true) };
}

test("the Harbor theme draws a quiet dark tile with the number, no wash", () => {
  const { box: ground, number } = tile();
  // The wash is an inline style, so only an important rule takes its place.
  assert.match(ground, /background: var\(--color-(elevated|raised)\) !important/);
  assert.match(number, /content: attr\(data-missing-episode\)/);
});

test("other themes, Big Picture and kids keep today's plate", () => {
  for (const at of [
    { html: "" },
    { html: 'data-theme-card="flat"' },
    { html: 'data-theme-card="harbor" data-big-picture="true"' },
    { shell: 'data-kids="on"' },
  ])
    assert.deepEqual(tile(at), { box: "", number: "" });
});

test("hidden spoilers blur a picture, not the number that stands in for one", () => {
  const cover = (picture, html = 'data-theme-card="harbor"') => {
    const { document } = new JSDOM(
      `<html ${html}><body><div data-harbor-shell><div class="${SPOILER_THUMB_CLASS}">${picture}</div></div></body></html>`,
    ).window;
    const box = document.querySelector("[data-harbor-shell] > div");
    const lifts = (name) =>
      rules.some(
        (rule) =>
          new RegExp(`\\b${name}: none`).test(rule.body) &&
          rule.selectors.some((s) => box.matches(s)),
      );
    return { blurred: !lifts("filter"), enlarged: !lifts("scale") };
  };
  const hidden = { blurred: true, enlarged: true };
  assert.deepEqual(cover(TILE), { blurred: false, enlarged: false });
  assert.deepEqual(cover('<div class="harbor-poster"><img></div>'), hidden, "a real picture");
  assert.deepEqual(cover(TILE, ""), hidden, "another theme");
});

test("a dark tile says its number once, a picture keeps the small one", () => {
  /** The small numbers on the picture of an episode that are still to be seen. */
  const small = (html, theme = 'data-theme-card="harbor"') => {
    const { document } = new JSDOM(
      `<html ${theme}><body><div data-harbor-shell>${html}</div></body></html>`,
    ).window;
    const hides = rules.filter((rule) => /display: none/.test(rule.body));
    return [...document.querySelectorAll("span.absolute")]
      .filter((el) => el.textContent === "11")
      .filter((el) => !hides.some((rule) => rule.selectors.some((s) => el.matches(s)))).length;
  };
  for (const thumb of [false, true])
    for (const [name, html] of Object.entries(lists({ spoiler: { ...spoiler, thumb } }))) {
      const numbers = name === "search result" ? 0 : 1;
      assert.equal(small(html), 0, `${name}, no picture`);
      const picture = html.replace(/ data-missing-episode="11"/, "");
      assert.equal(small(picture), numbers, `${name}, a picture`);
      assert.equal(small(html, ""), numbers, `${name}, another theme`);
    }
});
