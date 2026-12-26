import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import ts from "typescript";

function load(path, mocks) {
  const source = readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(source, {
    fileName: path,
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.ReactJSX,
    },
  });
  const module = { exports: {} };
  new Function("require", "module", "exports", outputText)(
    (name) => {
      assert.ok(Object.hasOwn(mocks, name), name);
      return mocks[name];
    },
    module,
    module.exports,
  );
  return module.exports;
}
const entry = (chapterNumber = "20", extra = {}) => ({
  id: "manga",
  title: "Fixture manga",
  chapterId: "chapter",
  chapterNumber,
  chapterLabel: chapterNumber,
  page: 8,
  totalPages: 10,
  updatedAt: 1,
  ...extra,
});
const delay = () => new Promise((resolve) => setTimeout(resolve, 0));
function setup({ remote = 50, deferred = false } = {}) {
  let progress = entry(),
    reading = { mangaId: "manga" },
    account = "account",
    confirmed = remote;
  const listeners = new Set(),
    events = [],
    reads = [],
    writes = [];
  let release;
  const check = async (_title, chapter, id, opts) => {
    reads.push(chapter);
    if (deferred)
      await new Promise((resolve) => {
        release = resolve;
      });
    if (chapter <= confirmed) return { result: "noop", id, progress: confirmed };
    if (opts.signal.aborted || !opts.beforeWrite()) return { result: "cancelled", id };
    writes.push(chapter);
    confirmed = chapter;
    return { result: "synced", id, progress: chapter };
  };
  const subscribe = (cb) => {
    listeners.add(cb);
    return () => listeners.delete(cb);
  };
  const deps = {
    listMangaProgress: () => [progress],
    subscribeMangaProgress: subscribe,
    getMangaReading: () => reading,
    subscribeMangaReading: subscribe,
    anilistMangaAuthed: () => true,
    malMangaAuthed: () => false,
    anilistMangaAccount: () => account,
    malMangaAccount: () => null,
    getMangaMatchEntry: () => ({ id: "42", confirmed: true }),
    getMangaMatchTitle: () => null,
    pushAnilistManga: check,
    pushMalManga: check,
    emitMangaSync: (_, e) => events.push(e.kind),
  };
  const m = load("src/lib/manga-tracking.tsx", {
    react: { useEffect() {} },
    "@/lib/features/install": {},
    "@/lib/manga-progress": deps,
    "@/lib/manga/tracking-anilist": deps,
    "@/lib/manga/tracking-mal": deps,
    "@/lib/manga/sync": deps,
    "@/lib/manga-match": { ...deps, normalizeTitle: (s) => s },
    "@/lib/manga-reading-state": deps,
    "@/lib/profiles": {},
  });
  return {
    m,
    events,
    reads,
    writes,
    start: () => m.startMangaTracking("fixture", deps),
    update: (n, extra) => {
      progress = entry(n, extra);
      for (const cb of listeners) cb();
    },
    private: () => {
      reading = null;
      for (const cb of listeners) cb();
    },
    release: () => release?.(),
  };
}
test("older chapters stay silent, only a real increment shows synchronization", async () => {
  const h = setup();
  const stop = h.start();
  try {
    await delay();
    assert.deepEqual(h.events, []);
    assert.deepEqual(h.reads, [20]);
    h.update("21");
    h.update("50");
    await delay();
    assert.deepEqual(h.reads, [20]);
    h.update("51");
    await delay();
    assert.deepEqual(h.events, ["syncing", "ok"]);
    assert.deepEqual(h.writes, [51]);
  } finally {
    stop();
  }
});
test("fractional chapters never round up, unknown and up-next chapters never sync", () => {
  const { m } = setup();
  for (const [n, expected] of [
    ["10.5", 10],
    ["10.99", 10],
    ["0.5", null],
    ["10 extra", null],
    ["12-13", null],
    ["1e5", null],
  ])
    assert.equal(m.candidateChapter(entry(n)), expected);
  assert.equal(m.candidateChapter(entry("12", { upNext: true })), null);
  assert.equal(m.candidateChapter(entry("12", { totalPages: 0 })), null);
  assert.equal(m.candidateChapter(entry("12", { completed: true, totalPages: 0 })), 12);
});
test("pending progress read is canceled before a write when private reading starts", async () => {
  const h = setup({ remote: 0, deferred: true });
  const stop = h.start();
  try {
    h.private();
    h.release();
    await delay();
    assert.deepEqual(h.events, []);
    assert.deepEqual(h.writes, []);
  } finally {
    stop();
  }
});
test("newer chapter waits for older request to settle", async () => {
  const h = setup({ remote: 0, deferred: true });
  const stop = h.start();
  try {
    h.update("21");
    assert.deepEqual(h.reads, [20]);
    h.release();
    await delay();
    assert.deepEqual(h.writes, [20]);
    assert.deepEqual(h.reads, [20, 21]);
    h.release();
    await delay();
    assert.deepEqual(h.writes, [20, 21]);
  } finally {
    stop();
  }
});
for (const tracker of ["anilist", "mal"]) {
  test(`${tracker} checks remote progress before announcing or writing`, async () => {
    let writes = 0,
      remote = 50,
      announced = 0;
    const session = {
      getSession: () => ({ userId: 1, userName: "fixture" }),
      isAuthenticated: () => true,
    };
    const m = load(`src/lib/manga/tracking-${tracker}.ts`, {
      "@/lib/anilist/session": session,
      "@/lib/mal/session": session,
      "@/lib/manga-match": { isConfidentTitleMatch: () => true },
      "@/lib/manga/title": { stripColorTag: (x) => x },
      "@/lib/anilist/client": {
        anilistRequest: async (q, v) => {
          if (q.includes("mutation")) {
            writes++;
            remote = v.progress;
            return { SaveMediaListEntry: { progress: remote } };
          }
          return { Media: { chapters: 100, mediaListEntry: { progress: remote } } };
        },
      },
      "@/lib/mal/client": {
        malRequest: async (_path, opts) => {
          if (opts?.method === "PATCH") {
            writes++;
            remote = Number(opts.body.get("num_chapters_read"));
            return { num_chapters_read: remote };
          }
          return { num_chapters: 100, my_list_status: { num_chapters_read: remote } };
        },
      },
    });
    const push = tracker === "anilist" ? m.pushAnilistManga : m.pushMalManga;
    const opts = {
      beforeWrite: () => {
        announced++;
        return true;
      },
    };
    const old = await push("Fixture", 20, "42", opts);
    assert.equal(old.result, "noop");
    assert.equal(old.progress, 50);
    assert.equal(announced, 0);
    assert.equal(writes, 0);
    const blocked = await push("Fixture", 51, "42", { beforeWrite: () => false });
    assert.equal(blocked.result, "cancelled");
    assert.equal(writes, 0);
    const next = await push("Fixture", 51, "42", opts);
    assert.equal(next.result, "synced");
    assert.equal(announced, 1);
    assert.equal(writes, 1);
  });
}
