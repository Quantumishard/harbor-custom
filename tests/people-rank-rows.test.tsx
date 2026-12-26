import assert from "node:assert/strict";
import test from "node:test";
import { evaluateModule, withDomPage } from "./helpers/module-dom.ts";

const nothing = () => null;
const quiet = new Proxy({}, { get: () => nothing, has: () => true });
const page = (known: Record<string, unknown>): Record<string, unknown> =>
  new Proxy(known, { get: (all, name: string) => all[name] ?? quiet, has: () => true });
const words = { "@/lib/i18n": { useT: () => (text: string) => text } };

test("a ranked person is one entry of the list, not a list entry inside another", async () => {
  await withDomPage(async ({ document, render }) => {
    const row = evaluateModule(
      "src/views/people/person-rank-row.tsx",
      page({ ...words, "@/lib/people-rankings": { isHarborExplanation: () => false } }),
    );
    const { PeopleRankList } = evaluateModule(
      "src/views/people/people-rank-list.tsx",
      page({
        ...words,
        "./person-rank-row": row,
        "./people-tier-band": { bandFor: () => ({ id: "top" }), PeopleTierBand: nothing },
      }),
    );
    const people = [1, 2].map((id) => ({
      id,
      rank: id,
      name: `Somebody ${id}`,
      department: "Acting",
      profilePath: null,
      score: 90,
      avgRating: 7,
      topTitles: [],
      knownFor: [],
    }));
    await render(<PeopleRankList status="ready" people={people} source="tmdb" expandedId={null} />);
    assert.equal(document.querySelectorAll("li").length, 2);
    assert.ok(!document.querySelector("li li"));
  });
});
