import assert from "node:assert/strict";
import test from "node:test";
import { heroSlideIndices } from "../src/components/anime-hero/slide-window";
import { recentFailures } from "../src/lib/recent-failures";
import { flushPromises, hookHarness } from "./helpers/hook-harness";

test("an expanding Anime carousel shares pending logos and keeps the result for the current slide", async () => {
  const lookups: string[] = [];
  const resolvers = new Map<string, (url: string) => void>();
  const hook = hookHarness(
    "src/components/anime-hero/use-hero-logos.ts",
    "useHeroLogos",
    {
      "@/lib/logo": {
        resolveLogo: (_key: string, item: { id: string }) => {
          lookups.push(item.id);
          return new Promise<string>((resolve) => resolvers.set(item.id, resolve));
        },
      },
      "@/lib/providers/anime-format": {},
      "@/lib/providers/anime-hero-art-static": {},
      "@/lib/providers/tmdb/tmdb-image-lang": { imageLangParam: () => "en" },
      "@/lib/recent-failures": { recentFailures },
    },
    { localStorage: { getItem: () => null, setItem() {} } },
  );
  const settings = { tmdbKey: "", fanartKey: "" };
  const a = { id: "a" },
    b = { id: "b" };
  try {
    hook.render([a], settings);
    hook.render([a, b], settings);
    resolvers.get("a")!("logo-a");
    resolvers.get("b")!("logo-b");
    await flushPromises();
    assert.deepEqual(hook.render([a, b], settings), { a: "logo-a", b: "logo-b" });
    assert.deepEqual(lookups, ["a", "b"]);
  } finally {
    hook.unmount();
  }
});

test("Anime mounts only its neighbors in the original stacking order across the wrap point", () => {
  assert.deepEqual(heroSlideIndices(0, 0, 1), []);
  assert.deepEqual(heroSlideIndices(1, 0, 1), [0]);
  assert.deepEqual(heroSlideIndices(2, 1, 3), [0, 1]);
  assert.deepEqual(heroSlideIndices(10000, 0, 1), [0, 1, 9999]);
  assert.deepEqual(heroSlideIndices(10000, 9999, 3), [0, 1, 2, 9998, 9999]);
  assert.deepEqual(heroSlideIndices(10000, 4321, 1), [4320, 4321, 4322]);
});
