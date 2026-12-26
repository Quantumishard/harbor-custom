// @ts-expect-error Node test types are intentionally outside the browser-only tsconfig.
import assert from "node:assert/strict";
// @ts-expect-error Node test types are intentionally outside the browser-only tsconfig.
import { readFileSync } from "node:fs";
// @ts-expect-error Node test types are intentionally outside the browser-only tsconfig.
import test from "node:test";
import ts from "typescript";
import type { LibraryItem } from "../src/lib/stremio";

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

function sortHarness(resumeTimes: Map<string, number>) {
  const helper = read("src/lib/stremio.ts").match(/export function cwSortKey\([\s\S]*?\n\}/)?.[0];
  assert.ok(helper, "shared CW sort helper must exist");
  const sort = read("src/lib/stremio.ts").match(
    /export function sortCwCandidates[\s\S]*?\n\}/,
  )?.[0];
  assert.ok(sort);
  for (const file of ["src/views/anime.tsx", "src/views/big-picture/use-bp-anime-cw.ts"]) {
    assert.match(read(file), /sortCwCandidates\(/);
  }
  let reads = 0;
  const code = ts.transpileModule(helper + "\n" + sort, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  }).outputText;
  const module = { exports: {} };
  new Function("module", "exports", "resumeForItem", code)(
    module,
    module.exports,
    (item: LibraryItem) => {
      reads++;
      return { t: resumeTimes.get(item._id) ?? 0 };
    },
  );
  return {
    sort: (module.exports as { sortCwCandidates: (items: LibraryItem[]) => LibraryItem[] })
      .sortCwCandidates,
    reads: () => reads,
  };
}

function item(id: string, date: string): LibraryItem {
  return {
    _id: id,
    type: "series",
    name: id,
    removed: false,
    _mtime: date,
    state: { lastWatched: date, timeOffset: 100, duration: 1000 },
  };
}

test("Anime CW puts freshly resumed items ahead of newer cloud timestamps", () => {
  const resumed = item("resume", "2026-09-01T00:00:00Z");
  const cloud = item("cloud", "2026-09-10T00:00:00Z");
  const h = sortHarness(new Map([[resumed._id, Date.parse("2026-09-12T00:00:00Z")]]));
  assert.deepEqual(
    h.sort([cloud, resumed]).map((i) => i._id),
    ["resume", "cloud"],
  );
});

test("Anime CW retains timestamp ordering without local resume and handles missing dates", () => {
  const h = sortHarness(new Map());
  const older = item("older", "2026-09-01T00:00:00Z");
  const newer = item("newer", "2026-09-10T00:00:00Z");
  const missing = item("missing", "invalid");
  assert.deepEqual(
    h.sort([missing, older, newer]).map((i) => i._id),
    ["newer", "older", "missing"],
  );
  assert.equal(h.reads(), 3);
  const tied = { ...older, _id: "tie" };
  assert.deepEqual(h.sort([older, tied]), [older, tied]);
});

test("membership and ordering use a single resume read per pass and respect the next profile", async () => {
  const { createCwScan, sortCwCandidates } = await import("../src/lib/stremio");
  const previous = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  let reads = 0;
  let activeId = "a";
  const storage = {
    getItem(key: string) {
      if (key === "harbor.profiles.v1")
        return JSON.stringify({ activeId, profiles: [{ id: "a" }, { id: "b" }] });
      if (key === "harbor.resume") reads++;
      if (key === "harbor.resume.private.v1.a")
        return JSON.stringify({ resume: { ms: 100, t: 500 } });
      return null;
    },
  };
  try {
    Object.defineProperty(globalThis, "localStorage", { configurable: true, value: storage });
    const candidates = [
      { ...item("resume", "invalid"), state: undefined },
      item("cloud", "invalid"),
    ];
    function scanIds() {
      const scan = createCwScan();
      return sortCwCandidates(candidates.filter(scan.isMember), scan.resume).map((i) => i._id);
    }
    assert.deepEqual(scanIds(), ["resume", "cloud"]);
    assert.equal(reads, 1);
    activeId = "b";
    assert.deepEqual(scanIds(), ["cloud"]);
    assert.equal(reads, 2);
  } finally {
    if (previous) Object.defineProperty(globalThis, "localStorage", previous);
    else Reflect.deleteProperty(globalThis, "localStorage");
  }
});
