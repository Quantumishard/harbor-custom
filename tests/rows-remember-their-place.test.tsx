import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import type { ReactElement } from "react";
import ts from "typescript";
import { turns } from "./helpers/flaky-service.ts";
import { evaluateModule, withDomPage, type DomPage } from "./helpers/module-dom";
import { withEmptyParts } from "./helpers/scroll-page";

/** Rows that begin at their left end again on purpose, or that nobody can leave by a card. */
const WITHOUT: Record<string, string> = {
  "src/components/anime-hero.tsx": "loading boxes",
  "src/components/feed-shelf.tsx": "loading boxes",
  "src/views/manga/manga-browse/all-extensions.tsx": "loading boxes",
};

test("every row of cards remembers how far it was moved sideways", () => {
  const without = new Map<string, number>();
  for (const folder of ["src/components", "src/views"]) {
    for (const name of readdirSync(folder, { recursive: true }) as string[]) {
      if (!name.endsWith(".tsx")) continue;
      const file = `${folder}/${name.replaceAll("\\", "/")}`;
      const text = readFileSync(file, "utf8");
      const known = ["FilmRow", "ArrowedScrollRow"];
      if (/import \{[^}]*\bRow\b[^}]*\} from "(@\/components|\.)\/row"/.test(text))
        known.push("Row");
      const visit = (node: ts.Node) => {
        if (
          (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) &&
          known.includes(node.tagName.getText()) &&
          !node.attributes.properties.some((prop) => prop.name?.getText() === "scrollKey")
        ) {
          without.set(file, (without.get(file) ?? 0) + 1);
        }
        ts.forEachChild(node, visit);
      };
      visit(ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX));
    }
  }
  assert.deepEqual(
    [...without].sort(),
    Object.keys(WITHOUT)
      .sort()
      .map((file) => [file, 1]),
  );
});

const TITLES = Array.from({ length: 20 }, (_, i) => ({
  id: `tmdb:${i}`,
  name: `${i}`,
  poster: "p",
}));
const STUDIO = { kind: "studio", mediaType: "movie", id: 174, name: "Warner Bros. Pictures" };

/** Draws a part of a page and gives back the keys its rows had, one after the other. */
async function keysOf(file: string, draw: (part: Record<string, any>) => ReactElement[]) {
  const keys: unknown[] = [];
  await withDomPage(async (page: DomPage) => {
    const part = evaluateModule(
      file,
      withEmptyParts({
        "@/components/row": {
          usePosterRow: () => ({ shape: "portrait" }),
          Row: ({ scrollKey }: { scrollKey?: string }) => {
            if (keys.at(-1) !== scrollKey || keys.length === 0) keys.push(scrollKey);
            return null;
          },
        },
        "@/lib/feed/seen-ids": {
          useDedupOnSeenIds: () => same,
          useClaimSeenIds: () => same,
        },
        "@/lib/i18n": { useT: () => (text: string) => text, useUiLanguage: () => "en" },
        "@/lib/providers/tmdb": {
          tmdbDiscover: async () => TITLES,
          tmdbResolveKeywordIds: async () => [7],
          tmdbPersonIdByName: async () => 1,
          tmdbPerson: async () => ({ profilePath: null }),
        },
        "@/lib/settings": { useSettings: () => settings },
        "@/lib/view": { useView: () => ({}) },
        "./filter-key": evaluateModule("src/views/filter/filter-key.ts", {}),
        "./spotlight-gate": evaluateModule("src/views/filter/spotlight-gate.ts", {}),
      }),
    );
    for (const element of draw(part)) await page.render(element);
  });
  return keys;
}
const same = <T,>(titles: T) => titles;
const settings = { settings: { tmdbKey: "a key" } };

test("a row begins to remember with its titles, the loading boxes do not use the place up", async () => {
  const rail = { kind: "standard", id: "popular", title: "", kicker: "", params: {} };
  assert.deepEqual(
    await keysOf("src/views/filter/rail-section.tsx", ({ RailSection }) => [
      <RailSection filter={STUDIO} rail={rail} />,
    ]),
    [undefined, `filter:studio:movie:${STUDIO.id}:popular`],
  );
  const topic = { id: "heists", title: "", kicker: "", keywords: [] };
  assert.deepEqual(
    await keysOf("src/views/filter/topic-section.tsx", ({ TopicSection }) => [
      <TopicSection topic={topic} mediaType="movie" scrollKey="crime:heists" />,
    ]),
    [undefined, "crime:heists"],
  );
  const people = [{ id: 1, name: "One" }];
  assert.deepEqual(
    await keysOf("src/views/award/people-rail.tsx", ({ PeopleRail }) => [
      <PeopleRail title="" people={[]} loading tint="" scrollKey="award:oscar:actors" />,
      <PeopleRail
        title=""
        people={people}
        loading={false}
        tint=""
        scrollKey="award:oscar:actors"
      />,
    ]),
    [undefined, "award:oscar:actors"],
  );
});

