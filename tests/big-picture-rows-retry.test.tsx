import assert from "node:assert/strict";
import test from "node:test";
import "./_indexeddb-stub.ts";
import * as progressive from "../src/lib/progressive-rows.ts";
import { bpHomeCacheLoad, bpHomeCacheSave } from "../src/views/big-picture/bp-home-cache.ts";
import { evaluateModule, quietImports, withDomPage } from "./helpers/module-dom.ts";
import { LATER, cacheParts, flaky, stopClock, turns } from "./helpers/flaky-service.ts";

type Page = { rows: { key: string }[]; hero: unknown[]; loading: boolean; failed: boolean };
const film = (id: string) => ({ id, name: id, poster: id, background: id });
const films = (n: number) => [1, 2, 3, 4].map((i) => film(`${n}${i}`));
const row = (key: string) => ({ key, type: "movie", name: key, metas: [film(key)] });
const settings = {
  tmdbKey: "key",
  region: "US",
  homeMode: "",
  homeRows: {},
  hideContent: { adult: false },
};
const none = { rows: [], hero: [] };

/** What stands on the page: its rows, or how far it is. */
const shown = (page: Page) =>
  page.rows.map((r) => r.key).join(" ") ||
  (page.loading ? "loading" : page.failed ? "failed" : "empty");

type Visits = {
  /** Opens the page anew, lets it load, and gives what it shows. */
  visit: () => Promise<string>;
  /** Everything the page draws while `happens` and what follows it take place. */
  during: (happens: () => void) => Promise<string[]>;
  close: () => Promise<void>;
  /** Harbor is started again: nothing is left in memory. */
  restart: () => void;
};

const visits = (
  t: any,
  file: string,
  use: (module: Record<string, any>) => Page,
  mocks: Record<string, unknown>,
  look: (visit: Visits["visit"], more: Visits) => Promise<void>,
) =>
  withDomPage(async ({ render, act, window }) => {
    stopClock(t, window);
    const same = (list: unknown[]) => list;
    const start = () =>
      evaluateModule(
        file,
        quietImports({
          ...cacheParts,
          "@/lib/settings": { useSettings: () => ({ settings }) },
          "@/lib/auth": { useAuth: () => ({ authKey: null }) },
          "@/lib/anime-hide": { useHideAnimeRows: same, useHideAnimeMetas: same },
          ...mocks,
        }),
      );
    let module = start();
    let drawn: string[] = [];
    const View = () => {
      drawn.push(shown(use(module)));
      return null;
    };
    let count = 0;
    const visit = async () => {
      await render(<View key={(count += 1)} />);
      await act(turns);
      return drawn.at(-1)!;
    };
    await look(visit, {
      visit,
      during: async (happens) => {
        drawn = [];
        await act(async () => {
          happens();
          await turns();
        });
        return drawn;
      },
      close: () => render(<></>),
      restart: () => {
        module = start();
      },
    });
  });

/** Who is in front of the television, and whether Harbor was told that their add-ons changed. */
const household = (first: string) => {
  const ears = new Set<() => void>();
  const tell = () => ears.forEach((hear) => hear());
  const house = {
    account: null as string | null,
    tell,
    comes: (person: string) => {
      owner = person;
      tell();
    },
    mocks: {
      "@/lib/auth": {
        useAuth: () => ({ user: house.account && { _id: house.account }, authKey: house.account }),
      },
      "@/lib/addon-store": {
        installedAddonsOwner: () => owner,
        subscribeInstalledAddons: (hear: () => void) => {
          ears.add(hear);
          return () => ears.delete(hear);
        },
      },
    },
  };
  let owner = first;
  return house;
};

