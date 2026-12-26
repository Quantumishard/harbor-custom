import assert from "node:assert/strict";
import test from "node:test";
import type { Meta } from "../src/lib/cinemeta.ts";
import { evaluateModule, withDomPage, type DomPage } from "./helpers/module-dom.ts";

const CAP = 24;
const title = (name: string) => ({ id: `kitsu:${name}`, type: "series", name }) as Meta;
const titles = (kind: string, count: number) =>
  Array.from({ length: count }, (_, i) => title(`${kind}${i}`));
const names = (metas: Meta[]) => metas.map((m) => m.name).join(" ");

type Shelf = {
  page: DomPage;
  /** The names in the row. */
  row: () => string;
  /** Ranks again, and this is what it finds. */
  rank: (found: Meta[]) => Promise<void>;
  show: (props: { genres?: number[]; recs?: Meta[] }) => Promise<void>;
  /** Mounts the page again, as after a while in a title. */
  back: (person?: string) => Promise<void>;
  /** Mounts the page as the menu does. */
  visit: () => Promise<void>;
  countries: () => Set<string | undefined>;
  /** From now on the countries come only when this answers. */
  askCountries: () => () => Promise<void>;
  /** What the page was told at each drawing. */
  ended: boolean[];
  /** Do the rows below still wait for the picks? */
  pending: () => boolean;
  /** From now on every question fails. */
  breakDown: () => void;
  wait: (ms: number) => Promise<void>;
  watch: (id: string) => Promise<void>;
  markWatched: (id: string) => void;
  vote: (id: string) => Promise<void>;
  switchProfile: (id: string) => Promise<void>;
  recorded: string[][];
};

async function shelf(run: (it: Shelf) => Promise<void>) {
  await withDomPage(async (page) => {
    const previous = globalThis.localStorage;
    Object.defineProperty(globalThis, "localStorage", {
      value: page.window.localStorage,
      configurable: true,
      writable: true,
    });
    let found: Meta[] = [];
    let broken = false;
    let pending = false;
    let ranked = false;
    let profile = "one";
    let props = { returning: false, genres: [] as number[], recs: [] as Meta[] };
    const ended: boolean[] = [];
    let countries: Promise<void> = Promise.resolve();
    let picks: Meta[] = [];
    const watched = new Set<string>();
    const voted = new Set<string>();
    const recorded: string[][] = [];
    const onPlayback = new Set<() => void>();
    const onPrefs = new Set<() => void>();
    const listen = (set: Set<() => void>) => (listener: () => void) => {
      set.add(listener);
      return () => set.delete(listener);
    };
    const none = async () => [];
    const { useAnimeTopPicks } = evaluateModule("src/lib/use-anime-top-picks.ts", {
      "@/lib/active-profile-id": { activeScopedProfileId: () => profile },
      "@/lib/anime-filter": {
        enrichAnimeCountry: async (metas: Meta[]) => {
          await countries;
          return metas.map((m) => ({ ...m, country: "JP" }));
        },
      },
      "@/lib/addons-store/adult-filter": {
        adultContentHidden: () => true,
        isAdultAnime: (m: Meta) => m.name.startsWith("adult"),
      },
      "@/lib/discover/store": { subscribe: () => () => {} },
      "@/lib/feed/preferences": {
        getDownvotedIds: () => voted,
        getUpvotedIds: () => new Set(),
        subscribePrefs: listen(onPrefs),
      },
      "@/lib/platform": { isTvBuild: () => false },
      "@/lib/playback-history": {
        recentlyPlayed: () => ({ ids: watched, titles: new Set() }),
        subscribePlayback: listen(onPlayback),
        watchTitleKey: (name: string) => name,
      },
      "@/lib/providers/jikan": {
        animeFranchiseKey: (name: string) => name,
        jikanByGenre: none,
        jikanNewReleases: none,
        jikanTopAiring: () => {
          if (broken) throw new Error("down");
          return Promise.resolve(found);
        },
        jikanTopAnime: none,
        jikanTopPopular: none,
        stripFranchiseSuffix: (name: string) => name,
      },
      "@/lib/providers/kitsu": { kitsuRelated: none, parseKitsuId: () => null },
      "@/lib/use-watch-history-recs": { malIdForItem: async () => null },
      "@/lib/anime-top-picks-utils": {
        animeSeedGenres: (genres: number[]) => genres,
        buildExclusion: () => ({ skip: (m: Meta) => voted.has(m.id) || watched.has(m.id) }),
        dayIndex: () => 1,
        finishedFranchises: () => ({ seeds: [], franchises: new Set() }),
        pageFor: () => 1,
        rankPicks: (all: Map<string, { meta: Meta }>, _seed: number, limit: number) =>
          [...all.values()].map((entry) => entry.meta).slice(0, limit),
        recordShownPicks: (keys: string[]) => recorded.push(keys),
        scorePick: () => 1,
        visitPickLists: async (
          groups: [string, Meta[][]][],
          visit: (m: Meta, source: string) => void,
        ) => {
          for (const [source, lists] of groups)
            for (const list of lists) for (const m of list) visit(m, source);
        },
      },
    });
    function Row() {
      const shown = useAnimeTopPicks({
        libItems: [],
        continueWatching: [],
        heroMetas: [],
        watchHistoryRecs: props.recs,
        favoriteGenres: props.genres,
        returning: props.returning,
      });
      picks = shown.picks;
      ended.push(shown.ended);
      pending = shown.pending;
      return null;
    }
    const wait = (ms: number) => page.act(() => new Promise((done) => setTimeout(done, ms)));
    const draw = async () => {
      await page.render(<Row />);
      await wait(20);
    };
    const mount = async (returning: boolean, person = profile) => {
      await page.render(<i />);
      profile = person;
      props = { ...props, returning, recs: [] };
      await draw();
    };
    const tell = async (set: Set<() => void>) => {
      await page.act(() => set.forEach((listener) => listener()));
      // A change of taste starts a ranking a little later.
      await wait(650);
    };
    try {
      await run({
        page,
        row: () => names(picks),
        rank: async (next) => {
          found = next;
          if (!ranked) {
            ranked = true;
            return draw();
          }
          await tell(onPlayback);
        },
        show: async (next) => {
          props = { ...props, ...next };
          await draw();
        },
        back: (person) => mount(true, person),
        visit: () => mount(false),
        ended,
        pending: () => pending,
        breakDown: () => {
          broken = true;
        },
        wait,
        countries: () => new Set(picks.map((m) => m.country)),
        askCountries: () => {
          let answer = () => {};
          countries = new Promise((done) => (answer = done));
          return () => page.act(async () => answer());
        },
        markWatched: (id) => {
          watched.add(id);
        },
        watch: (id) => {
          watched.add(id);
          return tell(onPlayback);
        },
        vote: (id) => {
          voted.add(id);
          return tell(onPrefs);
        },
        switchProfile: (id) => {
          profile = id;
          return draw();
        },
        recorded,
      });
    } finally {
      Object.defineProperty(globalThis, "localStorage", {
        value: previous,
        configurable: true,
        writable: true,
      });
    }
  });
}