test("each studio has places of its own", async () => {
  const stats = { grossing: TITLES, franchises: TITLES, longest: TITLES };
  const keys = await keysOf("src/views/filter/brand-rails.tsx", (rails) =>
    [STUDIO, { ...STUDIO, name: "A24", id: 41077 }].flatMap((filter) =>
      [rails.BoxOfficeRail, rails.FranchisesRail, rails.LongestRunningRail].map((Rail, i) => (
        <Rail key={`${filter.name}${i}`} filter={filter} stats={stats} />
      )),
    ),
  );
  assert.equal(new Set(keys).size, 6);
  assert.ok(!keys.includes(undefined));
});

test("each row on a person's page has a place of its own", () =>
  withDomPage(async (page) => {
    const groups = ["movies", "shows", "directing", "writing", "producing", "cinematography"];
    groups.push("editing", "productionDesign", "costume", "otherCrew");
    const film = Object.fromEntries(groups.map((group) => [group, [{}]]));
    const person = { knownForDepartment: "Acting", cast: [{}], crew: [] };
    const keys: string[] = [];
    const row = ({ scrollKey }: { scrollKey: string }) => {
      keys.push(scrollKey);
      return null;
    };
    const { PersonView } = evaluateModule(
      "src/views/person.tsx",
      withEmptyParts({
        "@/components/row": { Row: row },
        "./person/film-row": { FilmRow: row },
        "./person/collaborator-rail": { CollaboratorRail: row },
        "./person/top-performances-row": { TopPerformancesRow: row },
        "./person/ranked-person": { rankedPerson: () => ({ titles: TITLES }) },
        "./person/filmography-rank": { TOP_PERFORMANCE_MIN: 1, rankByRating: () => [{}] },
        "./person/filmography-groups": {
          buildFilmography: () => ({ ...film, total: 1, shownTotal: 1 }),
          signatureFilms: () => [],
        },
        "./person/person-utils": { dedupe: same, dedupeByMedia: same },
        "@/lib/awards-history": { mergeBundledPersonAwards: () => [] },
        "@/lib/i18n": { useT: () => (text: string) => text },
        "@/lib/movie-watched": { subscribeMovieWatched: () => () => {} },
        "@/lib/providers/tmdb": { tmdbPersonCached: (id: number) => (id > 8 ? null : person) },
        "@/lib/providers/wikidata": { awardSummary: () => [] },
        "@/lib/rankings": { useRankings: () => ({ rank: () => null }) },
        "@/lib/tmdb-page-settings": { useTmdbPageSettings: () => ({ tmdbKey: "" }) },
        "@/lib/top-rank-modal": { useTopRankModal: () => ({}) },
        "@/lib/view": { useScrollMemory: () => {}, useView: () => ({}) },
      }),
    );
    // Two people of TMDB with every kind of row, and two that only a ranking knows.
    const seen = [];
    for (const id of [7, 8, 9, 10]) {
      keys.length = 0;
      await page.render(<PersonView key={id} personId={id} />);
      seen.push(...new Set(keys));
      assert.ok(!keys.includes(undefined as never));
    }
    assert.equal(seen.length, 4 * 13);
    assert.equal(new Set(seen).size, seen.length);
  }));

test("a row with arrows of its own is found where it was left, in both directions", () =>
  withDomPage(async (page) => {
    const places = new Map<string, number>();
    const proto = page.window.HTMLElement.prototype;
    Object.defineProperties(proto, {
      clientWidth: { configurable: true, get: () => 600 },
      scrollWidth: { configurable: true, get: () => 2400 },
    });
    Object.assign(globalThis, {
      getComputedStyle: page.window.getComputedStyle.bind(page.window),
      ResizeObserver: class {
        observe() {}
        disconnect() {}
      },
    });
    const view = {
      rememberRowScroll: (key: string, left: number) => void places.set(key, left),
      recallRowScroll: (key: string) => places.get(key) ?? null,
    };
    const { ArrowedScrollRow } = evaluateModule(
      "src/components/arrowed-scroll-row.tsx",
      withEmptyParts({
        "@/lib/horizontal-scroll": evaluateModule("src/lib/horizontal-scroll.ts", {}),
        "@/lib/i18n": { useT: () => (text: string) => text, useUiLanguage: () => "en" },
        "@/lib/view": { useViewActions: () => view },
      }),
    );
    const track = () => page.document.querySelector<HTMLElement>(".overflow-x-auto")!;
    const open = (scrollKey: string) =>
      page.render(<ArrowedScrollRow scrollKey={scrollKey}>{null}</ArrowedScrollRow>);
    for (const direction of ["ltr", "rtl"]) {
      places.clear();
      page.document.documentElement.dir = direction;
      page.document.body.style.direction = direction;
      const left = direction === "rtl" ? -450 : 450;
      await open("ratings");
      assert.equal(track().scrollLeft, 0);
      track().scrollLeft = left;
      await page.act(() => void track().dispatchEvent(new page.window.Event("scroll")));
      await page.render(<p>a title</p>);
      await open("ratings");
      assert.equal(track().scrollLeft, left, direction);
      await open("films");
      assert.equal(track().scrollLeft, 0, "another row in its place begins at its beginning");
      await page.render(<p>a title</p>);
    }
  }));

