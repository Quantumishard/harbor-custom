import assert from "node:assert/strict";
import test from "node:test";
import * as React from "react";
import { flushPromises, hookHarness } from "./helpers/hook-harness.ts";
import { evaluateModule, withDomPage } from "./helpers/module-dom.ts";

const noop = () => {};
const nothing = () => null;
const quiet = new Proxy({}, { get: () => nothing, has: () => true });
/** The listed stand-ins; everything else a module imports draws and does nothing. */
const page = (known: Record<string, unknown>): Record<string, unknown> =>
  new Proxy(known, { get: (all, name: string) => all[name] ?? quiet, has: () => true });
const words = { "@/lib/i18n": { useT: () => (text: string) => text } };

const somebody = {
  id: 1,
  rank: 1,
  name: "Somebody",
  department: "Acting",
  profilePath: null,
  score: 90,
  avgRating: 7.9,
  topTitles: [{ metaId: "tt1" }],
  knownFor: [{ id: 1 }],
};
const isHarborRank = { value: true };
const rankings = { isHarborExplanation: () => isHarborRank.value };

/** The page with its real large picture and the placeholder for it. */
function peoplePage(status: string, source: string, query = "") {
  isHarborRank.value = source === "harbor";
  const first: Record<string, string> = { "people.source": source, "people.query": query };
  const { PeopleView } = evaluateModule(
    "src/views/people.tsx",
    page({
      ...words,
      "@/lib/session-state": {
        useSessionState: (key: string, start: unknown) => React.useState(first[key] ?? start),
      },
      "@/lib/view": { useScrollMemory: noop, useView: () => ({ topKind: "people" }) },
      "@/lib/harbor-rank": { fetchRankManifest: async () => null },
      "@/lib/people-rankings": {
        ...rankings,
        usePeopleRankings: () => ({ status, people: status === "ready" ? [somebody] : [] }),
      },
      "./people/people-tier-band": { PeopleJumpIndex: nothing, presentBands: () => [] },
      "./people/use-tabs-place": evaluateModule("src/views/people/use-tabs-place.ts", {}),
      "./people/people-hero": evaluateModule(
        "src/views/people/people-hero.tsx",
        page({
          ...words,
          "@/lib/people-rankings": rankings,
          "./people-utils": { bandImage: noop, profilePhoto: noop, DEPT_LABEL: {} },
        }),
      ),
    }),
  );
  return <PeopleView init={null} />;
}

/** Everything that gives the large picture its height, apart from what stands in its blocks. */
const shape = (document: Document) => {
  const section = document.querySelector("section");
  assert.ok(section, "something stands where the picture belongs");
  const inner = section.lastElementChild!;
  const column = inner.querySelector(".gap-4") ?? inner;
  const photo = section.querySelector('[class*="h-[188px]"][class*="w-[128px]"]');
  return {
    size: section.className,
    room: inner.className,
    blocks: [...column.children].filter((el) => !el.classList.contains("absolute")).length,
    photo: photo !== null,
    // Room for a long name, whether the name of the first person is long or not.
    photoRow: [...(photo?.parentElement?.classList ?? [])].filter((c) => c.startsWith("min-h-")),
  };
};

for (const source of ["harbor", "trending"]) {
  test(`${source}: while the ranking loads, the place of the large picture is held`, async () => {
    await withDomPage(async ({ document, render }) => {
      await render(peoplePage("ready", source));
      const picture = shape(document);
      assert.equal(picture.photoRow.length, source === "harbor" ? 1 : 0);
      assert.ok(document.querySelector("section")?.textContent?.includes("Somebody"));
      await render(peoplePage("loading", source));
      assert.deepEqual(shape(document), picture);
      assert.equal(document.querySelectorAll("h1").length, 1, "the page still has its heading");
    });
  });
}

test("where no large picture will come, the plain heading stands from the start", async () => {
  await withDomPage(async ({ document, render }) => {
    for (const [status, query] of [
      ["loading", "some name"],
      ["error", ""],
      ["empty", ""],
    ]) {
      await render(peoplePage(status, "harbor", query));
      assert.equal(document.querySelectorAll("section").length, 0, `${status} ${query}`);
      assert.ok(!document.querySelector("h1")?.classList.contains("sr-only"));
    }
  });
});

test("a ranking that Harbor knows already is there at once, and its news after that", async () => {
  const known = [somebody];
  const news = [{ ...somebody, id: 2 }];
  let answer: (result: unknown) => void = noop;
  const hook = hookHarness("src/lib/people-rankings.ts", "usePeopleRankings", {
    "./rankings": { useRankings: () => ({ ready: true, topList: nothing }) },
    "./settings": { useSettings: () => ({ settings: { tmdbKey: "" } }) },
    "./harbor-rank": {
      peekRankSnapshot: (source: string) => (source === "trending" ? { list: known } : null),
      fetchRankList: () => new Promise((tell) => (answer = tell)),
    },
  });
  const show = (source: string) => {
    const ask = { source, dept: "Acting", country: null };
    hook.render(ask);
    return hook.render(ask);
  };
  assert.equal(show("harbor").status, "loading");
  const back = show("trending");
  assert.equal(back.status, "ready");
  assert.equal(back.people, known);
  answer({ list: news });
  await flushPromises();
  assert.equal(show("trending").people, news);
});
