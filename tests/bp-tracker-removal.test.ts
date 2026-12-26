import assert from "node:assert/strict";
import test from "node:test";
import { flushPromises, hookHarness } from "./helpers/hook-harness";

test("TV tracker removal retains status and the same retry target until confirmed", async () => {
  let success = false;
  const calls: number[] = [];
  const deleteListEntry = async (id: number) => {
    calls.push(id);
    return success;
  };
  const hook = hookHarness("src/views/big-picture/use-bp-trackers.ts", "useBpTrackers", {
    "@/assets/anilist.png": {},
    "@/assets/mal.png": {},
    "@/assets/simkl.png": {},
    "@/lib/anilist/provider": { useAnilist: () => ({ isConnected: true }) },
    "@/lib/anilist/sync": { resolveAnilistMediaId: async () => 10 },
    "@/lib/anilist/mutations": {
      fetchListEntry: async () => ({ entry: { id: 11, status: "CURRENT" } }),
      deleteListEntry,
    },
    "@/lib/mal/provider": { useMal: () => ({ isConnected: true }) },
    "@/lib/mal/mutations": {
      resolveMalMediaId: async () => 20,
      fetchListEntry: async () => ({ entry: { status: "watching" } }),
      deleteListEntry,
    },
    "@/lib/simkl/provider": { useSimkl: () => ({ isConnected: false }) },
    "@/lib/simkl/ids": {},
    "@/lib/simkl/list-status": {},
  });
  const render = () => hook.render({ meta: { id: "kitsu:1", type: "anime" }, isMovie: false });
  render();
  await flushPromises();
  for (const tracker of render()) assert.equal(await tracker.remove(), false);
  assert.deepEqual(
    render().map((item: { status: string }) => item.status),
    ["CURRENT", "watching"],
  );
  success = true;
  for (const tracker of render()) assert.equal(await tracker.remove(), true);
  for (const tracker of render()) {
    assert.equal(tracker.status, null);
    assert.equal(tracker.remove, null);
  }
  assert.deepEqual(calls, [11, 20, 11, 20]);
  hook.unmount();
});
