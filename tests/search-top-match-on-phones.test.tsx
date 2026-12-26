import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { JSDOM } from "jsdom";
import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { evaluateModule, quietImports } from "./helpers/module-dom.ts";

// The first place of the search: a title, a person, and the room that waits for one of them. On a
// phone all three are low, or the lists below would jump when the room is filled.
const say = { "@/lib/i18n": { useT: () => (text: string) => text } };
const { PersonTopMatch } = evaluateModule(
  "src/components/search/person-top-match.tsx",
  quietImports({
    ...say,
    "@/lib/context-menu": {
      useContextMenu: () => ({ open() {} }),
      useContextMenuActions: () => ({}),
    },
    "@/lib/view": { useView: () => ({}), useViewActions: () => ({}) },
  }),
);
const { TopMatch } = evaluateModule(
  "src/components/search/top-match.tsx",
  quietImports({
    ...say,
    "@/lib/context-menu": {
      useContextMenu: () => ({ open() {} }),
      useContextMenuActions: () => ({}),
    },
    "@/lib/view": { useView: () => ({}), useViewActions: () => ({}) },
  }),
);
const overlay = readFileSync("src/components/search/search-overlay.tsx", "utf8");
const { TopMatchRoom } = evaluateModule(
  "src/components/search/search-overlay.tsx",
  quietImports(say),
  `${overlay}\nexport { TopMatchRoom };`,
);
const styles = readFileSync("src/chrome/mobile-desktop-navigation.css", "utf8");

/** The computed style of one part of the search, on a phone or not. */
function look(first: ReactElement, part: string, phone: boolean) {
  const search = `<div ${phone ? "data-mobile-search" : ""}>${renderToStaticMarkup(first)}</div>`;
  const { window } = new JSDOM(`<style>${styles}</style>${search}`);
  const found = window.document.querySelector(part);
  assert.ok(found, part);
  return window.getComputedStyle(found);
}

const CARD = "[data-search-top-match] > :first-child";
const title = (
  <TopMatch
    match={{ kind: "movie", meta: { id: "tt1", type: "movie", name: "Heat" }, popularity: 1 }}
    onClose={() => {}}
  />
);
const person = (
  <PersonTopMatch person={{ id: 1, name: "Al Pacino", profile: "/a.jpg" }} onClose={() => {}} />
);

test("a title and a person stand equally close to the edge of their card on a phone", () => {
  for (const [name, first] of Object.entries({ title, person })) {
    assert.equal(look(first, CARD, true).padding, "6px 8px", name);
    assert.notEqual(look(first, CARD, false).padding, "6px 8px", name);
  }
});

test("the room that waits for the first place is as low as the card on a phone", () => {
  const room = "[data-search-top-match-room]";
  assert.equal(look(<TopMatchRoom />, room, true).height, "79px");
  assert.notEqual(look(<TopMatchRoom />, room, false).height, "79px");
});
