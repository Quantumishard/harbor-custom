import assert from "node:assert/strict";
import test from "node:test";
import { lruGet, lruSet } from "../src/lib/cache";
import { recentFailures } from "../src/lib/recent-failures";
import { hookHarness } from "./helpers/hook-harness";

test("spotlight and detail share bounded requests only within a matching metadata scope", async () => {
  let settings = { tmdbKey: "fixture", region: "US" };
  let calls = 0;
  let now = 0;
  const hook = hookHarness(
    "src/views/big-picture/use-bp-enrich.ts",
    "useBpEnrichment",
    {
      "@/lib/cache": { lruGet, lruSet },
      "@/lib/recent-failures": { recentFailures },
      "@/lib/active-profile-id": { activeProfileId: () => "test" },
      "@/lib/providers/tmdb/tmdb-client": { effectiveTmdbLanguage: () => "en" },
      "@/lib/settings": { useSettings: () => ({ settings }) },
      "@/lib/settings/load": {},
      "@/lib/providers/tmdb/tmdb-details": {
        tmdbDetails: async () => (++calls === 1 ? null : { title: "Title" }),
      },
    },
    { Date: { now: () => now } },
  );
  const source = hook.render();
  const meta = { type: "series", id: "1" };
  const pending = source.load(meta);
  assert.equal(pending, source.load(meta, true));
  assert.equal(await pending, null);
  assert.equal(await source.load(meta), null);
  assert.equal(calls, 1);
  const result = await source.load(meta, true);
  assert.equal(await source.load(meta), result);
  assert.equal(calls, 2);
  assert.equal(source.peek({ ...meta, type: "movie" }), undefined);
  for (let id = 2; id <= 25; id++) await source.load({ ...meta, id: String(id) });
  assert.equal(source.peek(meta), undefined);
  await source.load(meta);
  settings = { ...settings };
  assert.equal(hook.render(), source);
  settings = { ...settings, region: "CA" };
  assert.equal(hook.render().peek(meta), undefined);
  now += 300_001;
  assert.equal(source.peek(meta), undefined);
  hook.unmount();
});