test("the picks in front of the reader stay when a fresh ranking comes", () =>
  shelf(async ({ row, rank }) => {
    const first = titles("first", CAP);
    await rank(first);
    assert.equal(row(), names(first));
    await rank(titles("second", CAP));
    assert.equal(row(), names(first));
  }));

test("Back shows the row as one left it, a new visit the fresh ranking", () =>
  shelf(async ({ row, rank, back, visit }) => {
    const first = titles("first", CAP);
    const second = titles("second", CAP);
    await rank(first);
    await rank(second);
    await back();
    assert.equal(row(), names(first));
    await back();
    assert.equal(row(), names(first));
    await visit();
    assert.equal(row(), names(second));
  }));

test("a title finished while the page was away is gone on Back and its place filled at the end", () =>
  shelf(async ({ row, rank, back, markWatched }) => {
    await rank(titles("first", CAP));
    await rank([...titles("second", 3), ...titles("first", CAP)]);
    markWatched("kitsu:first3");
    await back();
    const left = titles("first", CAP).filter((m) => m.name !== "first3");
    assert.equal(row(), names([...left, title("second0")]));
  }));

test("Back shows nothing of another profile", () =>
  shelf(async ({ row, rank, back, switchProfile }) => {
    await rank(titles("first", CAP));
    await rank(titles("theirs", CAP));
    await switchProfile("two");
    await rank([]);
    await back();
    assert.match(row(), /^theirs0 /);
    await back("one");
    assert.equal(row(), "");
  }));

test("the picks come with their countries, so that none is taken out in front of the reader", () =>
  shelf(async ({ row, rank, countries, askCountries, visit, ended }) => {
    const first = titles("first", CAP);
    const answer = askCountries();
    await rank(first);
    assert.equal(row(), "");
    assert.equal(ended.at(-1), false);
    await answer();
    assert.equal(row(), names(first));
    assert.deepEqual([...countries()], ["JP"]);
    askCountries();
    await visit();
    assert.deepEqual([...countries()], ["JP"], "the stored ones know theirs");
  }));

