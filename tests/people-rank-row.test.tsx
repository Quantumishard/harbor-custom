import assert from "node:assert/strict";
import test from "node:test";
import { JSDOM } from "jsdom";
import { renderToStaticMarkup } from "react-dom/server";
import { evaluateModule } from "./helpers/module-dom.ts";

const part = (name: string) => () => <div data-part={name} />;
const { RankNumeral } = evaluateModule("src/views/people/rank-numeral.tsx", {});
const { PersonRankRow } = evaluateModule("src/views/people/person-rank-row.tsx", {
  "@/components/facts": evaluateModule("src/components/facts.tsx", {}),
  "lucide-react": { ChevronDown: part("arrow") },
  "@/components/poster": { Poster: part("poster") },
  "@/lib/i18n": { useT: () => (text: string) => text },
  "@/lib/people-rankings": { isHarborExplanation: () => true },
  "./rank-ledger": { RankLedger: part("ledger") },
  "./rank-numeral": { RankNumeral },
  "./person-score": { PersonScore: part("score") },
  "./person-medals": { PersonMedals: part("medals") },
  "./person-known-strip": { PersonKnownStrip: part("titles") },
  "./movement-delta": { MovementDelta: part("delta") },
  "./people-utils": { DEPT_LABEL: { Acting: "Actor" }, profilePhoto: () => undefined },
});

const person = {
  id: 1,
  rank: 1,
  name: "Philip Seymour Hoffman",
  department: "Acting",
  profilePath: null,
  score: 90,
  avgRating: 7.1,
  ratedTitles: 40,
  acclaimedCount8: 5,
  majorAwardWins: 12,
  majorAwardNoms: 9,
  leadRoles: 82,
  awardsDataMissing: false,
  topTitles: [],
};
const draw = (more: Partial<typeof person> = {}) => {
  const html = renderToStaticMarkup(
    <PersonRankRow
      person={{ ...person, ...more }}
      source="harbor"
      topScore={100}
      expanded={false}
      onToggle={() => {}}
      onOpenPerson={() => {}}
      onOpenMeta={() => {}}
    />,
  );
  return new JSDOM(html).window.document;
};

for (const awardsDataMissing of [false, true]) {
  test(`a dot between two facts never gets a line of its own (awards missing: ${awardsDataMissing})`, () => {
    const facts = draw({ awardsDataMissing }).querySelector("p")!;
    assert.equal(facts.childNodes.length, 3);
    // The line breaks between its children, so each of them has to say something.
    for (const child of facts.childNodes) assert.match(child.textContent ?? "", /\p{L}/u);
  });
}

test("a name is shown whole, and the card's own width decides what stands beside it", () => {
  for (const rank of [1, 60]) {
    const document = draw({ rank });
    const name = [...document.querySelectorAll("button")].find(
      (button) => button.textContent === person.name,
    )!;
    assert.ok(!name.classList.contains("truncate"));
    const beside = document.querySelector("[data-part='titles']")!.parentElement!;
    const conditions = [...beside.classList].filter((name) => name.includes(":"));
    assert.ok(conditions.length > 0);
    // The window says nothing about the room: the side menu takes some of it.
    for (const condition of conditions) assert.ok(condition.startsWith("@"), condition);
  }
});

/** The width of each digit in the font of the ranks, in parts of its size. Measured in the running app. */
const DIGIT = [0.543, 0.384, 0.506, 0.506, 0.515, 0.502, 0.531, 0.428, 0.516, 0.53];
/** What a size written as clamp(least, share of the card, most) comes to in a card of that width. */
function px(style: string, property: string, card: number) {
  const size = new RegExp(
    `(?:^|;)${property}:clamp\\(([\\d.]+)px, ([\\d.]+)cqi, ([\\d.]+)px\\)`,
  ).exec(style);
  assert.ok(size, `${property} follows the card: ${style}`);
  const [least, share, most] = size.slice(1).map(Number);
  return Math.min(most, Math.max(least, (share * card) / 100));
}
const numberOf = (document: Document) => {
  const number = [...document.querySelectorAll("[aria-hidden]")].find(
    (el) => el.childElementCount === 0 && /^\d+$/.test(el.textContent ?? ""),
  )!;
  return { number, column: number.parentElement! };
};

test("every rank has room for its whole number beside the photo", () => {
  // The widest one of each length is among them: 6, 60 and 600.
  for (const rank of [1, 6, 10, 11, 17, 60, 100, 108, 444, 600]) {
    const { number, column } = numberOf(draw({ rank }));
    const wide = [...String(rank)].reduce((sum, digit) => sum + DIGIT[Number(digit)]!, 0);
    for (let card = 300; card <= 2000; card += 50) {
      const needs = wide * px(number.getAttribute("style")!, "font-size", card);
      const has = px(column.getAttribute("style") ?? "", "width", card);
      assert.ok(needs <= has, `${rank} in a card of ${card}px: ${needs} of ${has}`);
    }
  }
});

test("the photos stand on one line, and nothing covers or fades the number before them", () => {
  for (const ranks of [
    [2, 7, 10],
    [11, 17, 44, 108, 500],
  ]) {
    const columns = ranks.map((rank) => numberOf(draw({ rank })).column.getAttribute("style"));
    assert.equal(new Set(columns).size, 1);
  }
  const { number, column } = numberOf(draw({ rank: 17 }));
  assert.doesNotMatch(number.getAttribute("style")!, /mask/);
  const photo = column.parentElement!.querySelector("button")!;
  assert.ok(![...photo.classList].some((name) => name.startsWith("-m")), "pushed over the number");
});
