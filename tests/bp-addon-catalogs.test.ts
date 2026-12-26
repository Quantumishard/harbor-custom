import assert from "node:assert/strict";
import test from "node:test";
import { flushPromises, hookHarness } from "./helpers/hook-harness.ts";

const file = "src/views/big-picture/addons/use-bp-addon-catalogs.ts";
const cursor = { base: "https://example.test", type: "movie", id: "a" };
const mocks = {
  "@/lib/addon-url": { addonResourceUrl: (url: string) => url },
  "./bp-addon-entries": { bpUsableCatalogs: () => [] },
  "@/lib/addon-store": {},
  "@/lib/addons": {},
  "../bp-view-state": {},
};

test("a manifest failure needs a retry before an empty manifest can be trusted", async () => {
  let calls = 0;
  const h = hookHarness(file, "useBpAddonCatalogs", {
    ...mocks,
    "@/lib/addon-store": {
      loadInstalled: () => [],
      fetchManifestAt: async () => {
        if (++calls === 1) throw new Error("offline");
        return {};
      },
    },
  });
  assert.equal(h.render(cursor.base).loading, true);
  await flushPromises();
  const failed = h.render(cursor.base);
  assert.equal(failed.manifestError, true);
  assert.equal(calls, 1);
  failed.retry();
  h.render(cursor.base);
  await flushPromises();
  const empty = h.render(cursor.base);
  assert.equal(empty.manifestError, false);
  assert.equal(empty.loading, false);
  assert.deepEqual(empty.catalogs, []);
  assert.equal(calls, 2);
  h.unmount();
});

test("failed pages preserve the feed and retry only on demand at the same offset", async () => {
  let saved: unknown = null;
  const setSaved = (next: unknown) => {
    saved = typeof next === "function" ? next(saved) : next;
  };
  const offsets: number[] = [];
  const h = hookHarness(file, "useBpAddonFeed", {
    ...mocks,
    "../bp-view-state": { useBpEntryState: () => [saved, setSaved] },
    "@/lib/addons": {
      loadAddonCatalogPage: async (_base: string, _type: string, _id: string, offset: number) => {
        offsets.push(offset);
        if (offsets.length === 1) return { failed: true, metas: [] };
        if (offsets.length === 3) throw new Error("offline");
        const ids = offset === 0 ? ["a"] : offset === 1 ? ["a", "b"] : [];
        return { failed: false, metas: ids.map((id) => ({ id })) };
      },
    },
  });
  const render = () => h.render(cursor);
  assert.equal(render().loading, true);
  for (const offset of [0, 1]) {
    await flushPromises();
    const failure = render();
    assert.equal(failure.failed, true);
    assert.equal(failure.done, false);
    assert.equal(failure.metas.length, offset);
    failure.loadMore();
    assert.equal(offsets.length, offset * 2 + 1);
    failure.retry();
    failure.retry();
    render();
    await flushPromises();
    const recovered = render();
    assert.equal(recovered.failed, false);
    assert.equal(recovered.metas.length, offset + 1);
    recovered.loadMore();
  }
  await flushPromises();
  assert.equal(render().done, true);
  assert.deepEqual(offsets, [0, 0, 1, 1, 3]);
  h.unmount();
});
