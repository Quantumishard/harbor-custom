import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import * as React from "react";
import { cssRules } from "./helpers/css-rules.ts";
import { evaluateModule, withDomPage } from "./helpers/module-dom.ts";

const h = React.createElement;
const nothing = new Proxy({}, { get: (_, key) => (key === "__esModule" ? true : () => null) });
/** The module's own code, with every import that is not listed drawing nothing. */
const load = (file) =>
  evaluateModule(
    file,
    new Proxy(
      {
        "@/lib/i18n": { useT: () => (key) => key, t: (key) => key },
        "@/lib/settings": { useSettings: () => ({ settings: {} }) },
        "@/lib/view": { useView: () => view, useViewActions: () => view },
        "@/lib/context-menu": { useContextTarget: () => () => {} },
        "@/lib/watchlist": { useInWatchlist: () => false },
        "@/lib/anilist/to-meta": { anilistMediaToMeta: () => ({ id: "anilist:1" }) },
        "@/lib/mal/to-meta": { malAnimeToMeta: () => ({ id: "mal:1" }) },
        "@/components/hover-tooltip": { HoverTooltip: ({ children }) => children },
        "@/components/poster": {
          Poster: () => null,
          usePosterChain: () => ({ src: "", onError() {} }),
        },
      },
      { has: () => true, get: (own, key) => own[key] ?? nothing },
    ),
  );
const opened = [];
const view = { openMeta: () => opened.push("title") };

const SHOWN = cssRules(readFileSync("src/index.css", "utf8"))
  .filter((rule) => !rule.media && /(^|[;\s])opacity:\s*1\s*(;|$)/.test(rule.body))
  .flatMap((rule) => rule.selectors)
  .filter((selector) => !/::|^(from|to|[\d.]+%)$/.test(selector));
/** Whether the page draws an element, going by its own opacity-0 classes and what index.css lifts. */
const isDrawn = (element) => {
  for (let el = element; el; el = el.parentElement) {
    if (el.classList.contains("opacity-0") && !SHOWN.some((selector) => el.matches(selector)))
      return false;
  }
  return true;
};

const MEDIA = { id: 1, idMal: 1, title: { romaji: "Frieren" }, coverImage: {} };
const CARDS = {
  "the heart of a channel": () =>
    h(load("src/views/live/favorite-button.tsx").FavoriteButton, { active: false, onToggle() {} }),
  "the pencil of a profile": () =>
    h(load("src/components/profile-picker/profile-tile.tsx").ProfileTile, {
      profile: { name: "Ada" },
      onSelect() {},
      onEdit() {},
    }),
  "the bin of a title in the library": (removed) =>
    h(load("src/views/library/watchlist-card.tsx").WatchlistCard, {
      meta: { id: "tt1", type: "movie", name: "Dune", poster: "a.jpg" },
      onRemove: removed,
      removeOpensDialog: true,
    }),
  "the bin of an AniList title": (removed) =>
    h(load("src/views/library/anilist-entry-card.tsx").AnilistEntryCard, {
      entry: { media: MEDIA, status: "CURRENT", progress: 1 },
      onRemove: removed,
    }),
  "the bin of a MyAnimeList title": (removed) =>
    h(load("src/views/library/mal-entry-card.tsx").MalEntryCard, {
      entry: { anime: { id: 1, title: "Frieren" }, status: "watching", numEpisodesWatched: 1 },
      onRemove: removed,
    }),
};
const LABEL = /^(Add to favorites|Edit \{name\}|Remove from)/;

for (const [name, card] of Object.entries(CARDS)) {
  test(`${name} shows while the keys stand on it`, async () => {
    await withDomPage(async (page) => {
      await page.render(card(() => {}));
      const button = [...page.document.querySelectorAll("button")].find((b) =>
        LABEL.test(b.getAttribute("aria-label") ?? ""),
      );
      assert.ok(button, "it is a button that the keys can reach");
      assert.ok(!button.parentElement.closest("button"), "it does not stand inside another button");
      assert.ok(!isDrawn(button), "it waits for the mouse");
      await page.act(() => button.focus());
      assert.ok(page.document.activeElement === button);
      assert.ok(isDrawn(button), "it shows");
      page.document.documentElement.setAttribute("data-input-modality", "pointer");
      assert.ok(!isDrawn(button), "a click does not leave it standing");
    });
  });
}

test("a group of buttons that waits for the mouse shows while the keys stand in it", async () => {
  const { ImageTile } = load("src/views/detail/media-gallery/media-tiles.tsx");
  await withDomPage(async (page) => {
    await page.render(h(ImageTile, { src: "a.jpg", ratio: "1/1", onOpen() {}, onDownload() {} }));
    const button = page.document.querySelector('[aria-label="Download"]');
    assert.ok(button);
    assert.ok(!isDrawn(button));
    await page.act(() => button.focus());
    assert.ok(isDrawn(button));
  });
});

test("what is hidden for another reason stays hidden", async () => {
  await withDomPage(async (page) => {
    await page.render(
      h(
        "div",
        { className: "group" },
        h("button", { id: "end", className: "pointer-events-none opacity-0" }),
        h("div", { className: "opacity-0 transition-opacity" }, h("button", { id: "menu" })),
        h("span", { id: "glow", className: "opacity-0 group-hover:opacity-100" }),
      ),
    );
    for (const id of ["end", "menu"]) {
      const button = page.document.getElementById(id);
      await page.act(() => button.focus());
      assert.ok(!isDrawn(button), id);
      assert.ok(!isDrawn(page.document.getElementById("glow")), "decoration waits for the mouse");
    }
  });
});

for (const kind of ["title in the library", "AniList title", "MyAnimeList title"]) {
  test(`Enter on the bin of a ${kind} does not open the title`, async () => {
    await withDomPage(async (page) => {
      let removals = 0;
      const key = Object.keys(CARDS).find((k) => k.endsWith(kind));
      await page.render(CARDS[key](() => (removals += 1)));
      opened.length = 0;
      const bin = page.document.querySelector('[aria-label^="Remove from"]');
      // A browser turns Enter on a button into a click unless a handler takes the key.
      for (const press of ["Enter", " "]) {
        await page.act(() => {
          const free = bin.dispatchEvent(
            new page.window.KeyboardEvent("keydown", {
              key: press,
              bubbles: true,
              cancelable: true,
            }),
          );
          if (free) bin.click();
        });
      }
      assert.equal(removals, 2);
      assert.deepEqual(opened, []);
    });
  });
}
