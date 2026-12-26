import assert from "node:assert/strict";
import test from "node:test";
import { loadModule, readSource } from "../scripts/benchmark-discover.mjs";

function themes() {
  const storage = { legacy: null, saved: [], changes: 0, writable: true };
  let finish;
  const pending = new Promise((resolve) => {
    finish = resolve;
  });
  const api = loadModule(
    readSource("src/lib/custom-themes.ts"),
    {
      "./theme": { FONT_PAIRS: {} },
      "./storage-recovery": {},
      "./theme-js-consent": {},
      "./theme-storage": {
        CUSTOM_THEMES_KEY: "custom-themes",
        themeKvRead: () => pending,
        themeKvPut: async (_key, text) => {
          storage.saved.push(JSON.parse(text));
          return storage.writable;
        },
      },
    },
    {
      indexedDB: {},
      localStorage: {
        getItem: () => storage.legacy,
        removeItem: () => {
          storage.legacy = null;
        },
      },
    },
  );
  api.subscribeCustomThemes(() => storage.changes++);
  const theme = { ...JSON.parse(api.getStarterTemplate()), id: "user:sample" };
  return { api, storage, theme, finish: (list) => finish(JSON.stringify(list)) };
}

test("late theme storage with no additional presets leaves mounted scenes intact", async () => {
  for (const empty of [true, false]) {
    const { api, storage, theme, finish } = themes();
    const list = empty ? [] : [theme];
    storage.legacy = JSON.stringify(list);
    const first = api.getCustomThemes();
    finish(list);
    await api.hydrateCustomThemes();
    assert.equal(api.getCustomThemes(), first);
    assert.equal(storage.changes, 0);
    assert.deepEqual(storage.saved, []);
    assert.equal(storage.legacy, null);
  }
});

test("themes found after startup reach all readers once without rewriting identical data", async () => {
  const { api, storage, theme, finish } = themes();
  const pending = api.hydrateCustomThemes();
  assert.deepEqual(api.getCustomThemes(), []);
  finish([theme]);
  await pending;
  await api.hydrateCustomThemes();
  assert.deepEqual(api.getCustomThemes(), [theme]);
  assert.equal(storage.changes, 1);
  assert.deepEqual(storage.saved, []);
});

test("legacy edits win on a merge and survive a failed migration", async () => {
  const { api, storage, theme, finish } = themes();
  const other = { ...theme, id: "user:other" };
  storage.legacy = JSON.stringify([theme]);
  storage.writable = false;
  const pending = api.hydrateCustomThemes();
  finish([{ ...theme, css: "obsolete" }, other]);
  await pending;
  assert.deepEqual(api.getCustomThemes(), [theme, other]);
  assert.deepEqual(storage.saved, [[theme, other]]);
  assert.deepEqual(JSON.parse(storage.legacy), [theme]);
  assert.equal(storage.changes, 1);
});

test("webOS reads theme storage during launch and consumes the result only once", async () => {
  await import("./_indexeddb-stub.ts");
  const api = loadModule(readSource("src/lib/theme-storage.ts"), {}, { indexedDB });
  const key = api.CUSTOM_THEMES_KEY;
  assert.equal(key, "custom-themes");
  await api.themeKvPut(key, "first");
  await api.prefetchCustomThemes();
  const db = await new Promise((resolve) => {
    const open = indexedDB.open("harbor-theme", 1);
    open.onsuccess = () => resolve(open.result);
  });
  db.transaction("kv", "readwrite").objectStore("kv").put("next", key);
  assert.equal(await api.themeKvGet("bg"), null);
  assert.equal(await api.themeKvGet(key), "first");
  assert.equal(await api.themeKvGet(key), "next");
  await api.prefetchCustomThemes();
  await api.themeKvPut(key, "edited");
  assert.equal(await api.themeKvGet(key), "edited");
  await api.prefetchCustomThemes();
  await api.themeKvDelete(key);
  assert.equal(await api.themeKvGet(key), null);
});
