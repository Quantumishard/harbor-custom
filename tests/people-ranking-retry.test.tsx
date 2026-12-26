import assert from "node:assert/strict";
import test from "node:test";
import { evaluateModule, withDomPage } from "./helpers/module-dom.ts";
import { down, json, turns } from "./helpers/flaky-service.ts";

const person = (id: number) => ({
  id,
  name: `Person ${id}`,
  known_for_department: "Acting",
  known_for: [{ id: 1, title: "Film", media_type: "movie", vote_count: 500 }],
});

const ranking = (
  up: (page: number, turn: number) => boolean | number,
  look: (open: any) => Promise<void>,
) =>
  withDomPage(async ({ render, act, window }) => {
    const timers: [() => void, number][] = [];
    Object.assign(window, {
      setTimeout: (run: () => void, ms: number) => timers.push([run, ms]),
      clearTimeout: () => {},
    });
    const asked = Array(6).fill(0);
    const { RankingsProvider, useRankings } = evaluateModule("src/lib/rankings.tsx", {
      "@/lib/safe-fetch": {
        safeFetch: async (url: string) => {
          const page = Number(url.split("page=")[1]);
          asked[page] += 1;
          const answer = up(page, asked[page]);
          if (typeof answer === "number") return down(answer);
          return answer ? json({ results: [person(page)] }) : down();
        },
      },
      "./settings": { useSettings: () => ({ settings: { tmdbKey: "key" } }) },
    });
    const shown = { ranks: [] as (number | undefined)[], ready: false };
    const lists = new Set();
    const Page = () => {
      const { rank, ready, topList } = useRankings();
      lists.add(topList);
      shown.ranks = [1, 2, 3].map((id) => rank(id));
      shown.ready = ready;
      return null;
    };
    await render(
      <RankingsProvider>
        <Page />
      </RankingsProvider>,
    );
    await act(turns);
    const wait = async () => {
      timers.shift()![0]();
      await act(turns);
    };
    await look({ shown, lists, timers, asked, wait });
  });

test("the ranks of people come by themselves after a failure", () =>
  ranking(
    (_page, turn) => turn > 2,
    async ({ shown, lists, timers, asked, wait }) => {
      assert.deepEqual(shown, { ranks: [undefined, undefined, undefined], ready: true });
      assert.equal(timers[0][1], 60_000);
      const before = lists.size;
      await wait();
      assert.equal(lists.size, before, "the People page does not load anew for nothing");
      assert.ok(timers[0][1] > 60_000, "a dead service is asked less and less");
      await wait();
      assert.deepEqual(shown.ranks, [1, 2, 3]);
      assert.equal(asked[1], 3);
      assert.equal(timers.length, 0, "and not again once they are there");
    },
  ));

for (const status of [401, 403])
  test(`rankings stop retrying after a ${status}`, () =>
    ranking(
      (page) => (page === 2 ? status : true),
      async ({ timers }) => assert.equal(timers.length, 0),
    ));

test("a page that is missing does not move the others up", () =>
  ranking(
    (page, turn) => page !== 2 || turn > 1,
    async ({ shown, wait, asked }) => {
      assert.deepEqual(shown.ranks, [1, undefined, undefined]);
      await wait();
      assert.deepEqual(asked.slice(1), [1, 2, 1, 1, 1]);
      assert.deepEqual(shown.ranks, [1, 2, 3]);
    },
  ));
