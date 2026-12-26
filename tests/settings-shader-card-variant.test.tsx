import assert from "node:assert/strict";
import test from "node:test";
import { shaderEntry } from "@/lib/player/shader-catalog";
import { renderShaderCard } from "./helpers/shader-card";

type Catalog = Record<string, string>;

const english = (await import("@/lib/i18n/locales/en")).default as Catalog;
const korean = (await import("@/lib/i18n/locales/ko")).default as Catalog;

// What a language shows for the choices of one shader, read from its catalog.
function shownChoices(id: string, catalog: Catalog): Record<string, string> {
  const choices = shaderEntry(id)?.variants ?? [];
  assert.ok(choices.length > 1, `${id} has choices`);
  return Object.fromEntries(
    choices.map(({ label }) => {
      assert.ok(catalog[label], `the catalog says ${label}`);
      return [label, catalog[label]];
    }),
  );
}

// The id of the lighter variant is long, the word a language shows for it is short.
const LIGHTER = "shaders.variant.light";

test("the variant picker is sized by the words it shows, not by their ids", async () => {
  assert.ok(english[LIGHTER], "English has a word for the id");
  const { variant } = await renderShaderCard("fsrcnnx", {
    words: { [LIGHTER]: english[LIGHTER] },
  });
  assert.ok(variant, "the variant row is shown");
  assert.ok(variant.options.includes(LIGHTER), "Segmented gets the id to say");
  assert.equal(variant.wide, false);
});

// Hangul and CJK signs are a full em wide, about twice a Latin letter. Korean's words for
// NNEDI3's choices were seen breaking onto a second line beside the label, in a browser.
test("words in full-width signs that do not fit beside the label go under it", async () => {
  const { variant } = await renderShaderCard("nnedi3", { words: shownChoices("nnedi3", korean) });
  assert.equal(variant?.wide, true);
});

test("words in full-width signs that fit stay beside the label", async () => {
  const { variant } = await renderShaderCard("ravu", { words: shownChoices("ravu", korean) });
  assert.equal(variant?.wide, false);
});
