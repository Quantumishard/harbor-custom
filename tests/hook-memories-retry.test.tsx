import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test, { type TestContext } from "node:test";
import { evaluateModule, quietImports, withDomPage } from "./helpers/module-dom.ts";
import { LATER, cacheParts, flaky, stopClock, turns } from "./helpers/flaky-service.ts";

class ProfileNotFound extends Error {}
const offline = () => new Error("offline");
const detail = { cast: [], crew: [] };
const portrait = { name_acronym: "VER", headshot_url: "h", team_colour: "" };
const settings = { tmdbKey: "key", region: "US" };
const quietly = (mocks: Record<string, unknown>) =>
  quietImports({
    ...cacheParts,
    "@/lib/settings": { useSettings: () => ({ settings }) },
    ...mocks,
  });
const open = (file: string, hook: string, mocks: Record<string, unknown>) =>
  evaluateModule(file, quietly(mocks), `${readFileSync(file, "utf8")}\nexport { ${hook} };`)[hook];

type Service = ReturnType<typeof flaky>;
/** The memory behind a hook: how it is used, what its service says at first, and then. */
const HOOKS: [what: string, failure: unknown, good: unknown, use: (s: Service) => () => unknown][] =
  [
    [
      "what a programme is about",
      null,
      { id: "tt1" },
      (s) => {
        const { useProgramMeta } = evaluateModule(
          "src/views/live/guide/use-program-meta.ts",
          quietly({
            "@/lib/providers/tmdb/tmdb-catalogs": {
              tmdbSearchTitle: (_key: string, type: string) =>
                type === "series" ? s.fetch(type) : null,
            },
            "@/lib/providers/tmdb/tmdb-details": { tmdbDetails: async () => detail },
          }),
        );
        return () => {
          const { data, loading } = useProgramMeta("Some Show", "key", true);
          return loading ? "loading" : data;
        };
      },
    ],
    [
      "the cast of a programme",
      null,
      { cast: [{ order: 1, name: "A" }], crew: [] },
      (s) => {
        const { useProgramMeta } = evaluateModule(
          "src/views/live/guide/use-program-meta.ts",
          quietly({
            "@/lib/providers/tmdb/tmdb-catalogs": { tmdbSearchTitle: async () => ({ id: "tt1" }) },
            "@/lib/providers/tmdb/tmdb-details": { tmdbDetails: s.fetch },
          }),
        );
        return () => useProgramMeta("Some Show", "key", true).data?.cast[0] ?? null;
      },
    ],
    [
      "the pictures of the drivers",
      offline(),
      [portrait],
      (s) => {
        const usePortraits = open("src/views/sports/f1-hub.tsx", "usePortraits", {
          "@/lib/sports/hub-data": { sportsJson: s.fetch },
        });
        return () => usePortraits()[0] ?? null;
      },
    ],
    ...([null, offline()] as const).map((failure): (typeof HOOKS)[number] => [
      `the details behind a focused card (${failure ? "no connection" : "nothing"})`,
      failure,
      detail,
      (s) => {
        const { useBpEnrichFor } = evaluateModule(
          "src/views/big-picture/use-bp-enrich.ts",
          quietly({ "@/lib/providers/tmdb/tmdb-details": { tmdbDetails: s.fetch } }),
        );
        return () => {
          const { detail: shown, settled } = useBpEnrichFor({ id: "tt1" });
          return settled ? shown : "loading";
        };
      },
    ]),
    [
      "the posters of a streaming service",
      [],
      ["poster"],
      (s) => {
        const { useBpServicePosters } = evaluateModule(
          "src/views/big-picture/use-bp-service-posters.ts",
          quietly({ "@/lib/providers/streaming": { servicePosters: s.fetch } }),
        );
        return () => useBpServicePosters("netflix")[0] ?? null;
      },
    ],
    [
      "the profile of a theme's author",
      offline(),
      { alias: "Someone" },
      (s) => {
        const useCreditProfile = open(
          "src/views/settings/theme-panel/custom-themes-section/beta-themes-modal.tsx",
          "useCreditProfile",
          { "@/views/profile/profile-api": { fetchSummary: s.fetch, ProfileNotFound } },
        );
        return () => useCreditProfile("someone");
      },
    ],
  ];

/** Opens the place that uses the hook anew, waits for it, and gives what it shows. */
const visits = (
  t: TestContext,
  use: () => unknown,
  look: (visit: () => Promise<unknown>) => Promise<void>,
) =>
  withDomPage(async ({ render, act, window }) => {
    stopClock(t, window);
    let shown: unknown;
    const Page = () => {
      shown = use();
      return null;
    };
    let count = 0;
    await look(async () => {
      await render(<Page key={(count += 1)} />);
      await act(() => t.mock.timers.tick(1_000));
      await act(turns);
      return shown;
    });
  });

for (const [what, failure, good, use] of HOOKS)
  test(`${what} is there again a minute after a failure`, (t) => {
    const service = flaky(failure, good);
    return visits(t, use(service), async (visit) => {
      assert.equal(await visit(), null);
      assert.equal(await visit(), null, "none for now, not still loading");
      assert.equal(service.asked.length, 1, "not again within the minute");
      t.mock.timers.tick(LATER);
      assert.ok(await visit());
      t.mock.timers.tick(LATER);
      assert.ok(await visit());
      assert.equal(service.asked.length, 2, "a real answer is kept");
    });
  });

test("a programme nobody knows is asked for less and less often", (t) => {
  const service = flaky(null);
  return visits(t, HOOKS[0][3](service), async (visit) => {
    for (let minute = 0; minute < 40; minute += 1) {
      await visit();
      t.mock.timers.tick(LATER);
    }
    assert.equal(service.asked.length, 5);
  });
});

test("an author without a profile is not asked for again", (t) => {
  const service = flaky(new ProfileNotFound());
  const use = HOOKS.at(-1)![3](service);
  return visits(t, use, async (visit) => {
    await visit();
    t.mock.timers.tick(LATER);
    await visit();
    assert.equal(service.asked.length, 1);
  });
});

test("the posters behind the add-on page come a minute after a failure", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: 1_000 });
  const cinemeta = flaky(offline(), [{ poster: "p" }]);
  const { loadCinemetaPosters, getCinemetaPosterCache } = evaluateModule(
    "src/views/addons/cinemeta-posters.ts",
    { "@/lib/cinemeta": { topMovies: cinemeta.fetch } },
  );
  assert.deepEqual(await loadCinemetaPosters(), []);
  assert.deepEqual(await loadCinemetaPosters(), []);
  assert.equal(cinemeta.asked.length, 1, "not again within the minute");
  t.mock.timers.tick(LATER);
  assert.deepEqual(await loadCinemetaPosters(), ["p"]);
  assert.deepEqual(getCinemetaPosterCache(), ["p"]);
});