const home = (
  t: any,
  tmdb: ReturnType<typeof flaky>,
  more: {
    cinemeta?: unknown;
    addons?: ReturnType<typeof flaky>;
    lastTime?: unknown;
    house?: ReturnType<typeof household>;
  },
  look: (visit: Visits["visit"], saved: unknown[], page: Visits) => Promise<void>,
) => {
  const saved: unknown[] = [];
  const mocks = {
    ...(more.house ?? household("one")).mocks,
    "@/views/home/home-rows": {
      buildTmdbRows: tmdb.fetch,
      buildTmdbSpecs: () => [],
      buildCinemetaRows: async () => more.cinemeta ?? none,
      isStreamingServiceRow: () => false,
      mergeRows: (base: unknown[], addons: unknown[]) => [...base, ...addons],
    },
    "@/views/anime": { isAnimeRow: () => false },
    "@/lib/addons": {
      // As the real one it never rejects: it says how many did not answer.
      loadAddonRows: async (_: unknown, opts: { onFailed?: (failed: number) => void }) => {
        const rows = (await more.addons?.fetch("add-ons")) ?? [];
        opts.onFailed?.(rows.failed ?? 0);
        return rows;
      },
    },
    "@/lib/home-customization": { applyHomeRowCustomization: (rows: unknown[]) => rows },
    "./bp-home-cache": {
      peekBpHomeCache: () => null,
      bpHomeCacheLoad: async () => saved.at(-1) ?? more.lastTime ?? null,
      bpHomeCacheSave: async (_key: string, built: unknown) => void saved.push(built),
    },
    "./use-bp-extra-rows": { useBpExtraRows: () => ({ before: [], after: [] }) },
  };
  return visits(
    t,
    "src/views/big-picture/use-bp-catalog.ts",
    (module) => module.useBpCatalog(),
    mocks,
    (visit, page) => look(visit, saved, page),
  );
};
/** What the add-ons gave when one more of them did not answer. */
const failing = (...rows: unknown[]) => Object.assign(rows, { failed: 1 });
const built = (keys: string[], failed = 0, missing = 0) => ({
  rows: keys.map(row),
  hero: [],
  failed,
  missing,
});

test("Home that found nothing says so again, and builds again after a minute", (t) => {
  const tmdb = flaky(new Error("offline"), built(["a", "b"]));
  return home(t, tmdb, {}, async (visit) => {
    assert.equal(await visit(), "failed");
    t.mock.timers.tick(LATER);
    assert.equal(await visit(), "a b");
    t.mock.timers.tick(LATER);
    assert.equal(await visit(), "a b");
    assert.equal(tmdb.asked.length, 2, "a whole Home is kept");
  });
});

test("Home keeps the rows of last time when nothing answers", (t) =>
  home(
    t,
    flaky(built([])),
    { lastTime: { rows: [row("old")], hero: [] } },
    async (visit, saved) => {
      assert.equal(await visit(), "old");
      assert.deepEqual(saved, []);
    },
  ));

test("live add-ons appear below saved general rows when both providers fail", (t) =>
  home(
    t,
    flaky(built([])),
    { lastTime: built(["old"]), addons: flaky(failing(row("live"))) },
    async (visit, saved) => {
      assert.equal(await visit(), "old live");
      t.mock.timers.tick(LATER);
      assert.deepEqual(saved, []);
    },
  ));

test("Home gets the rows that failed at the next visit after a minute", (t) => {
  const tmdb = flaky(built(["a"], 1), built(["a", "b"]));
  return home(t, tmdb, {}, async (visit) => {
    assert.equal(await visit(), "a");
    assert.equal(await visit(), "a");
    assert.equal(tmdb.asked.length, 1, "not again within the minute");
    t.mock.timers.tick(LATER);
    assert.equal(await visit(), "a b");
  });
});

test("Home asks once more for a row that came empty, and then takes it for empty", (t) => {
  const tmdb = flaky(built(["a"], 0, 1));
  return home(t, tmdb, {}, async (visit) => {
    for (let i = 0; i < 4; i += 1) {
      assert.equal(await visit(), "a");
      t.mock.timers.tick(LATER);
    }
    assert.equal(tmdb.asked.length, 2);
  });
});

test("Home built from Cinemeta in place of TMDB goes back to TMDB", (t) => {
  const tmdb = flaky(new Error("offline"), built(["a"]));
  return home(t, tmdb, { cinemeta: built(["cinemeta"]) }, async (visit) => {
    assert.equal(await visit(), "cinemeta");
    t.mock.timers.tick(LATER);
    assert.equal(await visit(), "a");
  });
});

test("the rows of the add-ons come back too, and are not lost to a later failure", (t) => {
  const addons = flaky(failing(row("x")), [row("x"), row("y")], failing());
  const tmdb = flaky(built(["a"]), built(["a"], 1), built(["a", "b"]));
  return home(t, tmdb, { addons }, async (visit) => {
    assert.equal(await visit(), "a x");
    assert.equal(await visit(), "a x");
    assert.equal(addons.asked.length, 1, "not again within the minute");
    t.mock.timers.tick(LATER);
    assert.equal(await visit(), "a x y");
    t.mock.timers.tick(6 * LATER);
    assert.equal(await visit(), "a x y");
    assert.equal(addons.asked.length, 3);
  });
});

