import { LANGUAGES } from "../src/lib/i18n/languages.ts";
import test from "node:test";
import assert from "node:assert/strict";
import uiFallback from "../src/lib/i18n/locales/ui-fallback.ts";

// Stands in for new copy that only ui-fallback.ts has; it must exist before en.ts is evaluated.
const PROBE = "i18n.uiFallback.probe";
uiFallback[PROBE] = "Probe text from ui-fallback";

const { t } = await import("../src/lib/i18n/translate.ts");
const { ensureUiLocale } = await import("../src/lib/i18n/load-locale.ts");
const { getUiLanguage, setUiLanguage } = await import("../src/lib/i18n/store.ts");
const { default: en } = await import("../src/lib/i18n/locales/en.ts");

async function inLanguage(lang: "en" | "de" | "ar", run: () => void): Promise<void> {
  const original = getUiLanguage();
  await ensureUiLocale(lang);
  setUiLanguage(lang);
  try {
    run();
  } finally {
    setUiLanguage(original);
  }
}

test("a dot key only ui-fallback defines resolves to its English text in English and German", async () => {
  for (const lang of ["en", "de"] as const) {
    await inLanguage(lang, () => assert.equal(t(PROBE), uiFallback[PROBE], lang));
  }
});

test("every dot-key placeholder in ui-fallback has English text in en", () => {
  const raw = Object.keys(uiFallback).filter(
    (key) => /^\w+(\.\w+)+$/.test(key) && uiFallback[key] === key && en[key] === key,
  );
  assert.deepEqual(raw, []);
});

test("English text replaces ui-fallback placeholders that are only the raw key", async () => {
  const shadowed = Object.keys(uiFallback).filter(
    (key) => uiFallback[key] === key && en[key] !== undefined && en[key] !== key,
  );
  assert.ok(shadowed.length > 0, "no ui-fallback placeholder has an English entry");
  await inLanguage("ar", () => {
    const raw = shadowed.filter((key) => t(key) === key);
    assert.deepEqual(raw.slice(0, 5), [], `${raw.length} keys show as raw keys in Arabic`);
  });
});

test("every locale exports its own adult filter messages", async () => {
  const keys = [
    "Answer three questions to turn off the adult content filter.",
    "Hides adult content and prevents adult addons and plugins from running. On by default.",
    "Turn off Hide adult content in Settings to install this addon.",
  ];
  for (const { code } of LANGUAGES) {
    const { default: catalog } = await import(`../src/lib/i18n/locales/${code}.ts`);
    for (const key of keys) {
      assert.ok(catalog[key]?.trim(), `${code}: ${key}`);
      if (code !== "en") assert.notEqual(catalog[key], en[key], code);
    }
  }
});