test("it is told when the first ranking is over, also when it found nothing", () =>
  shelf(async ({ row, rank, ended }) => {
    await rank([]);
    assert.equal(row(), "");
    assert.equal(ended[0], false);
    assert.equal(ended.at(-1), true);
  }));

test("the rows below wait for the picks, but not for long", () =>
  shelf(async ({ rank, askCountries, pending, ended, wait }) => {
    const answer = askCountries();
    await rank(titles("first", CAP));
    assert.equal(pending(), true);
    await wait(2100);
    assert.equal(pending(), false);
    assert.equal(ended.at(-1), false);
    await answer();
    assert.equal(ended.at(-1), true);
  }));

test("a ranking that breaks down is over too", () =>
  shelf(async ({ rank, breakDown, pending, ended }) => {
    breakDown();
    await rank([]);
    assert.equal(ended.at(-1), true);
    assert.equal(pending(), false);
  }));

test("a watched or a voted title leaves at once and its place is filled at the end", () =>
  shelf(async ({ row, rank, watch, vote, recorded }) => {
    await rank(titles("first", CAP + 2));
    await watch("kitsu:first3");
    await vote("kitsu:first5");
    const expected = names(
      titles("first", CAP + 2).filter((m) => m.name !== "first3" && m.name !== "first5"),
    );
    assert.equal(row(), expected);
    assert.deepEqual(recorded.at(-1), ["first25"], "the others were there already");
  }));

test("other favourite genres and another profile show their picks at once", () =>
  shelf(async ({ row, rank, show, switchProfile }) => {
    await rank(titles("first", CAP));
    const second = titles("second", CAP);
    await rank(second);
    await show({ genres: [1] });
    assert.equal(row(), names(second));
    await rank(titles("third", CAP));
    assert.equal(row(), names(second));
    await switchProfile("two");
    assert.match(row(), /^third0 /);
  }));

test("the next visit starts with the fresh ranking, and with nothing hidden or of another profile", () =>
  shelf(async ({ row, rank, visit, switchProfile }) => {
    await rank(titles("first", CAP));
    await rank([title("adult"), ...titles("second", CAP)]);
    await visit();
    assert.match(row(), /^second0 /);
    await rank([]);
    await switchProfile("two");
    assert.equal(row(), "");
  }));

test("picks made before the own library is there give way to the right ones", () =>
  shelf(async ({ row, rank, show, switchProfile }) => {
    await rank(titles("anyone", CAP));
    await show({ recs: titles("mine", 2) });
    assert.match(row(), /^mine0 mine1 anyone0 /);
    // The library of the last profile is still there for a moment.
    await switchProfile("two");
    await show({ recs: titles("theirs", 2) });
    assert.match(row(), /^theirs0 theirs1 anyone0 /);
  }));

test("later on, new recommendations wait like any other ranking", (t) =>
  shelf(async ({ row, rank, show, switchProfile }) => {
    const first = titles("first", CAP);
    await rank(first);
    const now = performance.now();
    t.mock.method(performance, "now", () => now + 20_000);
    await show({ recs: titles("mine", 2) });
    assert.equal(row(), names(first));
    // Another profile has its own time to settle.
    await switchProfile("two");
    await show({ recs: titles("theirs", 2) });
    assert.match(row(), /^theirs0 theirs1 /);
  }));

test("what the last visit left stays when the library arrives", () =>
  shelf(async ({ row, rank, show, visit }) => {
    const first = titles("first", CAP);
    await rank(first);
    await visit();
    await show({ recs: titles("mine", 2) });
    assert.equal(row(), names(first));
  }));

test("another profile never sees the picks of the last one, not even without internet", () =>
  shelf(async ({ row, rank, switchProfile }) => {
    await rank(titles("first", CAP));
    await rank([]);
    await switchProfile("two");
    assert.equal(row(), "");
  }));

test("nothing found, such as without internet, takes nothing away", () =>
  shelf(async ({ row, rank, visit }) => {
    const first = titles("first", CAP);
    await rank(first);
    await rank([]);
    assert.equal(row(), names(first));
    await visit();
    assert.equal(row(), names(first));
  }));

test("only picks that were in the row count as shown", () =>
  shelf(async ({ rank, visit, recorded }) => {
    await rank(titles("first", CAP));
    await rank(titles("second", CAP));
    assert.ok(!recorded.flat().includes("second0"));
    assert.ok(recorded.flat().includes("first0"));
    await visit();
    assert.ok(recorded.flat().includes("second0"));
  }));
