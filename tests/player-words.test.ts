import assert from "node:assert/strict";
import test from "node:test";
import { LANGUAGES } from "../src/lib/i18n/languages.ts";

// `i18n-coverage` counts the English fallback as present, so it cannot see these stay English.
const WORDS = [
  "Show time left",
  "Show total length",
  "Auto pre-download next episode",
  "Matching source",
  "No matching source",
  "Manually stopped for this episode",
  "Using remembered online source",
  "Select best available source automatically",
  "Use same release as current playback",
];

test("the end time and the next-episode download speak every language", async () => {
  const codes = LANGUAGES.map((language) => language.code).filter((code) => code !== "en");
  const english: string[] = [];
  for (const code of codes) {
    const catalog = (await import(`../src/lib/i18n/locales/${code}.ts`)).default;
    for (const word of WORDS)
      if (!catalog[word] || catalog[word] === word) english.push(`${code}: ${word}`);
  }
  assert.deepEqual(english, []);
});
