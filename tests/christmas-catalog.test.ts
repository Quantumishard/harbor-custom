import assert from "node:assert/strict";
import { test } from "node:test";
import {
  adventDoorsOpen,
  CHRISTMAS_ADVENT,
  CHRISTMAS_AFTER,
  CHRISTMAS_HOME_PICKS,
  CHRISTMAS_ROWS,
  christmasHomeRows,
  christmasPick,
  christmasRowPage,
} from "../src/lib/christmas.ts";
import {
  applyHomeRowCustomization,
  leadWithUnplacedRows,
  moveShownRow,
  type HomeRowCustomization,
} from "../src/lib/home-customization.ts";
import raw from "../src/data/christmas.json" with { type: "json" };
import en from "../src/lib/i18n/locales/en/christmas.ts";
import { LANGUAGES } from "../src/lib/i18n/languages.ts";
import { ensureUiLocale } from "../src/lib/i18n/load-locale.ts";
import { setUiLanguage } from "../src/lib/i18n/store.ts";
import { t } from "../src/lib/i18n/translate.ts";
import type { HomeRow } from "../src/views/home/home-types.ts";

test("both home layouts share a stable December row unless explicitly disabled", () => {
  const day = new Date(2026, 11, 1);
  const rows = christmasHomeRows(day);
  assert.equal(rows.length, 1);
  assert.deepEqual(rows[0].metas, CHRISTMAS_HOME_PICKS);
  assert.equal(christmasHomeRows(day, "small"), rows);
  assert.equal(christmasHomeRows(new Date(2026, 11, 31), "below-hero"), rows);
  assert.deepEqual(christmasHomeRows(day, "disabled"), []);
  assert.deepEqual(christmasHomeRows(new Date(2027, 0, 1)), []);
});

test("every Christmas row is filled with well-formed, unrepeated titles", () => {
  assert.ok(CHRISTMAS_ROWS.length >= 5);
  const seen = new Set<string>();
  for (const row of CHRISTMAS_ROWS) {
    assert.ok(row.metas.length >= 10, row.id);
    assert.ok(row.title in en, row.title);
    for (const meta of row.metas) {
      assert.match(meta.id, /^tt\d{7,8}$/, meta.name);
      assert.ok(meta.type === "movie" || meta.type === "series", meta.name);
      assert.ok(meta.name.trim(), meta.id);
      assert.match(meta.releaseInfo ?? "", /^(19|20)\d\d$/, meta.name);
      assert.ok(meta.poster?.includes(meta.id), meta.name);
      assert.ok(meta.background?.includes(meta.id), meta.name);
      assert.equal(seen.has(meta.id), false, `${meta.name} is listed twice`);
      seen.add(meta.id);
    }
  }
});

test("a row's full list is paged for the grid and then ends", async () => {
  const row = CHRISTMAS_ROWS[0];
  assert.deepEqual(await christmasRowPage(row.id, 1), row.metas);
  assert.deepEqual(await christmasRowPage(row.id, 2), []);
  assert.deepEqual(await christmasRowPage(row.id, 0), []);
  assert.deepEqual(await christmasRowPage("missing", 1), []);
});

test("the advent calendar has 24 doors that open one a day until Christmas Eve", () => {
  const listed = new Set(CHRISTMAS_ROWS.flatMap((row) => row.metas.map((meta) => meta.id)));
  assert.equal(CHRISTMAS_ADVENT.length, 24);
  assert.equal(new Set(CHRISTMAS_ADVENT.map((meta) => meta.id)).size, 24);
  for (const meta of CHRISTMAS_ADVENT) assert.ok(listed.has(meta.id), meta.name);
  assert.equal(adventDoorsOpen(new Date(2026, 10, 30, 23, 59)), 0);
  assert.equal(adventDoorsOpen(new Date(2026, 11, 1)), 1);
  assert.equal(adventDoorsOpen(new Date(2026, 11, 7, 23, 59)), 7);
  assert.equal(adventDoorsOpen(new Date(2026, 11, 24)), 24);
  assert.equal(adventDoorsOpen(new Date(2026, 11, 31)), 24);
  assert.equal(adventDoorsOpen(new Date(2027, 0, 1)), 0);
});

test("today's pick is the day's door, then a new classic for each day after the 24th", () => {
  for (const day of [1, 7, 24])
    assert.equal(christmasPick(new Date(2026, 11, day, 12)).id, CHRISTMAS_ADVENT[day - 1].id);
  const doors = new Set(CHRISTMAS_ADVENT.map((meta) => meta.id));
  const after = [25, 26, 27, 28, 29, 30, 31].map((day) => christmasPick(new Date(2026, 11, day)));
  // The listed seven, in day order, each a different name: two films may share a title.
  assert.equal(CHRISTMAS_AFTER.length, raw.afterChristmas.length);
  assert.deepEqual(
    after.map((meta) => meta.id),
    raw.afterChristmas,
  );
  assert.equal(new Set(after.map((meta) => meta.name)).size, 7);
  for (const meta of after) assert.equal(doors.has(meta.id), false, meta.name);
  const listed = new Set(CHRISTMAS_ROWS.flatMap((row) => row.metas.map((meta) => meta.id)));
  for (let day = 1; day <= 31; day++)
    assert.ok(listed.has(christmasPick(new Date(2026, 11, day, 12)).id), `December ${day}`);
  // Any other day of the year still gets a title.
  for (let day = 0; day < 365; day++)
    assert.ok(christmasPick(new Date(2027, 0, 1 + day, 12)), `day ${day} of 2027`);
});

