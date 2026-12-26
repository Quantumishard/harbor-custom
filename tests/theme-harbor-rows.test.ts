// @ts-expect-error Node test types are intentionally outside the browser-only tsconfig.
import assert from "node:assert/strict";
// @ts-expect-error Node test types are intentionally outside the browser-only tsconfig.
import test from "node:test";
import { JSDOM } from "jsdom";
import "./_localstorage-stub.ts";
import { parseThemeJson } from "../src/lib/custom-themes.ts";
import { applyTheme, DEFAULT_THEME, THEME_PRESETS } from "../src/lib/theme.ts";
import * as rowShape from "../src/themes/harbor/row-shape.ts";
import { hookHarness } from "./helpers/hook-harness.ts";

const { harborHomeRowShape, harborRowShape, harborRowsActive } = rowShape;

test("shape: picks and featured rows open large, ranked rows a chart, the rest a shelf", () => {
  assert.equal(harborRowShape({ personal: true }), "spotlight");
  assert.equal(harborRowShape({ featured: true }), "spotlight");
  assert.equal(harborRowShape({ ranked: true }), "chart");
  assert.equal(harborRowShape({ personal: true, ranked: true }), "spotlight");
  assert.equal(harborRowShape({ featured: true, ranked: true }), "spotlight");
  assert.equal(harborRowShape({}), "shelf");
});

test("home: the main rows open with a spotlight, numbered rows are charts, the rest shelves", () => {
  for (const key of [
    "tmdb-trending-movies",
    "tmdb-trending-tv",
    "cm-popular",
    "cm-trending-tv",
    "simkl-trending",
    "pinned:anilist:trending",
    "trakt-recs-movies",
    "trakt-recs-shows",
  ]) {
    assert.equal(harborHomeRowShape(key), "spotlight", key);
    assert.equal(harborHomeRowShape(key, { numerals: true }), "chart", key);
  }
  for (const key of [
    "cm-action",
    "tmdb-popular-movies",
    "anime-airing",
    "harbor-watchlist",
    "trakt-watchlist",
    "pinned:anilist:top100",
    "list-abc",
    "",
    "TMDB-TRENDING-MOVIES",
  ]) {
    assert.equal(harborHomeRowShape(key), "shelf", key);
  }
  assert.equal(harborHomeRowShape("cm-action", { numerals: true }), "chart");
  assert.equal(harborHomeRowShape("cm-trending-tv", { numerals: false }), "spotlight");
});

test("harbor rows are on only for the harbor look, off for kids and TV cards", () => {
  assert.equal(harborRowsActive({ preset: "harbor", rowCardStyle: "poster", kids: false }), true);
  assert.equal(harborRowsActive({ preset: "harbor", rowCardStyle: "tv", kids: false }), false);
  assert.equal(harborRowsActive({ preset: "harbor", rowCardStyle: "poster", kids: true }), false);
  assert.equal(
    harborRowsActive({ preset: "cool-grey", rowCardStyle: "poster", kids: false }),
    false,
  );
  assert.equal(harborRowsActive({ preset: "nord", rowCardStyle: "poster", kids: false }), false);
  assert.equal(
    harborRowsActive({ preset: "user:gone", rowCardStyle: "poster", kids: false }),
    false,
  );
  assert.equal(harborRowsActive({ preset: "custom", rowCardStyle: "poster", kids: false }), false);
});

test("no built-in theme but harbor asks for the harbor rows", () => {
  for (const id of Object.keys(THEME_PRESETS)) {
    const on = harborRowsActive({ preset: id, rowCardStyle: "poster", kids: false });
    assert.equal(on, id === "harbor", id);
  }
});

test("the hook reads the theme, card style and kid profile, and kids from the caller", () => {
  const settings = { theme: { preset: "harbor" }, rowCardStyle: "poster" };
  let kidProfile = false;
  const hook = hookHarness("src/themes/harbor/use-harbor-rows.ts", "useHarborRows", {
    "@/lib/settings": { useSettings: () => ({ settings }) },
    "@/lib/profiles": { useActiveProfileIsKid: () => kidProfile },
    "@/hooks/use-phone-shell": { usePhonePages: () => false },
    "./row-shape": rowShape,
  });
  assert.equal(hook.render(), true);
  assert.equal(hook.render({ kids: true }), false);
  // A kid profile on a page whose cards get no kids prop (grid, collection, folder hub).
  kidProfile = true;
  assert.equal(hook.render(), false);
  kidProfile = false;
  settings.rowCardStyle = "tv";
  assert.equal(hook.render(), false);
  settings.rowCardStyle = "poster";
  for (const preset of ["cool-grey", "nord", "custom", "user:gone", "midnight"]) {
    settings.theme.preset = preset;
    assert.equal(hook.render(), false, preset);
  }
});

test("an imported theme cannot ask for the harbor card style", () => {
  const harbor = THEME_PRESETS.harbor;
  const parsed = parseThemeJson(
    JSON.stringify({
      name: "Looks like Harbor",
      swatch: harbor.swatch,
      tokens: harbor.tokens,
      cardStyle: "harbor",
    }),
  );
  assert.ok(parsed.ok);
  if (!parsed.ok) return;
  assert.notEqual(parsed.theme.cardStyle, "harbor");
});

test("the root names the harbor card style only while harbor is the theme", () => {
  const dom = new JSDOM("<!doctype html><html><body></body></html>");
  Object.assign(globalThis, { document: dom.window.document });
  const card = () => document.documentElement.dataset.themeCard;
  applyTheme({ ...DEFAULT_THEME, preset: "harbor" });
  assert.equal(card(), "harbor");
  applyTheme({ ...DEFAULT_THEME, preset: "nord" });
  assert.equal(card(), "flat");
  applyTheme({ ...DEFAULT_THEME, preset: "user:gone" });
  assert.equal(card(), "flat");
});

// Phones, and the desktop app's remote page, draw pages of their own (App's MobileShell). Harbor's
// rows and rules are made for the others.
test("phone pages take harbor's colours, not its cards; other themes are as before", () => {
  const dom = new JSDOM("<!doctype html><html><body></body></html>");
  Object.assign(globalThis, { document: dom.window.document });
  const root = document.documentElement;
  const at = (url: string) => {
    Object.assign(globalThis, { location: new URL(url, "http://192.0.2.7:11470") });
  };
  const previous = globalThis.location;
  try {
    for (const url of ["/remote", "/?remote=1", "/reader"]) {
      at(url);
      applyTheme({ ...DEFAULT_THEME, preset: "harbor" });
      assert.equal(root.dataset.themeCard, "flat", url);
      const { "--color-canvas": canvas } = THEME_PRESETS.harbor.tokens;
      assert.equal(root.style.getPropertyValue("--color-canvas"), canvas);
      applyTheme({ ...DEFAULT_THEME, preset: "crunch" });
      assert.equal(root.dataset.themeCard, THEME_PRESETS.crunch.cardStyle, url);
    }
    at("/setup?setup=ABCD");
    applyTheme({ ...DEFAULT_THEME, preset: "harbor" });
    assert.equal(root.dataset.themeCard, "harbor");
    at("/");
    applyTheme({ ...DEFAULT_THEME, preset: "harbor" });
    assert.equal(root.dataset.themeCard, "harbor");
  } finally {
    Object.assign(globalThis, { location: previous });
  }
});
