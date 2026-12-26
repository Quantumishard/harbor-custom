// @ts-expect-error Node test types are intentionally outside the browser-only tsconfig.
import assert from "node:assert/strict";
// @ts-expect-error Node test types are intentionally outside the browser-only tsconfig.
import test from "node:test";
import { awardKey, cleanMeta, filterSpecRows } from "../src/views/anime/catalog-items";
import type { Meta } from "../src/lib/cinemeta";

const title = (name: string): Meta => ({ id: name, name, type: "series" });
const row = (...metas: Meta[]) => ({ metas, ready: true, page: 1, hasMore: false });

test("anime layouts share cleaned faces while keeping billboard titles selectable", () => {
  const sequel = title("Sample Season 2");
  const upcoming = row(sequel);
  const catalog = {
    airing: row(sequel, title("Sample"), title("Alternate")),
    "top-tv": row(sequel),
    "genre-action": row(sequel),
    upcoming,
  };
  const picture = filterSpecRows(catalog, [title("Alternate")]);
  assert.deepEqual(
    picture.airing.metas.map((m) => m.name),
    ["Sample"],
  );
  assert.equal(picture.airing.metas[0], cleanMeta(sequel));
  assert.deepEqual(picture["top-tv"].metas, []);
  assert.equal(picture["genre-action"].metas[0], picture.airing.metas[0]);
  assert.equal(picture.upcoming, upcoming);
  assert.equal(awardKey(sequel), awardKey(title("Sample 2")));
  assert.equal(sequel.name, "Sample Season 2");
  const standard = filterSpecRows(catalog, [title("Alternate")], [title("Sample")]);
  assert.deepEqual(standard.airing.metas, []);
  assert.deepEqual(standard["genre-action"].metas, []);
  assert.equal(standard.upcoming, upcoming);
  const replacement = { ...sequel, poster: "new.png" };
  assert.equal(cleanMeta(replacement).poster, "new.png");
});
