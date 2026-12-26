import assert from "node:assert/strict";
import test from "node:test";
import { setUiLanguage } from "../src/lib/i18n/store.ts";
import * as i18n from "../src/lib/i18n/translate.ts";
import { evaluateModule, quietImports, withDomPage } from "./helpers/module-dom.ts";

type Won = { type: string; wins: number; nominations: number };
const LANGUAGES = "ar de es fr hi id it ja ko pl pt ru tr vi zh".split(" ");
const speak = (lang: string) => {
  setUiLanguage(lang as never);
  return i18n.t;
};
for (const lang of LANGUAGES)
  i18n.registerUiCatalog(
    lang as never,
    (await import(`../src/lib/i18n/locales/${lang}.ts`)).default,
  );
const words = await import("../src/lib/award-words.ts");

/** What stands in the corner of a big picture, without the marks that only steer its direction. */
async function corner(lang: string, awards: Won[], anime = false, width = 1000) {
  let lines: string[] = [];
  await withDomPage(async ({ document, render, window }) => {
    Object.defineProperties(window.HTMLElement.prototype, {
      clientWidth: { configurable: true, get: () => width },
      offsetParent: { configurable: true, get: () => document.body },
    });
    Object.assign(globalThis, {
      // A browser reports the size once right after the start.
      ResizeObserver: class {
        constructor(private tell: () => void) {}
        observe() {
          this.tell();
        }
        unobserve() {}
        disconnect() {}
      },
    });
    const win = { source: "x", year: 2020, categoryName: "Best Film", isAOTY: true };
    const { MetaAwardsCorner } = evaluateModule(
      "src/components/meta-awards-corner.tsx",
      quietImports({
        "@/lib/award-words": words,
        "@/lib/i18n": { useT: () => speak(lang) },
        "@/lib/anime-awards": {
          parseAwardYear: () => 2020,
          findAnyAwardWins: () => [win, win, win],
          awardSourceMeta: () => ({ name: "Kobe Award", shortName: "Kobe", iconSmall: "" }),
        },
        "@/lib/providers/wikidata": {
          useAwards: () => [],
          awardSummary: () => [],
          pickHeroAwards: () => awards,
        },
      }),
    );
    const id = anime ? "kitsu:1" : "tt1";
    await render(<MetaAwardsCorner meta={{ id, type: "movie", name: "A" }} imdbId="tt1" />);
    lines = [...document.querySelectorAll("span.truncate")].map((el) =>
      el.textContent!.replace(/[\u2068\u2069]/g, ""),
    );
  });
  return lines;
}

const mixed: Won[] = [
  { type: "oscar", wins: 3, nominations: 5 },
  { type: "golden_globe", wins: 0, nominations: 2 },
];

test("in English it reads as a sentence", async () => {
  assert.deepEqual(await corner("en", mixed), [
    "Academy Award Winner",
    "3 Oscars",
    "2 Golden Globe nominations",
  ]);
  assert.deepEqual(await corner("en", [{ type: "bafta", wins: 0, nominations: 1 }]), [
    "BAFTA Nominee",
    "1 BAFTA nomination",
  ]);
});

for (const lang of LANGUAGES)
  test(`the corner with the awards speaks the chosen language (${lang})`, async () => {
    const all = [
      ...(await corner(lang, mixed)),
      ...(await corner(lang, [{ type: "bafta", wins: 0, nominations: 1 }])),
      ...(await corner(lang, mixed, false, 600)),
      ...(await corner(lang, [], true)),
    ];
    const english = all.filter((line) => /Winner|Nominee|nominations\b|Anime of|more/.test(line));
    // French writes "nominations" as English does, around another order.
    assert.deepEqual(lang === "fr" ? english.filter((l) => !l.includes(":")) : english, []);
    assert.equal(all.length, 9);
  });

test("the number decides the form of the word", async () => {
  const line = async (nominations: number) =>
    (await corner("ru", [{ type: "bafta", wins: 0, nominations }]))[1];
  const [one, two, five, twentyOne] = [await line(1), await line(2), await line(5), await line(21)];
  assert.equal(new Set([one, two, five].map((s) => s.replace(/\d+/, ""))).size, 3);
  assert.equal(twentyOne.replace("21", "1"), one);
});
