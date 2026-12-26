import assert from "node:assert/strict";
import test from "node:test";
import { LANGUAGES } from "../src/lib/i18n/languages.ts";
import uiFallback from "../src/lib/i18n/locales/ui-fallback.ts";
import { SHADER_CATALOG } from "../src/lib/player/shader-catalog.ts";
import { READER_PAPER_LABEL } from "../src/lib/reader-paper.ts";
import { TIER_LABEL } from "../src/views/settings/shaders-panel/stage-labels.ts";

type Catalog = Record<string, string>;

const LANGS = LANGUAGES.map(({ code }) => code).filter((code) => code !== "en");

const own = async (lang: string) =>
  (await import(`../src/lib/i18n/locales/${lang}/smart-picture.ts`)).default as Catalog;
const whole = async (lang: string) =>
  (await import(`../src/lib/i18n/locales/${lang}.ts`)).default as Catalog;

const TEXTS = Object.keys(await own("de"));

// How strong Smart picture runs, how much a shader asks of the graphics card, and the lighter
// variant of a shader. Each id took over from a plain text: Light was the readers' light paper,
// Balanced, Maximum and Quality belong to other screens, and Heavy was read as a font weight by
// several languages. The ids are apart from each other because each stands under another heading,
// which many languages make it agree with.
const STRENGTH = {
  light: "shaders.strength.light",
  balanced: "shaders.strength.balanced",
  max: "shaders.strength.max",
};
const LOAD = {
  light: "shaders.load.light",
  quality: "shaders.load.quality",
  heavy: "shaders.load.heavy",
};
const VARIANT = { light: "shaders.variant.light" };
const TOOK_OVER_FROM: Record<string, string> = {
  [STRENGTH.light]: "Light",
  [STRENGTH.balanced]: "Balanced",
  [STRENGTH.max]: "Maximum",
  [LOAD.light]: "Light",
  [LOAD.quality]: "Quality",
  [LOAD.heavy]: "Heavy",
  [VARIANT.light]: "Light",
};
const IDS = Object.keys(TOOK_OVER_FROM);

test("the texts of Smart picture are the ones that wait in English", () => {
  for (const id of IDS) assert.ok(TEXTS.includes(id), id);
  for (const text of TEXTS.filter((text) => !IDS.includes(text))) {
    assert.equal(uiFallback[text], text, text);
  }
});

test("English goes on showing the plain text each id took over from", async () => {
  const english = await whole("en");
  for (const id of IDS) assert.equal(english[id], TOOK_OVER_FROM[id], id);
});

test("the shader library's tier pill uses the load texts", () => {
  assert.deepEqual(TIER_LABEL, { fast: LOAD.light, quality: LOAD.quality, heavy: LOAD.heavy });
});

test("the lighter variant of a shader uses its own text", () => {
  const lighter = SHADER_CATALOG.flatMap((entry) => entry.variants ?? []).filter(
    (variant) => variant.id === "light",
  );
  assert.ok(lighter.length > 0);
  for (const variant of lighter) assert.equal(variant.label, VARIANT.light);
});

test("no language says the readers' light paper with a word for a light load", async () => {
  for (const lang of LANGS) {
    const catalog = await whole(lang);
    const paper = catalog[READER_PAPER_LABEL.light];
    assert.ok(paper, `${lang} names the light paper`);
    for (const id of [LOAD.light, STRENGTH.light, VARIANT.light]) {
      assert.notEqual(paper, catalog[id], `${lang}: ${id}`);
    }
  }
});

test("every language says each text of Smart picture, and its catalog shows it", async () => {
  for (const lang of LANGS) {
    const said = await own(lang);
    const catalog = await whole(lang);
    assert.deepEqual(
      Object.keys(said).sort(),
      [...TEXTS].sort(),
      `${lang}: other texts than German`,
    );
    for (const [text, value] of Object.entries(said)) {
      assert.ok(value.trim(), `${lang}: ${text} is empty`);
      assert.equal(catalog[text], value, `${lang}: ${text} is written over`);
    }
  }
});

// Chinese said RAVU's radius with its word for the corners of a rounded box.
test("Chinese names RAVU's radius with the word its description uses", async () => {
  const ravu = SHADER_CATALOG.find((entry) => entry.id === "ravu")!;
  const catalog = await whole("zh");
  for (const { label } of ravu.variants!) {
    const word = catalog[label].replace(/[\s\d]+$/, "");
    assert.ok(word && catalog[ravu.description].includes(word), catalog[label]);
  }
});

test("the choices of one picker are different words in every language", async () => {
  const pickers: Record<string, string[]> = {
    "Smart picture's strengths": Object.values(STRENGTH),
    "the tier pill": Object.values(TIER_LABEL),
  };
  for (const entry of SHADER_CATALOG) {
    if (entry.variants) pickers[entry.name] = entry.variants.map((variant) => variant.label);
  }
  for (const lang of ["en", ...LANGS]) {
    const catalog = await whole(lang);
    for (const [picker, texts] of Object.entries(pickers)) {
      const words = texts.map((text) => catalog[text] ?? text);
      assert.equal(new Set(words).size, words.length, `${lang}, ${picker}: ${words.join(" / ")}`);
    }
  }
});
