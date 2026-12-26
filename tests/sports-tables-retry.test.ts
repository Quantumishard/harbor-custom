import assert from "node:assert/strict";
import test from "node:test";
import { evaluateModule, quietImports } from "./helpers/module-dom.ts";
import { FAILURES, LATER, flaky, json } from "./helpers/flaky-service.ts";

const league = { tag: "NBA", key: "NBA", path: "basketball/nba", group: "us", label: "NBA" };
const espn = { LEAGUES: [league], SITE_BASE: "", leagueByKey: () => league };
const game = { id: "1" };
const table = json({
  children: [{ id: "1", standings: { entries: [{ team: { id: "5", displayName: "Team" } }] } }],
});

const TABLES = [
  ["standings", "src/lib/sports/standings.ts", table, (m: any) => m.fetchStandings("NBA")],
  [
    "schedule",
    "src/lib/sports/h2h.ts",
    json({ team: { id: "5" }, events: [] }),
    (m: any) => m.fetchTeamSchedule("NBA", "5"),
  ],
  [
    "games of a day",
    "src/lib/sports/espn-scoreboard.ts",
    json({ events: [game] }),
    async (m: any) => (await m.fetchSports(["NBA"], "20200101"))[0] ?? null,
  ],
] as const;

for (const [what, file, good, read] of TABLES)
  for (const [how, failure] of FAILURES) {
    const setUp = (t: any, ...answers: unknown[]) => {
      t.mock.timers.enable({ apis: ["Date"], now: Date.UTC(2026, 9, 1) });
      const service = flaky(...answers);
      const module = evaluateModule(
        file,
        quietImports({
          "@/lib/safe-fetch": { safeFetch: service.fetch },
          "./espn": espn,
          "./espn-leagues": espn,
          "./espn-parse": { parseEvents: (events: unknown[]) => events },
        }),
      );
      return { ask: () => read(module), service };
    };

    test(`${what}: ${how} counts for a minute, not longer`, async (t) => {
      const { ask, service } = setUp(t, failure, good);
      assert.equal(await ask(), null);
      assert.equal(await ask(), null);
      assert.equal(service.asked.length, 1, "not again within the minute");
      t.mock.timers.tick(LATER);
      assert.ok(await ask());
    });

    test(`${what}: ${how} does not take away what was there`, async (t) => {
      const { ask } = setUp(t, good, failure);
      assert.ok(await ask());
      t.mock.timers.tick(6 * LATER);
      assert.ok(await ask());
      assert.ok(await ask());
    });
  }