test("the Christmas row on Home is filled from the listed titles", () => {
  const listed = new Set(CHRISTMAS_ROWS.flatMap((row) => row.metas.map((meta) => meta.id)));
  assert.ok(CHRISTMAS_HOME_PICKS.length >= 20);
  assert.equal(
    new Set(CHRISTMAS_HOME_PICKS.map((meta) => meta.id)).size,
    CHRISTMAS_HOME_PICKS.length,
  );
  for (const meta of CHRISTMAS_HOME_PICKS) assert.ok(listed.has(meta.id), meta.name);
});

const homeRow = (key: string): HomeRow => ({
  key,
  type: "movie",
  name: key,
  metas: [],
  page: 1,
  hasMore: false,
});
const saved = (order: string[], hidden: string[] = []): HomeRowCustomization => ({
  order,
  hidden,
  renamed: {},
  numerals: [],
  heroSource: null,
  customSources: [],
});

test("a seasonal row leads a rearranged Home until the person places it", () => {
  const seasonal = [homeRow("christmas-picks")];
  const rows = [homeRow("popular"), ...seasonal, homeRow("new"), homeRow("added-later")];
  const keys = (custom: HomeRowCustomization) =>
    applyHomeRowCustomization(rows, leadWithUnplacedRows(custom, seasonal)).map((row) => row.key);

  // No saved order: Home keeps the order it builds itself.
  const untouched = saved([]);
  assert.equal(leadWithUnplacedRows(untouched, seasonal), untouched);
  assert.deepEqual(keys(untouched), ["popular", "christmas-picks", "new", "added-later"]);

  // A saved order from before December: the row leads; other new rows still go last.
  const rearranged = saved(["new", "popular"]);
  assert.deepEqual(keys(rearranged), ["christmas-picks", "new", "popular", "added-later"]);
  assert.deepEqual(rearranged.order, ["new", "popular"]);

  // Moved once, the row stays where it was put.
  const lead = leadWithUnplacedRows(rearranged, seasonal);
  const shown = applyHomeRowCustomization(rows, lead, true);
  const moved = moveShownRow(rearranged, seasonal, shown, "christmas-picks", 1);
  assert.equal(leadWithUnplacedRows(moved, seasonal), moved);
  assert.deepEqual(keys(moved), ["new", "christmas-picks", "popular", "added-later"]);

  // Hiding still hides it, and out of season there is nothing to lead with.
  assert.deepEqual(keys(saved(["new", "popular"], ["christmas-picks"])), [
    "new",
    "popular",
    "added-later",
  ]);
  assert.equal(leadWithUnplacedRows(rearranged, []), rearranged);
});

// English is its own key for a Home row title, as for Home's other built-in rows.
const HOME_ROW_TITLE = "Christmas Picks";

// A plural form (#one, #few, #many) of a key, for the languages that need more than one.
const PLURAL_VARIANT = /#(?:one|few|many)$/;

const placeholders = (text: string) =>
  [...text.matchAll(/\{([A-Za-z0-9_]+)\}/g)].map((match) => match[1]).sort();

test("the Christmas and seasonal texts are translated in every language", async () => {
  const english: Record<string, string> = { ...en, [HOME_ROW_TITLE]: HOME_ROW_TITLE };
  const keys = Object.keys(english).sort();
  try {
    for (const { code } of LANGUAGES.filter((language) => language.code !== "en")) {
      const topic: Record<string, string> = (
        await import(`../src/lib/i18n/locales/${code}/christmas.ts`)
      ).default;
      const variants = Object.keys(topic).filter((key) => PLURAL_VARIANT.test(key));
      assert.deepEqual(
        Object.keys(topic)
          .filter((key) => !PLURAL_VARIANT.test(key))
          .sort(),
        keys,
        code,
      );
      for (const variant of variants) {
        const base = variant.replace(PLURAL_VARIANT, "");
        assert.ok(english[base], `${code}: ${variant} has no English text`);
        assert.ok(topic[variant].trim(), `${code}: ${variant}`);
        assert.deepEqual(placeholders(topic[variant]), placeholders(base), `${code}: ${variant}`);
      }
      await ensureUiLocale(code);
      setUiLanguage(code);
      for (const key of keys) {
        assert.ok(topic[key].trim(), `${code}: ${key}`);
        assert.deepEqual(placeholders(topic[key]), placeholders(english[key]), `${code}: ${key}`);
        // The language's barrel must spread the topic file, with nothing after it shadowing a key.
        assert.equal(t(key), topic[key], `${code}: ${key}`);
        if (key === HOME_ROW_TITLE || english[key].split(/\s+/).length >= 5)
          assert.notEqual(topic[key], english[key], `${code}: ${key}`);
      }
    }
  } finally {
    setUiLanguage("en");
  }
});
