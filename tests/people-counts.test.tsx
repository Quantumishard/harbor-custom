import assert from "node:assert/strict";
import test from "node:test";
import { JSDOM } from "jsdom";
import { renderToStaticMarkup } from "react-dom/server";
import { LANGUAGES, type UiLanguage } from "../src/lib/i18n/languages.ts";
import { ensureUiLocale } from "../src/lib/i18n/load-locale.ts";
import { setUiLanguage } from "../src/lib/i18n/store.ts";
import { pluralForm, t } from "../src/lib/i18n/translate.ts";
import { evaluateModule, quietImports } from "./helpers/module-dom.ts";

const { PersonRankRow } = evaluateModule(
  "src/views/people/person-rank-row.tsx",
  quietImports({
    "@/components/facts": evaluateModule("src/components/facts.tsx", {}),
    "@/lib/i18n": { useT: () => t },
    "@/lib/people-rankings": { isHarborExplanation: () => true },
    "./people-utils": { DEPT_LABEL: {}, profilePhoto: () => undefined },
  }),
);

/** The three facts under a name, for somebody who has `count` of each. */
function facts(count: number): string[] {
  const person = {
    id: 1,
    rank: 1,
    name: "A",
    department: "",
    score: 1,
    avgRating: 7,
    topTitles: [],
  };
  const counts = { acclaimedCount8: count, majorAwardWins: count, leadRoles: count };
  const html = renderToStaticMarkup(
    <PersonRankRow person={{ ...person, ...counts }} source="harbor" topScore={1} />,
  );
  const line = new JSDOM(html).window.document.querySelector("p")!;
  return [...line.children].map((fact) => fact.textContent!);
}
const words = (count: number) => facts(count).map((fact) => fact.replace(String(count), "#"));
/** Languages whose word stays the same after every number. */
const ONE_WORD = new Set<UiLanguage>(["id", "ja", "ko", "tr", "vi", "zh"]);

test("one title, one award and one role are not written as many", async () => {
  setUiLanguage("en");
  const english = words(5);
  for (const { code } of LANGUAGES) {
    await ensureUiLocale(code);
    setUiLanguage(code);
    const [one, few, many] = [1, 2, 5].map(words);
    for (const [i, fact] of many.entries()) {
      assert.match(fact, /#/, `${code} says how many`);
      if (code === "en") assert.notEqual(one[i], fact);
      else assert.notEqual(fact, english[i], `${code} has its own words`);
      if (ONE_WORD.has(code)) assert.equal(one[i], fact, code);
      if (code !== "en" && pluralForm(code, 2) !== pluralForm(code, 5))
        assert.notEqual(few[i], fact, `${code} has a form for a few`);
    }
    if (!ONE_WORD.has(code)) assert.notDeepEqual(one, many, `${code} has a form for one`);
  }
});

test("a number that ends in one, and none at all, follow the language", async () => {
  for (const [code, count] of [
    ["ru", 21],
    ["fr", 0],
    ["pt", 0],
  ] as const) {
    await ensureUiLocale(code);
    setUiLanguage(code);
    assert.deepEqual(words(count), words(1), code);
  }
});
