import assert from "node:assert/strict";
import test from "node:test";
import { evaluateModule, quietImports } from "./helpers/module-dom.ts";
import { LATER, browser, cacheParts, down, flaky, turns } from "./helpers/flaky-service.ts";

type Service = ReturnType<typeof flaky>;
const none = async () => null;
const nothing = async () => [];
const load = (file: string, mocks: Record<string, unknown>) =>
  evaluateModule(
    file,
    quietImports({
      ...cacheParts,
      "./cache": cacheParts["@/lib/cache"],
      "../cache": cacheParts["@/lib/cache"],
      "./recent-failures": cacheParts["@/lib/recent-failures"],
      "../recent-failures": cacheParts["@/lib/recent-failures"],
      ...mocks,
    }),
  );

/** A place that cannot tell "there is none" from "no answer": what its service says, and its use. */
const PLACES: [what: string, reply: unknown, use: (s: Service) => () => unknown][] = [
  [
    "the feed",
    [],
    (s) => {
      const { getPool } = load("src/lib/feed/pool.ts", {
        "@/lib/providers/tmdb": {
          tmdbTrending: async (_key: string, kind: string) => (kind === "tv" ? s.fetch(kind) : []),
          tmdbDiscover: nothing,
          tmdbMovieRow: nothing,
          tmdbSeriesRow: nothing,
        },
        "./tags": {
          DECADES: [],
          LANGUAGES: [],
          MOVIE_GENRES: {},
          dailySeed: () => 1,
          pickRandom: () => [],
          shuffle: (list: unknown[]) => list,
        },
      });
      return () => getPool("key");
    },
  ],
  [
    "a month of premieres",
    { items: [], complete: false },
    (s) => {
      const { fetchSimklPremieresCalendar } = load("src/lib/calendar-sources.ts", {
        "./simkl/calendar": { fetchSimklCdnCalendar: s.fetch },
      });
      return () => fetchSimklPremieresCalendar(2026, 9);
    },
  ],
  ...(["series", "movie"] as const).map((type): (typeof PLACES)[number] => [
    `a ${type} in the calendar`,
    null,
    (s) => {
      const { resolveSavedCalendar } = load("src/lib/calendar-library.ts", {
        "./cinemeta": { meta: s.fetch },
      });
      const title = { id: "tt1", type, name: "Title", mtime: 0, temp: false };
      return () => resolveSavedCalendar([title], 2026, 9, { tmdbKey: "" });
    },
  ]),
  [
    "the wide picture of an anime",
    null,
    (s) => {
      const { resolveHeroArt } = load("src/lib/anime-backdrop.ts", {
        "@/lib/providers/anime-kitsu-addon": { animeKitsuMeta: s.fetch },
        "@/lib/providers/anime-hero-art-static": { staticHeroArt: none },
        "@/lib/providers/tvdb-proxy": { fetchTvdbArtwork: none },
        "@/lib/providers/jikan": { stripFranchiseSuffix: (x: string) => x },
      });
      return () => resolveHeroArt("", { id: "kitsu:1", name: "Frieren" });
    },
  ],
  [
    "the list of dubs",
    down(),
    (s) => {
      const { ensureDubSet } = load("src/lib/providers/anime-dub-sub.ts", {
        "@/lib/safe-fetch": { safeFetch: s.fetch },
      });
      return ensureDubSet;
    },
  ],
  [
    "the dub badge of an anime",
    null,
    (s) => {
      const { ensureDubForAnimeId } = load("src/lib/providers/anime-dub-sub.ts", {
        "@/lib/safe-fetch": { safeFetch: async () => Response.json([]) },
        "@/lib/providers/anime-mapping": {
          kitsuToMal: s.fetch,
          kitsuToAnilistConfirmed: async () => {
            throw new Error("anime mapping unavailable");
          },
        },
      });
      return () => ensureDubForAnimeId("kitsu:1");
    },
  ],
  [
    "the watched marks of AniList",
    new Error("offline"),
    (s) => {
      const { loadAnilistWatchedMap } = load("src/lib/anilist/watched-map.ts", {
        "./session": { getSession: () => ({ userId: 1 }), subscribeSession: () => {} },
        "./lists": { fetchMediaListCollection: s.fetch },
      });
      return () => loadAnilistWatchedMap(["anilist:1"]);
    },
  ],
  [
    "the TMDB id for a plug-in",
    null,
    (s) => {
      const { resolveTmdb } = load("src/lib/streams/plugins/request.ts", {
        "@/lib/cinemeta": { meta: s.fetch },
      });
      return () => resolveTmdb("tt1", "movie", undefined);
    },
  ],
  ...[null, new Error("offline")].map((reply): (typeof PLACES)[number] => [
    `the text of a hover card (${reply ? "no connection" : "nothing"})`,
    reply,
    (s) => {
      const { previewMeta } = load("src/lib/hover-preview/synopsis-cache.ts", {
        "../cinemeta": { meta: s.fetch, narrowMediaType: (type: string) => type },
      });
      return () => previewMeta("movie", "tt1");
    },
  ]),
];

for (const [what, reply, use] of PLACES)
  test(`${what}: what never comes is asked for a few times an hour, not every minute`, async (t) => {
    t.mock.timers.enable({ apis: ["Date"], now: Date.UTC(2026, 9, 10) });
    browser(t);
    const service = flaky(reply);
    const open = use(service);
    const minutes: number[] = [];
    for (let minute = 0; minute < 40; minute += 1) {
      const before = service.asked.length;
      await open();
      await turns();
      if (service.asked.length > before) minutes.push(minute);
      t.mock.timers.tick(LATER);
    }
    assert.deepEqual(minutes, [0, 1, 6, 21, 36]);
  });