test("a Home that is left before its add-ons have answered gets their rows next time", (t) => {
  const addons = flaky(() => new Promise(() => {}), [row("x")]);
  return home(t, flaky(built(["a"])), { addons }, async (visit) => {
    assert.equal(await visit(), "a");
    assert.equal(await visit(), "a x");
  });
});

test("an add-on that is removed goes, also when another one does not answer just then", (t) => {
  const house = household("she");
  const addons = flaky([row("x"), row("y")], failing());
  return home(t, flaky(built(["a"])), { addons, house }, async (visit, _saved, page) => {
    assert.equal(await visit(), "a x y");
    assert.equal((await page.during(house.tell)).at(-1), "a");
  });
});

test("a poorer answer never takes the place of a fuller Home", (t) => {
  const seven = ["a", "b", "c", "d", "e", "f", "g"];
  const tmdb = flaky(
    built(seven, 0, 1),
    built(["a"], 0, 7),
    new Error("offline"),
    new Error("offline"),
    built([...seven, "h"]),
  );
  const cinemeta = built(["c1", "c2", "c3", "c4", "c5", "c6", "c7", "c8"]);
  return home(t, tmdb, { cinemeta }, async (visit, saved) => {
    const onDisk = () => (saved.at(-1) as Page).rows.length;
    for (const opening of ["first", "half down", "all down"]) {
      assert.equal(await visit(), seven.join(" "), opening);
      t.mock.timers.tick(16 * LATER);
    }
    assert.equal(await visit(), seven.join(" "));
    assert.equal(onDisk(), 7);
    t.mock.timers.tick(16 * LATER);
    assert.equal(await visit(), [...seven, "h"].join(" "));
    t.mock.timers.tick(LATER);
    assert.equal(onDisk(), 8);
  });
});

test("another person gets the general rows at once, and the rows of their own add-ons", (t) => {
  const house = household("she");
  const addons = flaky([row("hers")], [row("his")], [row("hers")]);
  return home(t, flaky(built(["a"])), { addons, house }, async (visit, _saved, page) => {
    assert.equal(await visit(), "a hers");
    const drawn = await page.during(() => house.comes("he"));
    assert.deepEqual([...new Set(drawn)], ["a", "a his"]);
    await page.close();
    house.comes("she");
    assert.equal(await visit(), "a hers");
  });
});

test("another account brings the rows of its add-ons at once, and takes them along", (t) => {
  const house = household("she");
  const addons = flaky(failing(row("first")), [row("second")], [row("third")], failing());
  return home(t, flaky(built(["a"])), { addons, house }, async (visit) => {
    for (const account of ["first", "second", "third"]) {
      house.account = account;
      assert.equal(await visit(), `a ${account}`);
    }
    house.account = "fourth";
    assert.equal(await visit(), "a");
  });
});

test("an add-on that is removed takes its rows along, also while Home is closed", (t) => {
  const house = household("she");
  const addons = flaky([row("x"), row("y")], [row("y")], []);
  return home(t, flaky(built(["a"])), { addons, house }, async (visit, _saved, page) => {
    assert.equal(await visit(), "a x y");
    const drawn = await page.during(house.tell);
    assert.deepEqual([...new Set(drawn)], ["a x y", "a y"], "in one step, with nothing gone");
    await page.close();
    house.tell();
    assert.equal(await visit(), "a");
  });
});

test("a changed add-on is asked for at once, also when a row has just failed", (t) => {
  const house = household("she");
  const addons = flaky(failing(), [row("new")]);
  return home(t, flaky(built(["a"])), { addons, house }, async (visit, _saved, page) => {
    assert.equal(await visit(), "a");
    assert.equal((await page.during(house.tell)).at(-1), "a new");
  });
});