/** A real row whose track is as wide as its cards; `draw` gives it cards, `place` is what is kept. */
const withRow = (
  sideways: number,
  run: (row: {
    draw: (cards: number, scrollKey?: string) => Promise<void>;
    track: () => HTMLElement;
    move: (left: number) => Promise<void>;
    reset: () => Promise<void>;
  }) => Promise<void>,
) =>
  withDomPage(async (page) => {
    Object.assign(globalThis, {
      requestAnimationFrame: setImmediate,
      cancelAnimationFrame: clearImmediate,
    });
    const proto = page.window.HTMLElement.prototype;
    // A track is as wide as its cards, and the browser holds the row within it.
    Object.defineProperties(proto, {
      clientWidth: { configurable: true, get: () => 1000 },
      scrollWidth: {
        configurable: true,
        get(this: HTMLElement) {
          return Math.max(1000, this.childElementCount * 170);
        },
      },
    });
    const { Row } = evaluateModule(
      "src/components/row.tsx",
      withEmptyParts({
        "@/lib/i18n": { useT: () => (text: string) => text, useUiLanguage: () => "en" },
        "@/lib/settings": {
          useSettings: () => ({ settings: { posterScale: 1, rowTitleScale: 1 } }),
        },
        "@/lib/view": {
          useViewActions: () => ({
            rememberRowScroll: (_: string, left: number) => void (sideways = left),
            recallRowScroll: () => sideways,
          }),
        },
        "@/lib/visibility": {
          observeResize: (_: Element, tell: (rect: object) => void) => {
            tell({ width: 1000, height: 240 });
            return () => {};
          },
          observeWithin: () => () => {},
        },
      }),
    );
    const draw = async (cards: number, scrollKey?: string) => {
      await page.render(
        <Row title="Trending" scrollKey={scrollKey}>
          {Array.from({ length: cards }, (_, i) => (
            <i key={`${scrollKey}${i}`} />
          ))}
        </Row>,
      );
      await page.act(turns);
    };
    const track = () => page.document.querySelector<HTMLElement>(".harbor-row-track")!;
    const reset = () =>
      page.act(async () => {
        const detail = { prefix: "genre" };
        page.window.dispatchEvent(
          new page.window.CustomEvent("harbor:reset-row-scrolls", { detail }),
        );
        await turns();
      });
    const move = (left: number) =>
      page.act(() => {
        track().scrollLeft = left;
        track().dispatchEvent(new page.window.Event("scroll"));
      });
    await run({ draw, track, move, reset });
  });

test("titles that come, go and come again find the row where it was left", () =>
  withRow(337, async ({ draw, track }) => {
    await draw(5);
    await draw(20, "genre:trending");
    assert.equal(track().scrollLeft, 337);
    await draw(5);
    track().scrollLeft = 0;
    await draw(28, "genre:trending");
    assert.equal(track().scrollLeft, 337);
  }));

test("a row that loads more as one moves it comes back to a place beyond its first titles", () =>
  withRow(5000, async ({ draw, track }) => {
    await draw(20, "genre:trending");
    assert.equal(track().scrollLeft, 2400, "as far as the first titles reach");
    await draw(30, "genre:trending");
    assert.equal(track().scrollLeft, 4100);
    await draw(40, "genre:trending");
    assert.equal(track().scrollLeft, 5000, "and then where it was left");
    await draw(50, "genre:trending");
    assert.equal(track().scrollLeft, 5000);
  }));

test("a row one has moved oneself does not run on when more titles come", () =>
  withRow(5000, async ({ draw, move, track }) => {
    await draw(20, "genre:trending");
    await move(1700);
    await draw(40, "genre:trending");
    assert.equal(track().scrollLeft, 1700);
    await move(2400);
    await draw(50, "genre:trending");
    assert.equal(track().scrollLeft, 2400, "nor later, from the place it had stood at");
  }));

test("a page that begins anew lets go of the place its rows still wanted to reach", () =>
  withRow(5000, async ({ draw, reset, track }) => {
    await draw(4, "genre:trending");
    assert.equal(track().scrollLeft, 0, "four titles do not fill the row");
    await reset();
    // A press that moves nothing, such as the one that opens a title.
    track().dispatchEvent(new Event("pointerdown"));
    await draw(50, "genre:trending");
    assert.equal(track().scrollLeft, 0);
  }));
