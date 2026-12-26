import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { LANGUAGES } from "../src/lib/i18n/languages.ts";
import { setUiLanguage } from "../src/lib/i18n/store.ts";
import { pluralForm, t } from "../src/lib/i18n/translate.ts";
import arQueue from "../src/lib/i18n/locales/ar/queue-basket.ts";
import plQueue from "../src/lib/i18n/locales/pl/queue-basket.ts";
import ruQueue from "../src/lib/i18n/locales/ru/queue-basket.ts";

test("russian plural categories follow the last-digit rule", () => {
  const one = [1, 21, 31, 101, 1001];
  const few = [2, 3, 4, 22, 23, 24, 102, 1003];
  const many = [0, 5, 6, 9, 10, 20, 25, 30, 100, 1000];
  for (const n of one) assert.equal(pluralForm("ru", n), "one", `${n} should be "one"`);
  for (const n of few) assert.equal(pluralForm("ru", n), "few", `${n} should be "few"`);
  for (const n of many) assert.equal(pluralForm("ru", n), "many", `${n} should be "many"`);
});

test("the teens are all many, including 11 and 21-adjacent traps", () => {
  for (let n = 11; n <= 14; n++) assert.equal(pluralForm("ru", n), "many", `${n} should be "many"`);
  for (let n = 111; n <= 114; n++)
    assert.equal(pluralForm("ru", n), "many", `${n} should be "many"`);
  assert.equal(pluralForm("ru", 11), "many");
  assert.equal(pluralForm("ru", 21), "one");
});

test("negatives mirror positives and non-integers fall back to many", () => {
  assert.equal(pluralForm("ru", -1), "one");
  assert.equal(pluralForm("ru", -3), "few");
  assert.equal(pluralForm("ru", -11), "many");
  assert.equal(pluralForm("ru", 1.5), "many");
  assert.equal(pluralForm("ru", Number.NaN), "many");
});

test("polish plural categories distinguish one, few and many", () => {
  const one = [1, -1];
  const few = [2, 3, 4, 22, 23, 24, 102, 103, 104];
  const many = [0, 5, 11, 12, 14, 21, 25, 100, 1.5];
  for (const n of one) assert.equal(pluralForm("pl", n), "one", `${n} should be "one"`);
  for (const n of few) assert.equal(pluralForm("pl", n), "few", `${n} should be "few"`);
  for (const n of many) assert.equal(pluralForm("pl", n), "many", `${n} should be "many"`);
});

test("arabic uses one, few and many within the supported catalog variants", () => {
  assert.equal(pluralForm("ar", 1), "one");
  for (const n of [2, 3, 7, 10, 102]) assert.equal(pluralForm("ar", n), "few");
  for (const n of [0, 11, 12, 99, 1.5]) assert.equal(pluralForm("ar", n), "many");
});

test("singular languages select their one variant only for singular counts", () => {
  for (const lang of ["de", "es", "it"] as const) {
    assert.equal(pluralForm(lang, 1), "one");
    assert.equal(pluralForm(lang, 0), "many");
    assert.equal(pluralForm(lang, 2), "many");
  }
  for (const lang of ["fr", "hi", "pt"] as const) {
    assert.equal(pluralForm(lang, 0), "one");
    assert.equal(pluralForm(lang, 1), "one");
    assert.equal(pluralForm(lang, 2), "many");
  }
});

test("plural-invariant languages always use the base form", () => {
  for (const lang of ["id", "ja", "ko", "tr", "vi", "zh"] as const) {
    assert.equal(pluralForm(lang, 0), "many");
    assert.equal(pluralForm(lang, 1), "many");
    assert.equal(pluralForm(lang, 5), "many");
  }
});

test("English has a form for exactly one and otherwise keeps its source string", () => {
  setUiLanguage("en");
  assert.equal(t("{n} seasons", { n: 1 }), "1 season");
  assert.equal(t("{n} seasons", { n: 3 }), "3 seasons");
  assert.equal(t("{n} seasons", { n: 0 }), "0 seasons");
});

test("no translation shows the marker that names its plural form", () => {
  const root = new URL("../src/lib/i18n/locales/", import.meta.url);
  for (const file of readdirSync(root, { recursive: true, encoding: "utf8" })) {
    if (!file.endsWith(".ts")) continue;
    const leaked = readFileSync(new URL(file.replaceAll("\\", "/"), root), "utf8").match(
      /: *"[^"\n]*#(?:one|few|many|other)",/g,
    );
    assert.equal(leaked, null, `${file}: ${leaked?.[0]}`);
  }
});

