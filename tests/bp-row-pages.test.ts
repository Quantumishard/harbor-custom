import test from "node:test";
import assert from "node:assert/strict";
import { bpRowRestoreCount } from "../src/views/big-picture/bp-restore";
import { flushPromises, hookHarness } from "./helpers/hook-harness";
import {
  canExtendShelves,
  catalogPosters,
  nextScenePage,
  sceneRows,
} from "../src/views/home/scene-model";

const item = (i: number) => ({ id: String(i), name: "Movie " + i, type: "movie" as const });
const row = {
  key: "movies",
  name: "Movies",
  metas: Array.from({ length: 24 }, (_, i) => item(i)),
  page: 2,
  hasMore: true,
};
function pages() {
  return hookHarness("src/views/big-picture/use-bp-row-pages.ts", "useBpRowPages", {});
}

test("a WebGL row fetches once near the edge and extends its existing strip", async () => {
  const h = pages(),
    ranks = new Set<string>(),
    calls: number[] = [];
  const source = [
    {
      ...row,
      fetcher: async (page: number) => {
        calls.push(page);
        return [item(23), item(24), item(24), item(25)];
      },
    },
  ];
  let selected = "";
  const posters = catalogPosters((m) => {
    selected = m.id;
  }, undefined);
  const build = () => sceneRows(h.render(source, ranks), ranks, [], "", posters);
  const before = build();
  assert.equal(nextScenePage(before[0], 15, 8), undefined);
  const more = nextScenePage(before[0], 16, 8);
  assert.ok(more);
  more();
  more();
  await flushPromises();
  const after = build();
  assert.deepEqual(calls, [3]);
  assert.equal(after[0].items.length, 26);
  assert.ok(canExtendShelves(before, after, [14]));
  assert.equal(after[0].items[21], before[0].items[21]);
  after[0].items[25].activate();
  assert.equal(selected, "25");
  nextScenePage(after[0], 24, 8)!();
  await flushPromises();
  const end = build();
  assert.equal(end[0].onEndReached, undefined);
  assert.equal(end[0].items.length, 26);
  assert.deepEqual(calls, [3, 4]);
  h.unmount();
});

test("a provider replacement rejects old pages, including an in-flight request", async () => {
  const h = pages();
  let resolve!: (v: ReturnType<typeof item>[]) => void;
  const slow = {
    ...row,
    fetcher: () =>
      new Promise((r) => {
        resolve = r;
      }),
  };
  const current = { ...row, fetcher: async () => [item(80)] };
  h.render([slow])[0].onEndReached();
  h.render([current])[0].onEndReached();
  resolve([item(90)]);
  await flushPromises();
  const [next] = h.render([current]);
  assert.equal(next.metas.at(-1).id, "80");
  assert.equal(next.metas.length, 25);
  const refreshed = { ...current, page: 3 };
  assert.equal(h.render([refreshed])[0].metas.length, 24);
  h.unmount();
});

test("ranked and finished rows never request a page, and failures stop paging", async () => {
  const h = pages();
  const source = {
    ...row,
    fetcher: async () => {
      throw Error("offline");
    },
  };
  assert.equal(h.render([source], new Set([row.key]))[0].onEndReached, undefined);
  assert.equal(h.render([{ ...source, hasMore: false }])[0].onEndReached, undefined);
  h.render([source])[0].onEndReached();
  await flushPromises();
  assert.equal(h.render([source])[0].onEndReached, undefined);
  h.unmount();
});

test("returning to a catalog can restore a second-page title but never mixes providers", async () => {
  const h = pages();
  const source = { ...row, fetcher: async () => [item(30)] };
  h.render([source])[0].onEndReached();
  await flushPromises();
  assert.equal(h.render([source])[0].metas.at(-1).id, "30");
  h.render([]);
  h.render([]);
  const copy = { ...source, metas: source.metas.slice() };
  assert.equal(h.render([copy])[0].metas.at(-1).id, "30");
  assert.equal(h.render([{ ...source, fetcher: async () => [] }])[0].metas.length, 24);
  assert.equal(h.render([{ ...source, key: "other" }])[0].metas.length, 24);
  assert.equal(h.render([{ ...source, page: 3 }])[0].metas.length, 24);
  assert.equal(
    h.render([{ ...source, metas: row.metas.map((m) => ({ ...m })) }])[0].metas.length,
    24,
  );
  h.unmount();
});

test("only the saved shelf mounts enough chunks to restore a distant poster", () => {
  const saved = { rowKey: row.key, key: "20", scrollTop: 0 };
  assert.equal(bpRowRestoreCount(saved, row.key, row.metas, 10), 30);
  assert.equal(bpRowRestoreCount(saved, "elsewhere", row.metas, 10), 10);
  assert.equal(bpRowRestoreCount(saved, row.key, row.metas.slice(0, 20), 10), 10);
  assert.equal(bpRowRestoreCount(null, row.key, row.metas, 10), 10);
  assert.equal(bpRowRestoreCount({ ...saved, key: "19" }, row.key, row.metas, 10), 20);
});
