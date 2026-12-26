// @ts-expect-error Node test types are intentionally outside the browser-only tsconfig.
import assert from "node:assert/strict";
// @ts-expect-error Node test types are intentionally outside the browser-only tsconfig.
import test from "node:test";
import { PEOPLE_TEMPLATES, setPersonLabels } from "../src/lib/feed/daily-rows-people.ts";
import { LANGUAGES } from "../src/lib/i18n/languages.ts";
import { ensureUiLocale } from "../src/lib/i18n/load-locale.ts";
import { setUiLanguage } from "../src/lib/i18n/store.ts";

const affinity = { directors: { 1: 3 }, creators: {}, cast: { 2: 3 }, keywords: {} } as never;
const titles = () =>
  PEOPLE_TEMPLATES.filter((entry) => entry.id.startsWith("person_")).flatMap((entry) =>
    entry.expand(affinity).map((row) => row.title),
  );

test("a row about a person has its whole name in the language of the app", async () => {
  setPersonLabels(
    new Map([
      [1, "Greta Gerwig"],
      [2, "Toni Collette"],
    ]) as never,
  );
  setUiLanguage("en");
  const english = titles();
  assert.equal(english.length, 2);
  for (const { code } of LANGUAGES.filter((language) => language.code !== "en")) {
    await ensureUiLocale(code);
    setUiLanguage(code);
    const [director, actor] = titles();
    assert.match(director!, /Greta Gerwig/, code);
    assert.match(actor!, /Toni Collette/, code);
    assert.notEqual(director, english[0], code);
    assert.notEqual(actor, english[1], code);
  }
  setUiLanguage("en");
});
