import assert from "node:assert/strict";
import test from "node:test";
import { flushPromises, hookHarness } from "./helpers/hook-harness";

function setup() {
  const account = { isConnected: false, session: { userId: 1 } };
  const queries: string[][] = [];
  const pending: ((result: Map<string, Set<string>>) => void)[] = [];
  const { render, unmount } = hookHarness(
    "src/lib/anilist/use-watched-map.ts",
    "useAnilistWatchedMap",
    {
      "./provider": { useAnilist: () => account },
      "./watched-map": {
        loadAnilistWatchedMap(ids: string[]) {
          queries.push(ids);
          return new Promise((resolve) => pending.push(resolve));
        },
      },
    },
  );
  return {
    render,
    account,
    queries,
    unmount,
    async complete(episode: string) {
      pending.shift()!(new Map([["mal:1", new Set([episode])]]));
      await flushPromises();
    },
  };
}

test("Home and Anime retain watched data when new rows repeat the same watches", async () => {
  const { render, account, queries, complete, unmount } = setup();
  const first = render(["mal:1"]);
  assert.equal(render(["mal:1", "mal:2"]), first);
  assert.equal(queries.length, 0);
  account.isConnected = true;
  render(["mal:2", "mal:1", "mal:1"]);
  await complete("1:3");
  const current = render(["mal:1", "mal:2"]);
  assert.deepEqual(queries, [["mal:1", "mal:2"]]);
  assert.notEqual(current, first);
  render(["mal:1", "mal:2", "mal:3"]);
  await complete("1:3");
  assert.equal(render(["mal:3", "mal:2", "mal:1"]), current);
  render(["mal:1"]);
  await complete("1:4");
  assert.deepEqual([...render(["mal:1"]).get("mal:1")], ["1:4"]);
  render([]);
  assert.equal(render([]).size, 0);
  assert.equal(queries.length, 3);
  unmount();
});

test("late AniList results cannot restore another account's watches", async () => {
  const { render, account, complete, unmount } = setup();
  account.isConnected = true;
  render(["mal:1"]);
  account.session = { userId: 2 };
  render(["mal:1"]);
  await complete("1:2");
  assert.equal(render(["mal:1"]).size, 0);
  await complete("1:3");
  assert.deepEqual([...render(["mal:1"]).get("mal:1")], ["1:3"]);
  account.isConnected = false;
  render(["mal:1"]);
  assert.equal(render(["mal:1"]).size, 0);
  unmount();
});
