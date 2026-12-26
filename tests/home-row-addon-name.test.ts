import assert from "node:assert/strict";
import test from "node:test";
import * as homeCustom from "../src/lib/home-customization.ts";
import type { AddonRow } from "../src/lib/addons.ts";
import type { Meta } from "../src/lib/cinemeta.ts";
import type { HomeRow } from "../src/views/home/home-types.ts";
import { mergeRows } from "../src/views/home/home-rows.ts";

const LANGS = [
  "ar",
  "de",
  "es",
  "fr",
  "hi",
  "id",
  "it",
  "ja",
  "ko",
  "pl",
  "pt",
  "ru",
  "tr",
  "vi",
  "zh",
] as const;

const origin = { id: "org.example", name: "Example Catalogs", base: "https://example.test" };
const addonMetas: Meta[] = [
  { id: "tt1", type: "movie", name: "One", addonOrigin: origin },
  { id: "tt2", type: "movie", name: "Two", addonOrigin: origin },
];
const addonRow: AddonRow = {
  key: "org.example-movie-top",
  type: "movie",
  name: "Top picks",
  metas: addonMetas,
};
const builtIn: HomeRow = {
  key: "tmdb-popular-movies",
  type: "movie",
  name: "Popular Movies",
  metas: [{ id: "tt9", type: "movie", name: "Nine" }],
  page: 1,
  hasMore: false,
};

test("a row that comes from an addon carries that addon's name", () => {
  const rows = mergeRows([builtIn], [addonRow]);
  assert.equal(rows[1].key, addonRow.key);
  assert.equal(rows[1].addonName, "Example Catalogs");
});

test("a row Harbor builds itself carries no addon name", () => {
  const rows = mergeRows([builtIn], [addonRow]);
  assert.equal(rows[0].addonName, undefined);
});

test("the addon name is shown only when asked for", () => {
  const row = { addonName: "Example Catalogs" };
  assert.equal(homeCustom.homeRowAddonLabel(row, "Top picks", true), "Example Catalogs");
  assert.equal(homeCustom.homeRowAddonLabel(row, "Top picks", false), null);
});

test("a row without an addon never gets a label", () => {
  assert.equal(homeCustom.homeRowAddonLabel({}, "Popular Movies", true), null);
  assert.equal(homeCustom.homeRowAddonLabel({ addonName: "  " }, "Popular Movies", true), null);
});

test("a title that already names the addon is not labelled twice", () => {
  const row = { addonName: "Trakt" };
  assert.equal(homeCustom.homeRowAddonLabel(row, "Trakt Trending", true), null);
  assert.equal(homeCustom.homeRowAddonLabel(row, "trakt: Movies", true), null);
  assert.equal(homeCustom.homeRowAddonLabel(row, "Trending", true), "Trakt");
});

test("the switch is off after a reset and flips each time", () => {
  const start = homeCustom.resetHomeRows();
  assert.equal(start.addonNames, false);
  const on = homeCustom.toggleAddonNames(start);
  assert.equal(on.addonNames, true);
  assert.equal(homeCustom.toggleAddonNames(on).addonNames, false);
  assert.equal(start.addonNames, false, "the earlier value is not changed in place");
});

test("every language translates the switch", async () => {
  for (const lang of LANGS) {
    // The whole catalog, so a layer that puts the English text back is caught too.
    const catalog: Record<string, string> = (await import(`../src/lib/i18n/locales/${lang}.ts`))
      .default;
    const text = catalog["Show addon names"];
    assert.ok(text && text.trim().length > 0, `${lang} has no translation`);
    assert.notEqual(text, "Show addon names", `${lang} still shows the English text`);
  }
});
