import assert from "node:assert/strict";
import test from "node:test";
import * as jsx from "react/jsx-runtime";
import { renderToStaticMarkup } from "react-dom/server";
import { JSDOM } from "jsdom";
import { SkeletonStrip } from "../src/components/skeleton-strip";
import { loadModule, readSource } from "../scripts/benchmark-discover.mjs";
import { initialAnimeRows } from "../src/views/anime/load-anime-rows";

test("Anime probes use the live provider policy and the same keys as fetching each first page", async () => {
  let hidden = true;
  let addonOnly = false;
  const reads = [];
  const result = [{ id: "mal:7", name: "Cached" }];
  const jikan = loadModule(readSource("src/lib/providers/jikan.ts"), {
    "@/lib/cache": {},
    "@/lib/metadata-policy": { addonOnlyMetadata: () => addonOnly },
    "@/lib/addons-store/adult-filter": { adultContentHidden: () => hidden },
    "./jikan-cache": {
      catalogGet: (key) => {
        reads.push(key);
        return result;
      },
    },
    "./anime-catalog-client": { animeCatalogRequest: () => assert.fail("Unexpected request") },
  });
  const { SPECS } = loadModule(readSource("src/views/anime/anime-rows.tsx"), {
    "react/jsx-runtime": jsx,
    "@/lib/providers/jikan": jikan,
    "@/lib/settings": {},
    "@/lib/theme": {},
    "@/lib/platform": {},
    "@/components/skeleton-strip": {},
  });
  for (hidden of [true, false]) {
    const initial = initialAnimeRows(SPECS, true);
    const keys = reads.splice(0);
    assert.equal(new Set(keys).size, SPECS.length);
    assert.equal(
      keys[0],
      hidden ? "/seasons/now?limit=25&page=1&sfw=true" : "/seasons/now?limit=25&page=1",
    );
    for (const spec of SPECS) {
      assert.equal(initial[spec.key].metas, result);
      assert.equal(await spec.fetcher(1), result);
    }
    assert.deepEqual(reads.splice(0), keys);
  }
  addonOnly = true;
  assert.ok(Object.values(initialAnimeRows(SPECS, true)).every((row) => !row.ready));
  for (const spec of SPECS) assert.deepEqual(await spec.fetcher(1), []);
  assert.equal(reads.length, 0);
});

test("Anime keeps the poster geometry with one sweep per loading row on webOS", () => {
  let tv = true,
    builtIn = true;
  const { RowSkeleton } = loadModule(readSource("src/views/anime/anime-rows.tsx"), {
    "react/jsx-runtime": jsx,
    "@/components/skeleton-strip": { SkeletonStrip },
    "@/lib/providers/jikan": {
      GENRE: {},
      jikanGenreCatalog: () => async () => [],
      jikanEraCatalog: () => async () => [],
    },
    "@/lib/settings": {
      useSettings: () => ({ settings: { posterScale: 1.25, posterRadius: 16 } }),
    },
    "@/lib/platform": { isWebOsTv: () => tv, isTvBuild: () => tv },
    "@/lib/theme": { usesBuiltInStyles: () => builtIn },
  });
  const tiles = (shape) => {
    const markup = renderToStaticMarkup(jsx.jsx(RowSkeleton, { shape, title: "Test" }));
    return JSDOM.fragment(markup).querySelectorAll(".harbor-skel");
  };
  const posters = tiles("portrait");
  assert.equal(posters.length, 1);
  const style = decodeURIComponent(posters[0].getAttribute("style"));
  assert.match(style, /height:270px/);
  assert.ok(style.includes('width="180" height="270" rx="16"'));
  const wide = tiles("landscape");
  assert.equal(wide.length, 1);
  assert.match(wide[0].getAttribute("style"), /height:146.25px/);
  builtIn = false;
  assert.equal(tiles("portrait").length, 14);
  builtIn = true;
  tv = false;
  assert.equal(tiles("landscape").length, 8);
});
