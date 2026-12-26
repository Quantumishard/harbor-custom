// @ts-expect-error Node test types are intentionally outside the browser-only tsconfig.
import assert from "node:assert/strict";
// @ts-expect-error Node test types are intentionally outside the browser-only tsconfig.
import test from "node:test";
import { REGISTRY_SEEDS } from "../src/lib/curated/catalog-registry.ts";
import { ANCHORS } from "../src/lib/feed/daily-rows-anchors.ts";
import { LANGUAGES } from "../src/lib/i18n/languages.ts";

const NO_AFFINITY = {} as never;
const shelves = ANCHORS.flatMap((entry) => entry.expand(NO_AFFINITY)).flatMap((row) => [
  row.title,
  row.kicker,
]);
const lists = REGISTRY_SEEDS.flatMap((list) => [list.title, list.blurb]);
const page = [
  "Browse by Country",
  "The canon",
  "Hide watched movies",
  "Checking watched movies...",
  "No unwatched titles available",
  "No titles available",
];

for (const { code } of LANGUAGES.filter((language) => language.code !== "en")) {
  test(`the rows of Discover have a name in ${code}`, async () => {
    const { default: words } = await import(`../src/lib/i18n/locales/${code}.ts`);
    const missing = [...shelves, ...lists, ...page].filter((key) => key && !(key in words));
    assert.deepEqual(missing, []);
  });
}
