import assert from "node:assert/strict";
import test from "node:test";
import * as jsx from "react/jsx-runtime";
import * as christmas from "../src/lib/christmas.ts";
import { loadSource } from "./helpers/load-source.ts";

const common = {
  "react/jsx-runtime": jsx,
  "./bp-i18n": { useBpT: () => (key) => key },
};

test("Christmas opens today's title and gives both rails the same ordered rows", () => {
  const day = new Date(2026, 11, 24);
  const { default: Christmas } = loadSource("src/views/big-picture/bp-christmas.tsx", {
    ...common,
    react: { useEffect: (run) => run() },
    "@/lib/big-picture": { popBigPicture: () => back++ },
    "@/lib/settings": { useSettings: () => ({ settings }) },
    "@/hooks/use-local-day": { useLocalDay: () => day },
    "@/lib/christmas": christmas,
    "./bp-action-style": {},
    "./bp-catalog-page": { BpCatalogPage: "page" },
    "./bp-row": { BpRow: "row" },
    "./bp-scene-catalog": { BpSceneCatalog: "scene" },
    "./use-bp-row-layout": { bpRailSignature: (keys) => keys.join("/") },
  });
  const settings = {};
  let back = 0;
  const selected = [];
  const page = Christmas({ onSelect: (meta) => selected.push(meta) }).props;
  const hero = page.hero().props.children;
  assert.equal(hero.props["data-bp-autofocus"], "true");
  assert.deepEqual(selected, []);
  hero.props.onClick();
  assert.deepEqual(selected, [christmas.christmasPick(day)]);
  const scene = page.renderRail("fallback").props;
  assert.equal(scene.catalog, page.routeKey);
  assert.equal(scene.children, "fallback");
  assert.deepEqual(
    page.entries.map((entry) => entry.key),
    christmas.CHRISTMAS_ROWS.map((r) => r.id),
  );
  for (const [i, row] of christmas.CHRISTMAS_ROWS.entries()) {
    assert.equal(scene.rows[i].metas, row.metas);
    assert.equal(page.entries[i].node.props.metas, row.metas);
    assert.equal(page.entries[i].node.props.title, row.title);
  }
  assert.equal(back, 0);
  settings.christmasBanner = "disabled";
  assert.equal(Christmas({}), null);
  assert.equal(back, 1);
});

test("award totals select singular keys for a single win or nomination", () => {
  const { BpAwardsRow } = loadSource("src/views/big-picture/detail/bp-awards-row.tsx", {
    "react/jsx-runtime": jsx,
    react: {},
    "@/lib/awards-catalog": { AWARD_CATALOG: {} },
    "@/lib/awards-history": {},
    "@/lib/use-bundled-awards": {},
    "@/lib/anime-awards": {},
    "@/lib/providers/wikidata": {},
    "@/lib/sfx": {},
    "../bp-award-mark": { BpAwardMark: "mark" },
    "../bp-i18n": common["./bp-i18n"],
    "./bp-detail-chrome": {},
  });
  const groups = [
    [1, 0],
    [0, 1],
    [2, 1],
    [0, 2],
  ].map(([wins, nominations], type) => ({
    type,
    wins,
    nominations,
  }));
  const buttons = BpAwardsRow({ groups }).props.children[1].props.children;
  assert.deepEqual(
    buttons.map((button) => button.props.children[2].props.children),
    ["{n} win", "{n} nom", "{n} wins", "{n} nominations"],
  );
});
