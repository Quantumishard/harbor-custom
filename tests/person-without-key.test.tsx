import assert from "node:assert/strict";
import test from "node:test";
import type { ReactNode } from "react";
import { evaluateModule, withDomPage } from "./helpers/module-dom.ts";

const noop = () => {};
const nothing = () => null;
const quiet = new Proxy({}, { get: () => nothing, has: () => true });
/** The listed stand-ins; everything else a module imports draws and does nothing. */
const page = (known: Record<string, unknown>): Record<string, unknown> =>
  new Proxy(known, { get: (all, name: string) => all[name] ?? quiet, has: () => true });

const peopleUtils = evaluateModule("src/views/people/people-utils.ts", {});
const film = (n: number, more = {}) => ({
  metaId: `tt000000${n}`,
  tmdbId: n,
  mediaType: "movie",
  title: `Film ${n}`,
  year: 2000 + n,
  posterPath: `/film${n}.jpg`,
  ...more,
});
const ranked = {
  id: 7,
  rank: 1,
  name: "Somebody Ranked",
  profilePath: "/ranked.jpg",
  department: "Directing",
  topTitles: [film(1), film(2), film(3, { metaId: "", tmdbId: null })],
};
const { topTitles: _, ...person } = ranked;
const trending = {
  ...person,
  knownFor: [8, 9, 10].map((id) => ({
    id,
    title: `Show ${id}`,
    mediaType: "tv",
    posterPath: null,
    releaseInfo: "2021",
  })),
};
const fromTmdb = {
  id: 7,
  name: "Somebody From TMDB",
  profilePath: "/tmdb.jpg",
  knownForDepartment: "Directing",
  cast: [],
  crew: [],
};

interface Options {
  key?: string;
  lists?: unknown[];
  answer?: Promise<unknown>;
  ask?: () => Promise<unknown>;
}

function personPage(options: Options) {
  const { rankedPerson } = evaluateModule("src/views/person/ranked-person.ts", {
    "@/lib/harbor-rank": { rankedPeople: () => options.lists ?? [] },
    "../people/people-utils": peopleUtils,
  });
  const { PersonView } = evaluateModule(
    "src/views/person.tsx",
    page({
      "@/lib/i18n": { useT: () => (text: string) => text },
      "@/lib/tmdb-page-settings": { useTmdbPageSettings: () => ({ tmdbKey: options.key ?? "" }) },
      "@/lib/rankings": { useRankings: () => ({ rank: noop }) },
      "@/lib/view": { useScrollMemory: noop, useView: () => ({ openMeta: noop }) },
      "@/lib/top-rank-modal": { useTopRankModal: () => ({ open: noop }) },
      "@/lib/movie-watched": { subscribeMovieWatched: () => noop, movieWatchedVersion: () => 0 },
      "@/lib/awards-history": { mergeBundledPersonAwards: () => [] },
      "@/lib/providers/wikidata": { useAwards: () => [], awardSummary: () => [] },
      "@/lib/providers/tmdb": {
        tmdbPersonCached: noop,
        // Without a key nothing is asked, so the page must not wait for an answer either.
        tmdbPerson: () => options.ask?.() ?? options.answer ?? new Promise(noop),
      },
      "@/lib/providers/tmdb/tmdb-people": { tmdbDepartmentLabelKey: () => "Director" },
      "@/components/poster": { Poster: ({ src }: { src?: string }) => <img alt="" src={src} /> },
      "@/components/nudge": { TmdbNudge: () => <aside /> },
      "@/components/nothing-came": {
        NothingCame: ({ onRetry }: { onRetry: () => void }) => (
          <div role="alert">
            <button onClick={onRetry} />
          </div>
        ),
      },
      "@/components/row": {
        Row: ({ title, children }: { title: string; children: ReactNode }) => (
          <section aria-label={title}>{children}</section>
        ),
      },
      "@/components/pick-card": {
        PickCard: ({ meta }: { meta: { id: string } }) => <i data-card={meta.id} />,
      },
      "./person/ranked-person": { rankedPerson },
      "./person/filmography-rank": { rankByRating: () => [] },
      "./person/filmography-groups": {
        buildFilmography: () => ({ total: 0 }),
        signatureFilms: () => [],
      },
      "./person/use-collaborators": { useCollaborators: () => [] },
      "./person/person-utils": { dedupe: () => [], dedupeByMedia: () => [] },
    }),
  );
  return <PersonView personId={7} />;
}

const read = (document: Document) => ({
  name: document.querySelector("h1")?.textContent,
  photo: document.querySelector("img")?.getAttribute("src")?.split("/").at(-1),
  cards: [...document.querySelectorAll('[aria-label="Known For"] [data-card]')].map((el) =>
    el.getAttribute("data-card"),
  ),
  hint: document.querySelector("aside") !== null,
});

