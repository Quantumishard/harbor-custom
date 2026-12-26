import assert from "node:assert/strict";
import test from "node:test";
import { flushPromises, hookHarness } from "./helpers/hook-harness";

type Selection = { metas: { id: string }[]; trending: Record<string, string> };
function selection(id: string): Selection {
  return { metas: [{ id }, { id: id + "2" }, { id: id + "3" }], trending: {} };
}

function fixture(cached: Selection | null = null, fresh = false) {
  const list = selection("hosted").metas;
  const writes: Selection[] = [];
  const upgrades: ((value: Selection) => void)[] = [];
  const fallback: ((value: Selection) => void)[] = [];
  let builds = 0;
  let hosted: typeof list | null = list;
  const hook = hookHarness("src/views/anime/use-anime-hero-selection.ts", "useAnimeHeroSelection", {
    "@/lib/anime-hosted-hero": {
      peekHostedHero: () => hosted,
      fetchHostedHero: async () => hosted,
    },
    "./anime-rows": { SPECS: [{ key: "a" }, { key: "b" }] },
    "./hero-build": {
      readCachedHero: () => cached,
      isHeroCacheFresh: () => fresh,
      buildHostedHero: () => selection("pick" + ++builds),
      cacheHero: (value: Selection) => writes.push(value),
      upgradeHeroArtFromStatic: () => new Promise((resolve) => upgrades.push(resolve)),
      buildHeroSelection: () => selection("local"),
      resolveHeroSlides: async (
        _key: string,
        _value: Selection,
        _opts: unknown,
        emit: (value: Selection) => void,
      ) => {
        fallback.push(emit);
      },
    },
  });
  const trending: unknown[] = [];
  const rows = { a: { ready: true }, b: { ready: true } };
  return {
    render: (active?: boolean, hideWatched = false) =>
      hook.render(rows, trending, { excludeOrigins: [], hideWatched }, "", active),
    writes,
    upgrades,
    fallback,
    offline: () => {
      hosted = null;
    },
    unmount: hook.unmount,
  };
}

test("Standard picks one hosted lineup on the first render and refreshes on return", async () => {
  const f = fixture(selection("old"), true);
  const first = f.render(true).hero;
  assert.equal(first.metas[0].id, "pick1");
  assert.deepEqual(f.writes, [first]);
  f.upgrades[0](first);
  await flushPromises();
  assert.equal(f.render(true).hero, first);
  assert.equal(f.writes.length, 1);
  f.render(false);
  f.render(true);
  assert.equal(f.render(true).hero.metas[0].id, "pick2");
  assert.equal(f.writes.length, 2);
  f.unmount();
});

test("Big Picture reuses a fresh lineup until the filter changes", () => {
  const cached = selection("fresh");
  const f = fixture(cached, true);
  assert.equal(f.render().hero, cached);
  assert.equal(f.writes.length, 0);
  f.render(undefined, true);
  assert.equal(f.render(undefined, true).hero.metas[0].id, "pick1");
  assert.equal(f.writes.length, 1);
  f.unmount();
});

test("only the current selection can update art and the shared cache", async () => {
  const f = fixture();
  f.render(true);
  f.render(true, true);
  const current = selection("new-art");
  f.upgrades[1](current);
  f.upgrades[0](selection("stale"));
  await flushPromises();
  assert.equal(f.render(true, true).hero, current);
  assert.equal(f.writes.at(-1), current);
  f.unmount();
});

test("a late fallback slide cannot cross a filter change or an unmount", () => {
  const f = fixture();
  f.offline();
  f.render(true);
  f.render(true, true);
  f.fallback[0](selection("old"));
  assert.equal(f.writes.length, 0);
  const slide = selection("current");
  f.fallback[1](slide);
  assert.equal(f.render(true, true).hero, slide);
  f.unmount();
  f.fallback[1](selection("late"));
  assert.deepEqual(f.writes, [slide]);
});

test("LG waits to fetch supplemental slides and cancels a parked page's timer", async () => {
  const timers = new Map<number, () => void>();
  let fetches = 0;
  const slides = hookHarness(
    "src/views/anime/use-anime-hero-slides.ts",
    "useAnimeHeroSlides",
    {
      "@/lib/anime-filter": {},
      "@/lib/anime-hosted-hero": {},
      "@/lib/mal-hero": {
        fetchMalHeroList: async () => {
          fetches++;
          return [];
        },
      },
      "@/lib/platform": { isWebOsTv: () => true, isTvBuild: () => true },
      "@/lib/providers/jikan": {},
      "@/lib/providers/anime-hero-art-static": { ensureStaticHeroArt: async () => {} },
    },
    {
      window: {
        setTimeout: (f: () => void) => {
          timers.set(1, f);
          return 1;
        },
        clearTimeout: (id: number) => timers.delete(id),
      },
    },
  );
  const opts = { hideWatched: false, excludeOrigins: [] };
  slides.render([], opts, true);
  await flushPromises();
  assert.equal(fetches, 0);
  assert.equal(timers.size, 1);
  slides.render([], opts, false);
  assert.equal(timers.size, 0);
  slides.render([], opts, true);
  timers.get(1)!();
  assert.equal(fetches, 1);
  slides.unmount();
});
