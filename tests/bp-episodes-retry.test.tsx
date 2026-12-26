import assert from "node:assert/strict";
import test from "node:test";
import { evaluateModule, quietImports, withDomPage } from "./helpers/module-dom.ts";
import { LATER, cacheParts, flaky, stopClock, turns } from "./helpers/flaky-service.ts";

const sessionMemo = evaluateModule("src/lib/session-memo.ts", { ...cacheParts });
type Service = ReturnType<typeof flaky>;
type Use = (season: number) => unknown;
const settings = { tmdbKey: "key", tvdbKey: "key", tvdbSeasonType: "default" };
const missing = [{ key: "a", season: 1, episode: 1 }];
const load = (file: string, mocks: Record<string, unknown>) =>
  evaluateModule(
    file,
    quietImports({
      "@/lib/session-memo": sessionMemo,
      "@/lib/settings": { useSettings: () => ({ settings }) },
      ...mocks,
    }),
  );
const show = { id: "tmdb:tv:5", type: "series", name: "Show" };

/** The page of a series in the TV view, with one service that can fail: its pictures. */
const pictures =
  (from: (s: Service) => Record<string, unknown>, meta: object = show) =>
  (s: Service): Use => {
    const { useBpEpisodeArt } = load("src/views/big-picture/use-bp-episode-art.ts", {
      "@/lib/providers/kitsu": { parseKitsuId: () => null },
      "@/lib/providers/anizip": { aniZipByImdb: async () => null },
      "@/lib/providers/tvdb-proxy": { fetchTvdbProxyImages: async () => ({}) },
      "@/lib/providers/tvdb-order": { fetchTvdbOrderBySeriesId: async () => null },
      "@/lib/providers/tvdb": { tvdbSeriesByRemote: async () => 1, tvdbLangFromIso1: () => "eng" },
      "@/lib/providers/tmdb": {
        tmdbSeasonEpisodes: async () => [],
        tmdbImdbId: async () => null,
        tmdbIdFromImdb: async () => null,
      },
      "@/lib/providers/tmdb/tmdb-client": { IMG: "", tmdbLanguageIso: () => "en" },
      "./bp-art": { bpBoxPx: () => 100, bpCardArt: (url: string) => url },
      ...from(s),
    });
    return (season) =>
      useBpEpisodeArt(meta, missing, season)
        .get("a")
        ?.find((url: string) => !url.includes("metahub")) ?? null;
  };

const list = [{ seasonNumber: 1, episodeNumber: 1, stillPath: "/still", name: "Pilot" }];
const PLACES: [what: string, empty: unknown, good: unknown, use: (s: Service) => Use][] = [
  [
    "the pictures of TMDB",
    [],
    list,
    pictures((s) => ({
      "@/lib/providers/tmdb": {
        tmdbSeasonEpisodes: (_key: string, _id: number, season: number) =>
          season === 1 ? s.fetch("season") : Promise.resolve(list),
        tmdbImdbId: async () => null,
      },
    })),
  ],
  [
    "the pictures of the TVDB",
    {},
    { s1e1: "https://still" },
    pictures(
      (s) => ({
        "@/lib/providers/tvdb-proxy": {
          fetchTvdbProxyImages: s.fetch,
          pickTvdbImage: () => null,
        },
      }),
      { ...show, id: "tt1" },
    ),
  ],
  [
    "the order of the TVDB",
    null,
    {
      bySeason: new Map([[1, [{ episodeNumber: 1, stillUrl: "https://s" }]]]),
      imageByAbs: new Map(),
    },
    pictures((s) => ({ "@/lib/providers/tvdb-order": { fetchTvdbOrderBySeriesId: s.fetch } }), {
      ...show,
      id: "tt1",
    }),
  ],
  [
    "the names of the episodes",
    [],
    list,
    (s) => {
      const { useBpEpisodeFacts } = load("src/views/big-picture/detail/use-bp-episode-facts.ts", {
        "@/lib/providers/tmdb": {
          tmdbSeasonEpisodes: (_key: string, _id: number, season: number) =>
            season === 1 ? s.fetch("season") : Promise.resolve(list),
          pickEpisodeName: (own?: string, name?: string) => own ?? name,
        },
        "@/lib/providers/tmdb/tmdb-client": { tmdbLanguageIso: () => "en" },
        "./use-bp-episode-enrich": {
          useBpEpisodeEnrich: () => ({ imdb: new Map(), omdb: new Map(), tvdb: new Map() }),
        },
      });
      return (season) => useBpEpisodeFacts(5, season, null).get("1:1")?.name ?? null;
    },
  ],
];

const inPage = (
  t: Parameters<typeof stopClock>[0],
  use: Use,
  run: (open: (season?: number) => Promise<unknown>) => Promise<void>,
) =>
  withDomPage(async ({ window, render, act }) => {
    stopClock(t, window);
    let seen: unknown;
    let visit = 0;
    function Page({ season }: { season: number }) {
      seen = use(season);
      return null;
    }
    await run(async (season = 1) => {
      await render(<Page key={(visit += 1)} season={season} />);
      await act(turns);
      return seen;
    });
  });

for (const [what, empty, good, use] of PLACES) {
  test(`${what} in the TV view come back a minute after a failure`, async (t) => {
    const service = flaky(empty, good);
    await inPage(t, use(service), async (open) => {
      assert.equal(await open(), null);
      await open(2);
      assert.equal(await open(), null);
      assert.equal(service.asked.length, 1, "a step to another season and back asks nothing");
      t.mock.timers.tick(LATER);
      assert.ok(await open());
      await open();
      assert.equal(service.asked.length, 2, "an answer is kept");
    });
  });

  test(`${what} in the TV view: what never comes is asked for a few times an hour`, async (t) => {
    const service = flaky(empty);
    await inPage(t, use(service), async (open) => {
      const minutes: number[] = [];
      for (let minute = 0; minute < 40; minute += 1) {
        const before = service.asked.length;
        await open();
        if (service.asked.length > before) minutes.push(minute);
        t.mock.timers.tick(LATER);
      }
      assert.deepEqual(minutes, [0, 1, 6, 21, 36]);
    });
  });
}

test("pictures whose look-up breaks off come back too", async (t) => {
  const [, , good, use] = PLACES[0];
  const service = flaky(new Error("offline"), good);
  await inPage(t, use(service), async (open) => {
    await open();
    assert.equal(await open(), null);
    assert.equal(service.asked.length, 1);
    t.mock.timers.tick(LATER);
    assert.ok(await open());
  });
});

test("a season without any picture is an answer", async (t) => {
  const service = flaky([{ seasonNumber: 1, episodeNumber: 1, stillPath: null }]);
  await inPage(t, PLACES[0][3](service), async (open) => {
    for (let minute = 0; minute < 10; minute += 1) {
      await open();
      t.mock.timers.tick(LATER);
    }
    assert.equal(service.asked.length, 1);
  });
});
