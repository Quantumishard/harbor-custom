import assert from "node:assert/strict";
import test from "node:test";
import { JSDOM } from "jsdom";
import { renderToStaticMarkup } from "react-dom/server";
import { evaluateModule } from "./helpers/module-dom.ts";

const nothing = () => null;
const quiet = new Proxy({}, { get: () => nothing, has: () => true });
const page = (known: Record<string, unknown>): Record<string, unknown> =>
  new Proxy(known, { get: (all, name: string) => all[name] ?? quiet, has: () => true });

let harbor = false;
const { PeopleHero } = evaluateModule(
  "src/views/people/people-hero.tsx",
  page({
    "@/lib/i18n": { useT: () => (text: string) => text },
    "@/lib/people-rankings": { isHarborExplanation: () => harbor },
    "./rank-numeral": evaluateModule("src/views/people/rank-numeral.tsx", {}),
    "./people-utils": { bandImage: nothing, profilePhoto: nothing, DEPT_LABEL: {} },
  }),
);

/** The big picture as it is read: without what is hidden from a reader. */
function read(source: string, score: number | null = null) {
  harbor = source === "harbor";
  const person = {
    id: 1,
    rank: 1,
    name: "Somebody",
    department: "Acting",
    score,
    avgRating: null,
    topTitles: [],
  };
  const html = renderToStaticMarkup(<PeopleHero person={person} source={source} total={500} />);
  const { document } = new JSDOM(html).window;
  const all = document.body.textContent!;
  for (const hidden of document.querySelectorAll("[aria-hidden]")) hidden.remove();
  return { all, seen: document.body.textContent! };
}

for (const [source, score] of [
  ["harbor", 90],
  ["harbor", null],
  ["trending", null],
  ["rising", null],
  ["contenders", null],
  ["tmdb", null],
  ["imdb", null],
  ["consensus", null],
] as const) {
  test(`the big picture says once that this is the first one (${source}, score ${score})`, () => {
    const { all, seen } = read(source, score);
    assert.equal(seen.split("#1").length - 1, 1, seen);
    assert.equal(all, seen, "and has no other number lying behind the picture");
  });
}
