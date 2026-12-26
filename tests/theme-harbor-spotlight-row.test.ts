// @ts-expect-error Node test types are intentionally outside the browser-only tsconfig.
import assert from "node:assert/strict";
// @ts-expect-error Node test types are intentionally outside the browser-only tsconfig.
import test from "node:test";
import * as React from "react";
import * as jsx from "react/jsx-runtime";
import * as rowShape from "../src/themes/harbor/row-shape.ts";
import { hookHarness } from "./helpers/hook-harness.ts";
import { evaluateModule } from "./helpers/module-dom.ts";

// The one way a row opens with a large title (Top Picks and Anime's Trending).
const Spotlight = () => null;
const state = { harbor: true, dock: false };
const mocks = {
  "react/jsx-runtime": jsx,
  "@/lib/settings": {
    useSettings: () => ({ settings: { posterDockMagnification: state.dock } }),
  },
  "./harbor-spotlight-card": { HarborSpotlightCard: Spotlight },
  "./row-shape": rowShape,
  "./use-harbor-rows": { useHarborRows: () => state.harbor },
};

test("picks and Trending open large only with Harbor rows and without the poster dock", () => {
  const hook = hookHarness("src/themes/harbor/spotlight-row.tsx", "useHarborSpotlight", mocks);
  Object.assign(state, { harbor: true, dock: false });
  assert.equal(hook.render({ personal: true }), true);
  assert.equal(hook.render({ featured: true }), true);
  assert.equal(hook.render({}), false);
  state.dock = true;
  assert.equal(hook.render({ featured: true }), false);
  Object.assign(state, { harbor: false, dock: false });
  assert.equal(hook.render({ personal: true }), false);
});

const metas = [
  { id: "a", type: "series", name: "A" },
  { id: "b", type: "series", name: "B" },
  { id: "c", type: "series", name: "C" },
];
const Card = () => null;
const card = (meta: { id: string }, i: number) =>
  React.createElement(Card, { key: `${meta.id}-${i}`, meta });
const shape = (list: React.ReactElement[]) =>
  list.map((el) => [el.type === Spotlight ? "spotlight" : "card", el.key]);

test("off, the row's children are exactly its cards", () => {
  const { withSpotlight } = evaluateModule("src/themes/harbor/spotlight-row.tsx", mocks);
  assert.deepEqual(shape(withSpotlight(false, metas, card)), [
    ["card", "a-0"],
    ["card", "b-1"],
    ["card", "c-2"],
  ]);
  assert.deepEqual(withSpotlight(true, [], card), []);
});

test("on, the first title is the spotlight over three columns and the rest keep their keys", () => {
  const { withSpotlight } = evaluateModule("src/themes/harbor/spotlight-row.tsx", mocks);
  const first = withSpotlight(true, metas, card);
  assert.deepEqual(shape(first), [
    ["spotlight", "spotlight:a"],
    ["card", "b-1"],
    ["card", "c-2"],
  ]);
  assert.equal(first[0].props.meta, metas[0]);
  assert.deepEqual(first[0].props.style, { gridColumn: "span 3" });
  // The same style object on every render, so the memoised card is not redrawn for nothing.
  assert.equal(withSpotlight(true, metas, card)[0].props.style, first[0].props.style);
});
