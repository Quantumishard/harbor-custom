import assert from "node:assert/strict";
import test from "node:test";
import { hookHarness } from "./helpers/hook-harness.ts";

test("without progress of its own a season gets the same two empty lists at every drawing", () => {
  const nothing = () => {};
  const hook = hookHarness(
    "src/views/detail/anime-episodes/use-entry-tracker-watched.ts",
    "useEntryTrackerWatched",
    {
      "@/lib/aired": {},
      "@/lib/anilist/provider": { useAnilist: () => ({ isConnected: false }) },
      "@/lib/anilist/mutations": {},
      "@/lib/anilist/sync": {},
      "@/lib/mal/provider": { useMal: () => ({ isConnected: false }) },
      "@/lib/mal/mutations": {},
      "@/lib/tracker-status-events": { useTrackerStatusVersion: nothing },
    },
  );
  const first = hook.render([]);
  const second = hook.render([]);
  assert.equal(first.anilist.size + first.mal.size, 0);
  assert.equal(first.anilist, second.anilist);
  assert.equal(first.mal, second.mal);
});
