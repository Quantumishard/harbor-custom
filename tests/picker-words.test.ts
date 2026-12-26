// @ts-expect-error Node test types are intentionally outside the browser-only tsconfig.
import assert from "node:assert/strict";
// @ts-expect-error Node test types are intentionally outside the browser-only tsconfig.
import test from "node:test";
import { LANGUAGES } from "../src/lib/i18n/languages.ts";
import pickerWords from "../src/lib/i18n/locales/en/picker-words.ts";

const gaps = (words: string) => (words.match(/\{\w+\}/g) ?? []).sort().join();

for (const { code } of LANGUAGES.filter((language) => language.code !== "en")) {
  test(`the source list speaks ${code}`, async () => {
    const { default: words } = await import(`../src/lib/i18n/locales/${code}.ts`);
    const wrong = Object.keys(pickerWords).filter(
      (key) => !words[key] || words[key] === key || gaps(words[key]) !== gaps(key),
    );
    assert.deepEqual(wrong, []);
  });
}
