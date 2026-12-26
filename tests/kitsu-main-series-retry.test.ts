import assert from "node:assert/strict";
import test from "node:test";
import { evaluateModule, quietImports } from "./helpers/module-dom.ts";
import { cacheParts, flaky, schedulerPart } from "./helpers/flaky-service.ts";

const parent = {
  data: [
    {
      attributes: { role: "parent_story" },
      relationships: { destination: { data: { id: "7", type: "anime" } } },
    },
  ],
  included: [{ id: "7", type: "anime", attributes: { subtype: "TV", episodeCount: 12 } }],
};

const kitsu = (service: ReturnType<typeof flaky>) =>
  evaluateModule(
    "src/lib/providers/kitsu.ts",
    quietImports({
      ...cacheParts,
      ...schedulerPart,
      "@/lib/metadata-policy": { addonOnlyMetadata: () => false },
      "@/lib/media-cache": {
        loadMedia: async (_name: string, key: string[]) => ({
          value: await service.fetch(key[0]),
          storedAt: 0,
        }),
        metadataCacheTtl: () => 0,
        mediaCacheGeneration: () => 0,
        onMediaCacheClear: () => {},
      },
    }),
  );

test("the series a film belongs to is asked for again after Kitsu did not answer", async () => {
  const service = flaky(null, parent);
  const { kitsuMainTvSeries } = kitsu(service);
  assert.equal(await kitsuMainTvSeries(1), null);
  assert.equal(await kitsuMainTvSeries(1), 7);
  assert.equal(await kitsuMainTvSeries(1), 7);
  assert.equal(service.asked.length, 2);
});

test("related titles are none for a page, but unknown for who has to know", async () => {
  const { kitsuRelated, kitsuRelatedOrNull } = kitsu(flaky(null));
  assert.deepEqual(await kitsuRelated(1), []);
  assert.equal(await kitsuRelatedOrNull(1), null);
});