test("queue item counts provide the plural variants selected by complex locales", () => {
  const key = "{count} items in queue";
  const cases = [
    { catalog: arQueue, language: "ar" as const, counts: [2, 11] },
    { catalog: plQueue, language: "pl" as const, counts: [2, 5] },
    { catalog: ruQueue, language: "ru" as const, counts: [2, 5, 21] },
  ];

  for (const { catalog, language, counts } of cases) {
    for (const count of counts) {
      const form = pluralForm(language, count);
      assert.ok(form);
      const template = catalog[`${key}#${form}`] ?? catalog[key];
      assert.ok(template?.includes("{count}"), `${language} ${form} lost {count}`);
    }
  }

  assert.notEqual(ruQueue[`${key}#few`], ruQueue[key]);
  assert.notEqual(plQueue[`${key}#few`], plQueue[key]);
});

const VARIANT_SUFFIX = /#(?:one|few|many)$/;

test("a plain key containing # is not mistaken for a plural variant", async () => {
  const ru = (await import("../src/lib/i18n/locales/ru.ts")).default;
  const withHash = Object.keys(ru).filter((k) => k.includes("#") && !VARIANT_SUFFIX.test(k));
  for (const k of withHash) {
    assert.equal(k.replace(VARIANT_SUFFIX, ""), k, `${k} must survive variant stripping intact`);
  }
});

test("t() returns a different Russian string for 1, 3 and 5", async () => {
  const { setUiLanguage, getUiLanguage } = await import("../src/lib/i18n/store.ts");
  const { t } = await import("../src/lib/i18n/translate.ts");
  const before = getUiLanguage();
  try {
    setUiLanguage("ru");
    const key = "All {n} channels loaded";
    const one = t(key, { n: 1 });
    const few = t(key, { n: 3 });
    const many = t(key, { n: 5 });

    assert.ok(one.includes("1") && few.includes("3") && many.includes("5"), "count interpolated");
    assert.notEqual(one, few, "1 and 3 must not share a form");
    assert.notEqual(few, many, "3 and 5 must not share a form");

    assert.equal(t(key, { n: 21 }).replace("21", "1"), one);
    assert.equal(t(key, { n: 22 }).replace("22", "3"), few);
    assert.equal(t(key, { n: 11 }).replace("11", "5"), many);

    setUiLanguage("en");
    assert.equal(t(key, { n: 3 }), "All 3 channels loaded");
  } finally {
    setUiLanguage(before);
  }
});

test("the ru catalog ships variants and they actually differ", async () => {
  const ru = (await import("../src/lib/i18n/locales/ru.ts")).default;
  const variants = Object.keys(ru).filter((k) => VARIANT_SUFFIX.test(k));
  assert.ok(variants.length > 50, `expected plural variants, found ${variants.length}`);

  for (const variant of variants) {
    const base = variant.replace(VARIANT_SUFFIX, "");
    assert.ok(ru[base] !== undefined, `${variant} has no base key`);
    const ph = (s: string) => (s.match(/\{[A-Za-z0-9_]+\}/g) ?? []).sort().join(",");
    assert.equal(ph(ru[variant]), ph(ru[base]), `${variant} lost a placeholder`);
  }

  const sample = variants
    .map((v) => v.replace(VARIANT_SUFFIX, ""))
    .find((base) => ru[`${base}#one`] && ru[`${base}#few`] && ru[`${base}#one`] !== ru[base]);
  assert.ok(sample, "no key has a distinct one/few/many set");
  assert.notEqual(ru[`${sample}#one`], ru[sample], "one and many should differ");
});

test("the number of sources is never shown with the mark of its plural form", async () => {
  const marked: string[] = [];
  for (const { code } of LANGUAGES) {
    const { default: catalog } = await import(`../src/lib/i18n/locales/${code}.ts`);
    for (const [key, value] of Object.entries<string>(catalog)) {
      const counted = /^\{n\} sources?$/.test(key.replace(VARIANT_SUFFIX, ""));
      if (counted && VARIANT_SUFFIX.test(value)) marked.push(`${code}: ${key}: ${value}`);
    }
  }
  assert.deepEqual(marked, []);
});