test("without a key the page shows what a ranking knows about the person", async () => {
  await withDomPage(async ({ document, render }) => {
    for (const lists of [
      [trending, ranked],
      [ranked, trending],
      [{ ...person, topTitles: null }, ranked],
    ]) {
      await render(personPage({ lists }));
      assert.deepEqual(read(document), {
        name: "Somebody Ranked",
        photo: "ranked.jpg",
        cards: ["tt0000001", "tt0000002"],
        hint: true,
      });
      assert.ok(document.body.textContent?.includes("Director"));
    }
  });
});

test("without a key a title that only TMDB knows has no card, the person stays", async () => {
  await withDomPage(async ({ document, render }) => {
    await render(personPage({ lists: [trending] }));
    const { name, photo, cards, hint } = read(document);
    assert.deepEqual([name, photo, hint], ["Somebody Ranked", "ranked.jpg", true]);
    assert.deepEqual(cards, []);
    assert.equal(document.querySelector('[aria-label="Known For"]'), null, "nor an empty row");
  });
});

test("with a key those titles open, so they stand there when TMDB does not know the person", async () => {
  await withDomPage(async ({ document, render }) => {
    await render(
      personPage({ key: "k", lists: [ranked, trending], answer: Promise.resolve(null) }),
    );
    assert.deepEqual(read(document).cards, ["tmdb:tv:8", "tmdb:tv:9", "tmdb:tv:10"]);
  });
});

test("name and photo stand there while TMDB is being asked, and TMDB has the last word", async () => {
  await withDomPage(async ({ document, render, act }) => {
    let tell: (person: unknown) => void = noop;
    const answer = new Promise((resolve) => (tell = resolve));
    await render(personPage({ key: "k", lists: [ranked], answer }));
    const waiting = { name: "Somebody Ranked", photo: "ranked.jpg", cards: [], hint: false };
    assert.deepEqual(read(document), waiting);
    await act(async () => tell(fromTmdb));
    const told = { name: "Somebody From TMDB", photo: "tmdb.jpg", cards: [], hint: false };
    assert.deepEqual(read(document), told);
  });
});

test("a person nobody knows stays unknown, and the page says what would help", async () => {
  await withDomPage(async ({ document, render }) => {
    await render(personPage({}));
    assert.deepEqual(read(document), { name: "Unknown", photo: undefined, cards: [], hint: true });
  });
});

test("a person TMDB could not send is not called unknown, and is asked for again", async () => {
  await withDomPage(async ({ document, render, act }) => {
    const again = () => document.querySelector<HTMLButtonElement>('[role="alert"] button');
    let came: unknown = null;
    let asked = 0;
    await render(personPage({ key: "k", ask: async () => ((asked += 1), came) }));
    assert.equal(read(document).name, "");
    assert.equal(again() === null, false);

    came = fromTmdb;
    await act(async () => again()!.click());
    assert.equal(asked, 2);
    assert.equal(read(document).name, "Somebody From TMDB");
    assert.equal(again() === null, true);
  });
});

test("what the rankings know stands there instead of a message", async () => {
  await withDomPage(async ({ document, render }) => {
    await render(personPage({ key: "k", lists: [ranked], answer: Promise.resolve(null) }));
    assert.equal(read(document).cards.length > 0, true);
    assert.equal(document.querySelector('[role="alert"]') === null, true);
  });
});

test("no message while TMDB is being asked, nor without a key", async () => {
  await withDomPage(async ({ document, render }) => {
    for (const options of [{ key: "k" }, {}]) {
      await render(personPage(options));
      assert.equal(document.querySelector('[role="alert"]') === null, true);
    }
  });
});

test("every ranking in memory is asked for the person", async () => {
  const answers: Record<string, unknown> = {
    "harbor-directing-all.json": [ranked],
    "trending-directing-all.json": [{ ...ranked, id: 8 }],
    "rising-directing-all.json": { list: [trending] },
  };
  const { fetchRankList, rankedPeople } = evaluateModule("src/lib/harbor-rank.ts", {
    "@/lib/idb-cache": {
      evictLocalPrefix: noop,
      idbCacheGet: async () => null,
      idbCacheSet: async () => {},
    },
    "./config/endpoints": { HARBOR_API_BASE: "https://harbor.test" },
    "./safe-fetch": {
      safeFetch: async (url: string) => ({
        ok: true,
        headers: new Headers(),
        json: async () => answers[url.split("/").at(-1)!],
      }),
    },
  });
  assert.deepEqual(rankedPeople(7), []);
  for (const source of ["harbor", "trending", "rising"]) {
    await fetchRankList(source, "Directing", null);
  }
  assert.deepEqual(rankedPeople(7), [ranked, trending]);
});
