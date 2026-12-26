import assert from "node:assert/strict";
import test from "node:test";
import { evaluateModule } from "./helpers/module-dom.ts";
import { LATER, cacheParts, flaky, turns } from "./helpers/flaky-service.ts";

const episode = (id: string) => ({ id, name: id, releaseDate: "2026-10-05" });
const setUp = (t: any, mocks: Record<string, unknown>) => {
  t.mock.timers.enable({ apis: ["Date"], now: 1_000 });
  return evaluateModule("src/lib/calendar-sources.ts", {
    "./recent-failures": cacheParts["@/lib/recent-failures"],
    "./calendar-time": {
      toLocalDateISO: (date: Date) => date.toISOString().slice(0, 10),
      toLocalTimeLabel: () => "",
    },
    ...mocks,
  });
};

test("the dub calendar comes back a minute after its feed failed", async (t) => {
  const airingAt = Date.UTC(2026, 9, 5) / 1000;
  const feed = flaky([], [{ idMal: 1, airingSchedule: { nodes: [{ episode: 1, airingAt }] } }]);
  const { fetchAnimeDubCalendar } = setUp(t, {
    "./providers/anime-dub-sub": { fetchDubSchedule: feed.fetch },
  });
  const count = async () => (await fetchAnimeDubCalendar(2026, 9)).length;
  assert.equal(await count(), 0);
  assert.equal(await count(), 0);
  assert.equal(feed.asked.length, 1, "not again within the minute");
  t.mock.timers.tick(LATER);
  assert.equal(await count(), 1);
});

test("a half month of premieres is made whole, and a whole one is not halved", async (t) => {
  const [a, b] = [episode("a"), episode("b")];
  const cdn = flaky(
    { items: [a], complete: false },
    { items: [a, b], complete: true },
    { items: [], complete: false },
  );
  const { fetchSimklPremieresCalendar } = setUp(t, {
    "./simkl/calendar": { fetchSimklCdnCalendar: cdn.fetch },
  });
  const look = async () => {
    const count = (await fetchSimklPremieresCalendar(2026, 9)).length;
    await turns();
    return count;
  };
  assert.equal(await look(), 1);
  assert.equal(await look(), 1);
  assert.equal(cdn.asked.length, 1, "not again within the minute");
  t.mock.timers.tick(LATER);
  await look();
  assert.equal(await look(), 2);
  t.mock.timers.tick(31 * LATER);
  await look();
  assert.equal(await look(), 2);
  assert.equal(cdn.asked.length, 3);
});

test("the Simkl calendar is asked again when a list or a title did not come", async (t) => {
  const plan = flaky(new Error("offline"), [{ type: "show", title: "Show", ids: { imdb: "tt1" } }]);
  const titles = flaky([], [episode("a")]);
  const { fetchSimklCalendar } = setUp(t, {
    "./simkl/session": { getSession: () => ({ accessToken: "a", username: null }) },
    "./simkl/watchlist": { fetchWatchlist: plan.fetch, fetchWatchingItems: async () => [] },
    "./calendar-library": {
      resolveSavedCalendar: async (_c: unknown, _y: number, _m: number, opts: any) => {
        const items = await titles.fetch("titles");
        if (!items.length) opts.onUnanswered();
        return items;
      },
    },
  });
  const count = async () => (await fetchSimklCalendar(2026, 9, { tmdbKey: "" })).length;
  assert.equal(await count(), 0);
  assert.equal(await count(), 0);
  assert.equal(plan.asked.length, 1, "not again within the minute");
  t.mock.timers.tick(LATER);
  assert.equal(await count(), 0);
  t.mock.timers.tick(5 * LATER);
  assert.equal(await count(), 1);
});

test("whoever connects another Simkl account does not see the calendar of the last one", async (t) => {
  let account: string | null = "anna";
  let arrive = () => {};
  const slow = new Promise<void>((done) => (arrive = done));
  const { fetchSimklCalendar } = setUp(t, {
    "./simkl/session": {
      getSession: () => account && { accessToken: account, username: null },
    },
    "./simkl/watchlist": {
      fetchWatchlist: async () => {
        const id = account ?? "nobody";
        return [{ type: "show", title: id, ids: { imdb: id } }];
      },
      fetchWatchingItems: async () => [],
    },
    "./calendar-library": {
      resolveSavedCalendar: async ([show]: { id: string }[], _year: number, month: number) => {
        if (show.id === "anna") await slow;
        return [episode(`${show.id} ${month}`)];
      },
    },
  });
  const look = async (month = 9): Promise<string[]> => {
    const items = await fetchSimklCalendar(2026, month, { tmdbKey: "" });
    return items.map((item: { id: string }) => item.id);
  };
  const first = look();
  await turns();
  account = "ben";
  const second = look();
  await turns();
  arrive();
  assert.deepEqual(await first, ["anna 9"]);
  assert.deepEqual(await second, ["ben 9"], "while the other one is still loading");
  assert.deepEqual(await look(), ["ben 9"]);
  account = "anna";
  assert.deepEqual(await look(), ["anna 9"]);
  assert.deepEqual(await look(10), ["anna 10"]);
  account = null;
  assert.deepEqual(await look(), [], "nobody is signed in");
});
