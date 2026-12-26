import assert from "node:assert/strict";
import test from "node:test";
import { saveSnapshot, snapshotCount } from "../src/lib/snapshots.ts";
import { chars, quotaStorage, withStorage, type Seed } from "./helpers/quota-storage.ts";

const INDEX_KEY = "harbor.snap.index";
const MIRROR: [string, string] = ["harbor.nuvio.watched_items.account.slot.1", "w".repeat(20_000)];
const frame = (c: string, size = 8_000) => `data:image/jpeg;base64,${c.repeat(size)}`;
const indexIds = (raw: string | null) =>
  (JSON.parse(raw ?? "[]") as Array<{ id: string }>).map((e) => e.id);

/** Storage recovery deleted the `gone*` frames for another save and left the index as it was. */
function staleIndex(gone: number, kept: number) {
  const now = Date.now();
  return [
    ...Array.from({ length: gone }, (_, i) => ({ id: `gone${i}`, t: now - 100_000 + i })),
    ...Array.from({ length: kept }, (_, i) => ({ id: `kept${i}`, t: now - 1_000 + i })),
  ];
}

const keptFrames = (n: number, size?: number): Seed =>
  Array.from({ length: n }, (_, i): [string, string] => [`harbor.snap.kept${i}`, frame("f", size)]);

test("saving a frame reads each existing frame only once for filtering and eviction", () => {
  const seed: Seed = [...keptFrames(2, 700_000), [INDEX_KEY, JSON.stringify(staleIndex(0, 2))]];
  const storage = quotaStorage(seed, Number.MAX_SAFE_INTEGER);
  const reads: string[] = [];
  const get = storage.getItem;
  storage.getItem = (key) => {
    if (key.startsWith("harbor.snap.kept")) reads.push(key);
    return get(key);
  };
  withStorage(storage, () => saveSnapshot("new", frame("g")));
  assert.deepEqual(reads, ["harbor.snap.kept0", "harbor.snap.kept1"]);
  assert.deepEqual(indexIds(get(INDEX_KEY)), ["kept1", "new"]);
});

test("Settings counts only the frames that still exist", () => {
  const seed: Seed = [...keptFrames(2), [INDEX_KEY, JSON.stringify(staleIndex(3, 2))]];
  withStorage(quotaStorage(seed, Number.MAX_SAFE_INTEGER), () => {
    assert.equal(snapshotCount(), 2);
  });
});

test("index entries of deleted frames don't stop the next frame from saving", () => {
  const seed: Seed = [MIRROR, ...keptFrames(5), [INDEX_KEY, JSON.stringify(staleIndex(60, 5))]];
  const storage = quotaStorage(seed, chars(seed) + 2_000);
  withStorage(storage, () => {
    saveSnapshot("new", frame("g"));
    assert.ok(storage.getItem("harbor.snap.new") === frame("g"), "the new frame is saved");
    assert.equal(storage.getItem("harbor.snap.kept0"), null, "by evicting the oldest real frame");
    assert.deepEqual(indexIds(storage.getItem(INDEX_KEY)), [
      "kept1",
      "kept2",
      "kept3",
      "kept4",
      "new",
    ]);
    assert.equal(snapshotCount(), 5);
  });
});

test("an index that isn't a list of entries counts as empty", () => {
  for (const raw of ["{}", "5", '"x"', "[null]", '[{"id":1}]', "null"]) {
    withStorage(quotaStorage([[INDEX_KEY, raw]], Number.MAX_SAFE_INTEGER), () => {
      assert.equal(snapshotCount(), 0, raw);
    });
  }
});

const frameChars = (storage: ReturnType<typeof quotaStorage>) =>
  [...storage.values]
    .filter(([k]) => k.startsWith("harbor.snap.") && k !== INDEX_KEY)
    .reduce((n, [, v]) => n + v.length, 0);

test("saved frames keep to a quarter of the store", () => {
  const storage = quotaStorage([], 5_242_880);
  withStorage(storage, () => {
    for (let i = 0; i < 26; i++) {
      saveSnapshot(`tt${i}`, frame(String.fromCharCode(97 + i), 100_000));
    }
    assert.ok(frameChars(storage) <= 5_242_880 / 4, String(frameChars(storage)));
    // 13 frames of 100,023 characters fit in 1,310,720; the oldest went first.
    const kept = Array.from({ length: 13 }, (_, i) => `tt${i + 13}`);
    assert.deepEqual(indexIds(storage.getItem(INDEX_KEY)), kept);
    assert.equal(snapshotCount(), 13);
  });
});

test("a frame save gives back the room it took from a store that had it", () => {
  const seed: Seed = [
    MIRROR,
    ...keptFrames(4, 5_000),
    [INDEX_KEY, JSON.stringify(staleIndex(0, 4))],
  ];
  // 40,000 characters free before the save: room for 32,768 more and the frame, not both.
  const storage = quotaStorage(seed, chars(seed) + 40_000);
  withStorage(storage, () => {
    saveSnapshot("new", frame("g", 10_000));
    assert.ok(storage.getItem("harbor.snap.new") === frame("g", 10_000), "the new frame is saved");
    assert.deepEqual(indexIds(storage.getItem(INDEX_KEY)), ["kept1", "kept2", "kept3", "new"]);
    assert.doesNotThrow(() => storage.setItem("harbor.layout.next", "x".repeat(32 * 1024)));
    assert.equal(storage.getItem(MIRROR[0]), MIRROR[1], "only frames give way");
    assert.equal(storage.getItem("harbor.storage.probe"), null, "the room check leaves nothing");
  });
});

test("on a store that stays full, frames don't pay for what other data takes", () => {
  const seed: Seed = [
    MIRROR,
    ...keptFrames(10, 16_000),
    [INDEX_KEY, JSON.stringify(staleIndex(0, 10))],
  ];
  const storage = quotaStorage(seed, chars(seed));
  withStorage(storage, () => {
    for (let i = 0; i < 10; i++) {
      saveSnapshot(`tt${i}`, frame("g", 16_000));
      // Another writer takes whatever room it finds before the next frame.
      try {
        storage.setItem(`harbor.other.${i}`, "o".repeat(30_000));
      } catch {
        /* full */
      }
    }
    assert.equal(snapshotCount(), 10, "each new frame takes the place of one old frame");
  });
});

test("when only the new frame fits it is kept, even without that room", () => {
  const seed: Seed = [MIRROR, [INDEX_KEY, "[]"]];
  // Room for the probe before the save, but not for the frame and the probe after it.
  const storage = quotaStorage(seed, chars(seed) + 40_000);
  withStorage(storage, () => {
    saveSnapshot("new", frame("g", 20_000));
    assert.ok(storage.getItem("harbor.snap.new") === frame("g", 20_000));
    assert.deepEqual(indexIds(storage.getItem(INDEX_KEY)), ["new"]);
  });
});
