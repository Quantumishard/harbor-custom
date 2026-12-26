import assert from "node:assert/strict";
import test from "node:test";
import { catalogRuns } from "../src/components/catalog/catalog-runs";

const rows = Array.from({ length: 9 }, (_, index) => ({
  key: "row" + index,
  catalog: { metas: [index] },
}));

test("a late retry control preserves the leading catalog and the order of both runs", () => {
  assert.deepEqual(catalogRuns(rows), [{ start: 0, end: 9, scope: undefined }]);
  const retry = { key: rows[5].key };
  const split = [...rows.slice(0, 5), retry, ...rows.slice(6)];
  assert.deepEqual(catalogRuns(split), [
    { start: 0, end: 5, scope: undefined },
    { start: 6, end: 9, scope: retry.key },
  ]);
  assert.equal(catalogRuns([{ key: "library" }, ...split])[1].scope, retry.key);
});

test("short interrupted runs use tracks and unloaded shelves reserve no viewport", () => {
  const loading = { key: "waiting", catalog: { metas: [] } };
  const controls = { key: "actions" };
  assert.deepEqual(catalogRuns([loading, controls, loading]), []);
  assert.deepEqual(catalogRuns([...rows.slice(0, 3), loading, controls, rows[6]]), [
    { start: 5, end: 6, scope: undefined },
  ]);
});
