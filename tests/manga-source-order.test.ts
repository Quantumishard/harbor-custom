// @ts-expect-error Node test types are outside the browser tsconfig.
import assert from "node:assert/strict";
// @ts-expect-error Node test types are outside the browser tsconfig.
import { readFileSync } from "node:fs";
// @ts-expect-error Node test types are outside the browser tsconfig.
import test from "node:test";
import ts from "typescript";

function load() {
  const source = readFileSync(
    new URL("../src/lib/manga/sources/suwayomi/source-order.ts", import.meta.url),
    "utf8",
  );
  const js = ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  }).outputText;
  const exports: Record<string, any> = {};
  new Function("require", "exports", js)(() => {
    throw new Error("source-order.ts should have no runtime dependencies");
  }, exports);
  return exports;
}

const mod = load();
const byOrder = mod.bySuwayomiSourceOrder as <T>(
  order: string[],
  idOf: (i: T) => string,
  nameOf: (i: T) => string,
) => (a: T, b: T) => number;

type G = { sourceId: string; name: string };
const id = (g: G) => g.sourceId;
const name = (g: G) => g.name;
const groups: G[] = [
  { sourceId: "a", name: "Asura" },
  { sourceId: "b", name: "Batoto" },
  { sourceId: "c", name: "Comick" },
];
const ids = (list: G[]) => list.map((g) => g.sourceId);

test("no custom order keeps the alphabetical fallback", () => {
  assert.deepEqual(ids([...groups].sort(byOrder([], id, name))), ["a", "b", "c"]);
});

test("search groups follow the arranged source order", () => {
  assert.deepEqual(ids([...groups].sort(byOrder(["c", "a"], id, name))), ["c", "a", "b"]);
});

test("sources without a position fall in alphabetically after the ordered ones", () => {
  assert.deepEqual(ids([...groups].sort(byOrder(["b"], id, name))), ["b", "a", "c"]);
});

test("order entries that are absent from the results are ignored", () => {
  assert.deepEqual(ids([...groups].sort(byOrder(["z", "c"], id, name))), ["c", "a", "b"]);
});

type Search = <S, T>(
  sources: readonly S[],
  concurrency: number,
  search: (source: S) => Promise<T[]>,
  match?: (item: T) => boolean,
) => Promise<T[]>;
const searchPriority = mod.searchInPriorityOrder as Search;

test("a fast lower priority match waits for higher priority and preserves ranking", async () => {
  const resolve = new Map<string, (items: string[]) => void>();
  const started: string[] = [];
  let finished = false;
  const result = searchPriority(
    ["preferred", "fast", "third", "unused"],
    3,
    (source) => {
      started.push(source);
      return new Promise<string[]>((r) => resolve.set(source, r));
    },
    (item) => item.endsWith("match"),
  ).then((items) => {
    finished = true;
    return items;
  });
  await Promise.resolve();
  assert.deepEqual(started, ["preferred", "fast", "third"]);
  resolve.get("fast")!(["fast-match"]);
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(finished, false);
  resolve.get("preferred")!(["preferred-match", "preferred-other"]);
  const items = await result;
  assert.deepEqual(items, ["preferred-match", "preferred-other", "fast-match"]);
  assert.equal(started.includes("unused"), false);
  resolve.get("third")!([]);
});

test("a failed preferred source does not block an available lower source", async () => {
  const result = await searchPriority(
    ["preferred", "fallback"],
    2,
    async (source) => {
      if (source === "preferred") throw new Error("unavailable");
      return ["fallback-match"];
    },
    (item) => item.endsWith("match"),
  );
  assert.deepEqual(result, ["fallback-match"]);
});

test("exhaustive search returns ordered lists without losing distinct editions", async () => {
  const result = await searchPriority(["a", "b", "c"], 3, async (source) => {
    if (source === "a") await new Promise((r) => setTimeout(r, 10));
    return [source + "-1", source + "-2"];
  });
  assert.deepEqual(result, ["a-1", "a-2", "b-1", "b-2", "c-1", "c-2"]);
});

test("server orders remain independent and trailing slashes resolve the same server", () => {
  const old = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  const store = new Map<string, string>();
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => store.set(key, value),
    },
  });
  try {
    const revision = mod.suwayomiSourceOrderRevision();
    mod.saveSuwayomiSourceOrder("https://fixture-a.invalid/", ["c", "a", "c"]);
    mod.saveSuwayomiSourceOrder("https://fixture-b.invalid", ["b", "a"]);
    assert.deepEqual(mod.loadSuwayomiSourceOrder("https://fixture-a.invalid"), ["c", "a"]);
    assert.deepEqual(mod.loadSuwayomiSourceOrder("https://fixture-b.invalid/"), ["b", "a"]);
    assert.equal(mod.suwayomiSourceOrderRevision(), revision + 2);
    mod.saveSuwayomiSourceOrder("https://fixture-a.invalid", []);
    assert.deepEqual(mod.loadSuwayomiSourceOrder("https://fixture-a.invalid/"), []);
    assert.deepEqual(mod.loadSuwayomiSourceOrder("https://fixture-b.invalid"), ["b", "a"]);
  } finally {
    if (old) Object.defineProperty(globalThis, "localStorage", old);
    else Reflect.deleteProperty(globalThis, "localStorage");
  }
});
