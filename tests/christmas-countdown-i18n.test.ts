import assert from "node:assert/strict";
import test from "node:test";
import { LANGUAGES } from "../src/lib/i18n/languages.ts";
import { countdownParts } from "../src/lib/christmas.ts";

const { t } = await import("../src/lib/i18n/translate.ts");
const { setUiLanguage } = await import("../src/lib/i18n/store.ts");
const { ensureUiLocale } = await import("../src/lib/i18n/load-locale.ts");

const langs = LANGUAGES.map((lang) => lang.code);

async function useLanguage(lang: (typeof langs)[number]) {
  // The language's whole catalog, as the app loads it, so a later file can't shadow these keys.
  if (lang !== "en") await ensureUiLocale(lang);
  setUiLanguage(lang);
}

// The same choice the hero makes: English has no plural rules, so one day has its own key.
const countdown = (days: number) =>
  days === 1
    ? t("{count} day to Christmas", { count: days })
    : t("{count} days to Christmas", { count: days });

test("every language's countdown holds the number, so it can be drawn large", async () => {
  for (const lang of langs) {
    await useLanguage(lang);
    for (let days = 1; days <= 24; days++) {
      const text = countdown(days);
      assert.notEqual(text, "{count} days to Christmas", `${lang} has no countdown`);
      assert.ok(countdownParts(text, days), `${lang}: "${text}" does not hold ${days}`);
    }
    assert.notEqual(t("Merry Christmas"), "", lang);
    if (lang !== "en") {
      assert.notEqual(t("Merry Christmas"), "Merry Christmas", `${lang} keeps English`);
      assert.notEqual(countdown(11), "11 days to Christmas", `${lang} keeps English`);
    }
  }
  setUiLanguage("en");
});

test("the countdown takes each language's own plural form", async () => {
  // The sentence with its number taken out, so translators stay free to reword it.
  const shape = (days: number) => countdown(days).replace(String(days), "#");
  const same = (lang: string, a: number, b: number) =>
    assert.equal(shape(a), shape(b), `${lang}: ${a} and ${b} should share a form`);
  const differ = (lang: string, a: number, b: number) =>
    assert.notEqual(shape(a), shape(b), `${lang}: ${a} and ${b} need different forms`);
  for (const lang of ["en", "de", "es", "fr", "it", "pt", "ru", "pl", "ar"] as const) {
    await useLanguage(lang);
    differ(lang, 1, 2);
    if (lang === "ru") {
      same(lang, 21, 1);
      differ(lang, 3, 11);
      same(lang, 22, 3);
      same(lang, 20, 11);
    }
    if (lang === "pl") {
      differ(lang, 3, 12);
      same(lang, 22, 3);
      same(lang, 21, 12);
    }
    if (lang === "ar") {
      differ(lang, 3, 11);
      same(lang, 10, 3);
    }
  }
  setUiLanguage("en");
});