test("the Home of last time has the rows everyone gets, and nothing of the add-ons", (t) => {
  const house = household("she");
  const tmdb = flaky(built(["a"]), new Error("offline"));
  const addons = flaky([row("hers")], failing());
  return home(t, tmdb, { addons, house }, async (visit, saved, page) => {
    assert.equal(await visit(), "a hers");
    t.mock.timers.tick(LATER);
    assert.deepEqual(saved.at(-1), { rows: [row("a")], hero: [] });
    page.restart();
    assert.equal(await visit(), "a");
  });
});

test("the Home of last time is kept although its rows can fetch more", async () => {
  const more = { ...row("a"), page: 1, hasMore: true, fetcher: async () => [film("b")] };
  await bpHomeCacheSave("key", { rows: [more], hero: [] } as never);
  const last = await bpHomeCacheLoad("key");
  assert.deepEqual(
    last?.rows.map((r) => r.key),
    ["a"],
  );
  assert.equal(await bpHomeCacheLoad("another key"), null);
});

const GENRES = 13;
const movies = (
  t: any,
  specs: Record<string, ReturnType<typeof flaky>>,
  cinemeta: ReturnType<typeof flaky>,
  look: (visit: () => Promise<string>) => Promise<void>,
) =>
  visits(
    t,
    "src/views/big-picture/use-bp-shows.ts",
    (module) => module.useBpCatalogPage("movies"),
    {
      "@/lib/progressive-rows": progressive,
      "@/lib/cinemeta": { topMovies: cinemeta.fetch },
      "@/lib/list-pager": { listPager: () => undefined },
      "@/lib/page-rows": {
        loadPageRows: () => ({ order: [], hidden: [], renamed: {} }),
        applyPageRows: (rows: unknown[]) => rows,
      },
      "@/lib/page-collection-rows": { useCollectionRowsForPage: () => [] },
      "@/views/home/hooks/use-pinned-rows": { usePinnedCatalogRows: () => [] },
      "@/views/movies/movie-specs": {
        buildMovieHero: async () => [film("hero")],
        rotateDaily: (list: unknown[]) => list,
        movieSpecs: () =>
          Object.entries(specs).map(([key, s]) => ({ key, title: key, fetcher: s.fetch })),
      },
    },
    look,
  );

test("a row of Movies that failed is asked for again, alone", (t) => {
  const specs = { a: flaky(films(1)), b: flaky(new Error("offline"), films(2)) };
  return movies(t, specs, flaky([]), async (visit) => {
    assert.equal(await visit(), "a");
    assert.equal(await visit(), "a");
    assert.equal(specs.b.asked.length, 1, "not again within the minute");
    t.mock.timers.tick(LATER);
    assert.equal(await visit(), "a b");
    t.mock.timers.tick(LATER);
    assert.equal(await visit(), "a b");
    assert.equal(specs.a.asked.length, 1);
    assert.equal(specs.b.asked.length, 2, "a whole page is kept");
  });
});

test("Movies built from Cinemeta in place of TMDB goes back to TMDB", (t) =>
  movies(t, { a: flaky([], films(1)) }, flaky(films(9)), async (visit) => {
    assert.match(await visit(), /^cinemeta-top/);
    t.mock.timers.tick(LATER);
    assert.equal(await visit(), "a");
  }));

/** How often `asked` grew when the page is opened once a minute for forty minutes. */
const tries = async (t: any, visit: () => Promise<string>, asked: string[]) => {
  let count = 0;
  for (let minute = 0; minute < 40; minute += 1) {
    const before = asked.length;
    await visit();
    if (asked.length > before) count += 1;
    t.mock.timers.tick(LATER);
  }
  return count;
};

test("Home and Movies ask less and less often for a row that never comes", async (t) => {
  await t.test("Home", (t) => {
    const tmdb = flaky(built(["a"], 1));
    return home(t, tmdb, {}, async (visit) => assert.equal(await tries(t, visit, tmdb.asked), 5));
  });
  await t.test("Movies", (t) => {
    const b = flaky([]);
    return movies(t, { a: flaky(films(1)), b }, flaky([]), async (visit) =>
      assert.equal(await tries(t, visit, b.asked), 5),
    );
  });
});

test("Movies that found nothing is not kept as an empty page", (t) => {
  const cinemeta = flaky(...Array(GENRES + 1).fill(new Error("offline")), films(9));
  return movies(t, {}, cinemeta, async (visit) => {
    assert.equal(await visit(), "failed");
    assert.match(await visit(), /^cinemeta-top/);
  });
});
