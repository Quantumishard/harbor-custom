import assert from "node:assert/strict";
import test from "node:test";
import { LANGUAGES } from "../src/lib/i18n/languages.ts";
import uiFallback from "../src/lib/i18n/locales/ui-fallback.ts";

type Catalog = Record<string, string>;

const VARIANT = /#(?:one|few|many)$/;
const LANGS = LANGUAGES.map(({ code }) => code).filter((code) => code !== "en");
const placeholders = (text: string) => (text.match(/\{[A-Za-z0-9_]+\}/g) ?? []).sort().join(",");

const own = async (lang: string) =>
  (await import(`../src/lib/i18n/locales/${lang}/picker-modern.ts`)).default as Catalog;
const whole = async (lang: string) =>
  (await import(`../src/lib/i18n/locales/${lang}.ts`)).default as Catalog;

const TEXTS = Object.keys(await own("de")).filter((key) => !VARIANT.test(key));

test("the texts of the modern look are the ones that wait in English", () => {
  assert.equal(TEXTS.length, 53);
  for (const text of TEXTS) assert.equal(uiFallback[text], text, text);
});

test("every language says each text of the modern look, and its catalog shows it", async () => {
  for (const lang of LANGS) {
    const said = await own(lang);
    const catalog = await whole(lang);
    for (const text of TEXTS) assert.ok(said[text]?.trim(), `${lang}: missing ${text}`);
    for (const [key, value] of Object.entries(said)) {
      const text = key.replace(VARIANT, "");
      assert.ok(TEXTS.includes(text), `${lang}: ${key} is no text of the modern look`);
      assert.equal(placeholders(value), placeholders(text), `${lang}: placeholders of ${key}`);
      assert.equal(catalog[key], value, `${lang}: ${key} is written over`);
    }
  }
});

test("a count of the modern look has the forms its language tells apart", async () => {
  const forms = async (lang: string, text: string) => {
    const said = await own(lang);
    return [said[`${text}#one`], said[`${text}#few`], said[text]];
  };
  for (const lang of ["ru", "pl"]) {
    const [one, few, many] = await forms(lang, "{n} sources so far");
    assert.ok(one && few && many, `${lang}: a form is missing`);
    assert.equal(new Set([one, few, many]).size, 3, `${lang}: two forms are the same`);
  }
  for (const lang of ["es", "fr", "it", "pt"]) {
    const [one, , many] = await forms(lang, "{ready} ready to start at once");
    assert.ok(one && one !== many, `${lang}: one source that is ready reads as many`);
  }
});
