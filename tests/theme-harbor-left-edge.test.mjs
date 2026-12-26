import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import "./_localstorage-stub.ts";
import { JSDOM } from "jsdom";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { cssRules } from "./helpers/css-rules.ts";
import { evaluateModule } from "./helpers/module-dom.ts";

const rules = cssRules(
  readFileSync(new URL("../src/themes/harbor/harbor.css", import.meta.url), "utf8"),
);

const settings = { rowTitleScale: 1, posterScale: 1, cardTitleScale: 1, rowCardStyle: "poster" };
const known = {
  "@/lib/i18n": { useT: () => (text) => text, useUiLanguage: () => "en", isRtl: () => false },
  "@/lib/settings": { useSettings: () => ({ settings }) },
  "@/lib/view": { useViewActions: () => ({ recallRowScroll: () => null }) },
};
const nothing = new Proxy({}, { get: (_all, key) => (key === "__esModule" ? true : () => null) });
const { Row } = evaluateModule(
  "src/components/row.tsx",
  new Proxy(known, { has: () => true, get: (all, name) => all[name] ?? nothing }),
);
const row = (className) =>
  renderToStaticMarkup(h(Row, { title: "Row", className }, h("a", null, "Card")));

/** How far inside its place an element starts and ends, and the room it keeps around itself. */
function edges(markup, { html = 'data-theme-card="harbor"', shell = "", around = "div" } = {}) {
  const { document } = new JSDOM(
    `<html ${html}><body><div data-harbor-shell ${shell}><${around}>${markup}</div></body></html>`,
  ).window;
  const el = document.querySelector("[data-harbor-shell] > * > *");
  const own = el.matches(".ps-\\[9px\\], .christmas-advent, .christmas-music") ? "9px" : "0px";
  const said = { "padding-inline-start": own, "padding-inline-end": "0px" };
  for (const rule of rules)
    if (rule.selectors.some((s) => el.matches(s)))
      for (const line of rule.body.split(";")) {
        const [name, value] = line.split(":").map((part) => part.trim());
        if (name === "padding-inline" || name === "margin-inline") {
          const [start, end = start] = value.split(" ");
          said[`${name}-start`] = start;
          said[`${name}-end`] = end;
        } else if (value) said[name] = value;
      }
  const px = (name) => Number.parseInt(said[name] ?? "0", 10);
  const side = (at) => px(`padding-inline-${at}`) + px(`margin-inline-${at}`);
  return {
    start: side("start"),
    end: side("end"),
    room: [px("padding-inline-start"), px("padding-inline-end")],
  };
}

test("a row starts and ends on the page's edge, with room for the ring of its outer cards", () => {
  // The browser cuts a row at its box, so the box has to reach past the cards.
  assert.deepEqual(edges(row("")), { start: 0, end: 0, room: [9, 9] });
});

test("what lines up with the rows moves with them", () => {
  for (const name of ["flex ps-[9px]", "christmas-advent", "christmas-music"])
    assert.equal(edges(`<section class="${name}"></section>`).start, 0, name);
  // The Christmas head is as wide as the window: the page's edge is 48px in.
  assert.equal(edges('<header class="christmas-hero"></header>').start, 48);
});

test("Games keeps its own edge", () => {
  const games = { around: 'main class="games-view"' };
  assert.deepEqual(edges(row("games-content-rail"), games), edges(row(""), { html: "" }));
});

test("other themes, Big Picture, kids and TV-style cards keep the old edge", () => {
  const old = { start: 9, end: 0, room: [9, 0] };
  for (const at of [
    { html: "" },
    { html: 'data-theme-card="flat"' },
    { html: 'data-theme-card="harbor" data-big-picture="true"' },
    { shell: 'data-kids="on"' },
    { shell: 'data-row-cards="tv"' },
    { around: 'main data-kids="on"' },
  ]) {
    assert.deepEqual(edges(row(""), at), old, JSON.stringify(at));
    assert.equal(edges('<section class="flex ps-[9px]"></section>', at).start, 9);
  }
});
