// @ts-expect-error Node test types are intentionally outside the browser-only tsconfig.
import assert from "node:assert/strict";
// @ts-expect-error Node test types are intentionally outside the browser-only tsconfig.
import test from "node:test";
import "./_localstorage-stub.ts";

// A Rust user-data.json behind a fake Tauri bridge; durable-store reads the bridge only at call time.
let userDataFile: string | null = null;
let readFails = false;
let writes = 0;
(globalThis as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__ = {
  invoke: async (cmd: string, args: { content?: string }) => {
    if (cmd === "user_data_read") {
      if (readFails) throw new Error("Access is denied. (os error 5)");
      return userDataFile;
    }
    if (cmd === "user_data_write") {
      writes += 1;
      userDataFile = args.content ?? null;
      return null;
    }
    throw new Error(`unexpected command ${cmd}`);
  },
  transformCallback: () => 0,
};

const KEY = "harbor.watchevents.v1.p1";
const fresh = () => import(`../src/lib/durable-store.ts?case=${Math.random()}`);
const fileKeys = () => JSON.parse(userDataFile ?? "{}") as Record<string, string>;

function reset(file: string | null): void {
  localStorage.clear();
  userDataFile = file;
  readFails = false;
}

test("first launch after the update copies existing localStorage into a new file without losing anything", async () => {
  reset(null);
  const history = JSON.stringify([
    { id: "tt0903747", type: "series", name: "Breaking Bad", season: 1, episode: 2, at: 1 },
    { id: "tt0111161", type: "movie", name: "The Shawshank Redemption", at: 2 },
  ]);
  const old: Record<string, string> = {
    [KEY]: history,
    "harbor.watchevents.v1.p2": "[]",
    "harbor.watchevents.v1": '[{"id":"legacy"}]',
    "harbor.settings": '{"region":"US"}',
  };
  for (const [key, value] of Object.entries(old)) localStorage.setItem(key, value);
  await (await fresh()).loadDurableStore();
  for (const [key, value] of Object.entries(old)) assert.equal(localStorage.getItem(key), value);
  assert.deepEqual(fileKeys(), {
    [KEY]: history,
    "harbor.watchevents.v1.p2": "[]",
    "harbor.watchevents.v1": '[{"id":"legacy"}]',
  });
});

test("a cleared WebView gets its durable keys back from user-data.json", async () => {
  reset(JSON.stringify({ [KEY]: '[{"id":"tt1"}]', "harbor.other": "x" }));
  await (await fresh()).loadDurableStore();
  assert.equal(localStorage.getItem(KEY), '[{"id":"tt1"}]');
  assert.equal(localStorage.getItem("harbor.other"), null, "only listed prefixes are restored");
});

test("a storage that is emptied while Harbor runs gets its things back at once", async () => {
  reset(null);
  localStorage.setItem(KEY, "of today");
  const store = await fresh();
  await store.loadDurableStore();
  localStorage.clear();
  localStorage.setItem("harbor.watchevents.v1.p2", "written since");
  await store.flushDurableStore();
  assert.equal(localStorage.getItem(KEY), "of today");
  assert.deepEqual(fileKeys(), { [KEY]: "of today", "harbor.watchevents.v1.p2": "written since" });
});

test("what does not get into the storage any more stays in user-data.json", async (t: import("node:test").TestContext) => {
  reset(JSON.stringify({ [KEY]: "on disk" }));
  t.mock.method(localStorage, "setItem", () => {
    throw new DOMException("full", "QuotaExceededError");
  });
  await (await fresh()).loadDurableStore();
  assert.deepEqual(fileKeys(), { [KEY]: "on disk", "__harbor.pendingRestore.v1": [KEY] });
});

test("a storage that is emptied before everything was back in it gets the rest back, too", async (t: import("node:test").TestContext) => {
  const BIG = "harbor.watchlist.v1.p1";
  reset(JSON.stringify({ [KEY]: "small", [BIG]: "does not fit" }));
  const write = localStorage.setItem.bind(localStorage);
  t.mock.method(localStorage, "setItem", (key: string, value: string) => {
    if (key === BIG) throw new DOMException("full", "QuotaExceededError");
    write(key, value);
  });
  const store = await fresh();
  await store.loadDurableStore();
  localStorage.clear();
  localStorage.setItem("harbor.watchevents.v1.p2", "written since");
  await store.flushDurableStore();
  assert.equal(localStorage.getItem(KEY), "small");
  assert.deepEqual(fileKeys(), {
    [KEY]: "small",
    [BIG]: "does not fit",
    "harbor.watchevents.v1.p2": "written since",
    "__harbor.pendingRestore.v1": [BIG],
  });
});

test("names that are removed together leave the file, too, when the storage never had them", async (t: import("node:test").TestContext) => {
  reset(JSON.stringify({ [KEY]: "[]", "harbor.watchevents.v1.p2": "[]" }));
  t.mock.method(localStorage, "setItem", () => {
    throw new DOMException("full", "QuotaExceededError");
  });
  const store = await fresh();
  await store.loadDurableStore();
  store.removeNames((name: string) => name.split(".").includes("p1"));
  await store.flushDurableStore();
  assert.deepEqual(fileKeys(), {
    "harbor.watchevents.v1.p2": "[]",
    "__harbor.pendingRestore.v1": ["harbor.watchevents.v1.p2"],
  });
});

test("existing localStorage wins over an older file", async () => {
  reset(JSON.stringify({ [KEY]: "old" }));
  localStorage.setItem(KEY, "newer");
  await (await fresh()).loadDurableStore();
  assert.equal(localStorage.getItem(KEY), "newer");
  assert.deepEqual(fileKeys(), { [KEY]: "newer" });
});

test("after reconciling once, the file never resurrects a key the app removed", async () => {
  reset(null);
  localStorage.setItem(KEY, "v1");
  const first = await fresh();
  await first.loadDurableStore();
  localStorage.removeItem(KEY);
  first.syncDurableStore();
  await first.flushDurableStore();
  assert.deepEqual(fileKeys(), {});
  userDataFile = JSON.stringify({ [KEY]: "stale" });
  await (await fresh()).loadDurableStore();
  assert.equal(localStorage.getItem(KEY), null);
});

test("names that are removed together leave the file as well, without being told to", async (t: import("node:test").TestContext) => {
  reset(null);
  for (const name of [KEY, "harbor.watchevents.v1.p2", "harbor.watchevents.v1.p1.more"])
    localStorage.setItem(name, "[]");
  const store = await fresh();
  await store.loadDurableStore();
  t.mock.timers.enable({ apis: ["setTimeout"] });
  store.removeNames((name: string) => name.split(".").includes("p1"));
  assert.deepEqual(
    Object.keys({ ...localStorage }).filter((name) => name.includes("p1")),
    [],
  );
  t.mock.timers.tick(10_000);
  await new Promise(setImmediate);
  assert.deepEqual(Object.keys(fileKeys()), ["harbor.watchevents.v1.p2"]);
});

test("durableSetItem writes localStorage at once and a burst reaches the file once", async () => {
  reset(null);
  const store = await fresh();
  await store.loadDurableStore();
  const before = writes;
  store.durableSetItem(KEY, "a");
  store.durableSetItem(KEY, "b");
  assert.equal(localStorage.getItem(KEY), "b");
  await store.flushDurableStore();
  assert.equal(fileKeys()[KEY], "b");
  assert.equal(writes, before + 1);
});

for (const [name, corrupt] of [
  ["truncated JSON", '{"harbor.watchevents.v1.p1": "[{\\"id'],
  ["an array", '["harbor.watchevents.v1.p1"]'],
  ["an empty file", ""],
] as const) {
  test(`a corrupt user-data.json (${name}) keeps localStorage and is rewritten from it`, async () => {
    reset(corrupt);
    localStorage.setItem(KEY, "kept");
    await (await fresh()).loadDurableStore();
    assert.equal(localStorage.getItem(KEY), "kept");
    assert.deepEqual(fileKeys(), { [KEY]: "kept" });
  });
}

test("an unreadable file leaves localStorage alone and is never overwritten", async () => {
  reset(JSON.stringify({ [KEY]: "on disk" }));
  readFails = true;
  localStorage.setItem("harbor.watchevents.v1.p2", "local");
  const store = await fresh();
  await store.loadDurableStore();
  store.durableSetItem(KEY, "x");
  await store.flushDurableStore();
  assert.equal(localStorage.getItem("harbor.watchevents.v1.p2"), "local");
  assert.deepEqual(fileKeys(), { [KEY]: "on disk" });
});

test("setItemWithRecovery reaches user-data.json for durable keys only", async () => {
  reset(null);
  const store = await import("../src/lib/durable-store.ts");
  await store.loadDurableStore();
  const { setItemWithRecovery } = await import("../src/lib/storage-recovery.ts");
  assert.equal(setItemWithRecovery(KEY, "via recovery"), true);
  assert.equal(setItemWithRecovery("harbor.omdb.v1", "cache"), true);
  await store.flushDurableStore();
  assert.deepEqual(fileKeys(), { [KEY]: "via recovery" });
});

test("what a whole backup does not have stays away", async () => {
  reset(null);
  const store = await import("../src/lib/durable-store.ts");
  await store.loadDurableStore();
  store.durableSetItem(KEY, "before the restore");
  await store.flushDurableStore();
  const { applyBackup } = await import("../src/lib/backup.ts");
  const data = { "harbor.watchevents.v1.p2": "restored", "harbor.unheard-of": "x" };
  await applyBackup({ format: "harbor-backup", version: 1, app: "old", exportedAt: "", data });
  await store.flushDurableStore();
  assert.deepEqual(fileKeys(), { "harbor.watchevents.v1.p2": "restored" });
});

test("profile keys separated by a colon are durable too", async () => {
  const { isDurableKey } = await fresh();
  assert.equal(isDurableKey("harbor.watchevents.v1"), true);
  assert.equal(isDurableKey("harbor.watchevents.v1.p1"), true);
  assert.equal(isDurableKey("harbor.watchevents.v1:p1"), true);
  assert.equal(isDurableKey("harbor.watchevents.v10"), false);
});
