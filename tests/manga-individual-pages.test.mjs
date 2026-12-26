import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import ts from "typescript";

function fixture() {
  const root = "/downloads";
  const folder = root + "/Example_Manga/Individual Pages";
  const entry = (name, isDirectory = false, isSymlink = false) => ({
    name,
    isDirectory,
    isFile: !isDirectory,
    isSymlink,
  });
  const dirs = new Map([
    [root, [entry("Example_Manga", true), entry("Linked_Manga", true, true)]],
    [root + "/Example_Manga", [entry("Individual Pages", true), entry("Chapter 1", true)]],
    [
      folder,
      [
        entry("Chapter 2_Page 10_Best.png"),
        entry("Chapter 2_Page 2.jpg"),
        entry("Chapter 2_Page 2_Fast.png"),
        entry("notes.txt"),
        entry("Chapter 2_Page 3.png", false, true),
        entry("nested", true),
      ],
    ],
  ]);
  const reads = [],
    deleted = [];
  const deps = {
    "@tauri-apps/api/path": { join: async (...args) => args.join("/") },
    "@tauri-apps/api/core": { convertFileSrc: (path) => "asset:" + path },
    "@tauri-apps/plugin-fs": {
      readDir: async (path) => {
        reads.push(path);
        if (!dirs.has(path)) throw Error("missing");
        return dirs.get(path);
      },
      stat: async (path) => ({ isDirectory: dirs.has(path), isSymlink: false }),
      remove: async (path) => {
        deleted.push(path);
        dirs.set(
          folder,
          dirs.get(folder).filter((e) => folder + "/" + e.name !== path),
        );
      },
    },
  };
  const source = readFileSync(
    new URL("../src/lib/manga/individual-pages.ts", import.meta.url),
    "utf8",
  );
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const mod = { exports: {} };
  new Function("require", "module", "exports", outputText)((name) => deps[name], mod, mod.exports);
  return { api: mod.exports, root, folder, reads, deleted, dirs };
}

test("individual pages scan existing exports, recognize quality, skip chapter directories and symlinks", async () => {
  const f = fixture();
  const groups = await f.api.listIndividualPages([f.root, f.root, "/unused"]);
  assert.equal(groups.length, 1);
  assert.equal(groups[0].title, "Example Manga");
  assert.deepEqual(
    groups[0].pages.map((p) => [p.chapter, p.page, p.quality]),
    [
      ["2", 2, "original"],
      ["2", 2, "fast"],
      ["2", 10, "best"],
    ],
  );
  assert(!f.reads.includes(f.root + "/Example_Manga/Chapter 1"));
  assert(!f.reads.includes(f.root + "/Linked_Manga"));
  assert.equal(f.api.parseIndividualPageName("../Chapter 2_Page 1.png"), null);
  assert.equal(f.api.parseIndividualPageName("Chapter 2_Page 0.png"), null);
});

test("deleting one saved page does not delete another variant or a chapter", async () => {
  const f = fixture();
  const [g] = await f.api.listIndividualPages([f.root]);
  const page = g.pages[1];
  await assert.rejects(
    f.api.deleteIndividualPage(g, { ...page, path: f.root + "/Chapter 1/page.png" }),
    /Invalid/,
  );
  await f.api.deleteIndividualPage(g, page);
  assert.deepEqual(f.deleted, [page.path]);
  await assert.rejects(f.api.deleteIndividualPage(g, page), /no longer available/);
  assert.equal((await f.api.listIndividualPages([f.root]))[0].pages.length, 2);
});

function upscaleFixture() {
  const f = fixture(),
    files = new Map([
      [f.folder + "/Chapter 2_Page 2.jpg", new Uint8Array([1, 2, 3])],
      [f.folder + "/Chapter 2_Page 2_Fast.png", new Uint8Array([4, 5, 6])],
    ]);
  const calls = [];
  let notices = 0;
  let actualQuality = "best";
  let afterEnhance = () => {};
  const deps = {
    "@tauri-apps/api/path": { join: async (...args) => args.join("/") },
    "@tauri-apps/plugin-fs": {
      readDir: async (p) => {
        if (!f.dirs.has(p)) throw Error("missing");
        return f.dirs.get(p);
      },
      readFile: async (p) => {
        if (!files.has(p)) throw Error("missing file");
        return files.get(p);
      },
      writeFile: async (p, b, opts) => {
        assert.equal(opts.createNew, true);
        assert(!files.has(p));
        files.set(p, b);
        f.dirs
          .get(f.folder)
          .push({ name: p.split("/").at(-1), isFile: true, isDirectory: false, isSymlink: false });
      },
    },
    "@/lib/manga-downloads": {
      defaultMangaDownloadDir: async () => "/default",
      getMangaDownloadDir: () => f.root,
      notifyIndividualPageDownloads: () => notices++,
    },
    "./individual-pages": f.api,
    "./individual-page-retention": { removeReplacedOriginal: async () => false },
    "./download-integrity": {
      pageDigest: async (b) => Array.from(b).join(","),
      validateRaster: async (b) => (b.length ? "png" : null),
    },
    "./upscale/export-page": {
      enhancePageForExport: async (options) => {
        calls.push(options);
        afterEnhance();
        return { blob: new Blob([new Uint8Array([7, 8, 9])]), quality: actualQuality };
      },
    },
  };
  const src = readFileSync(
    new URL("../src/lib/manga/individual-page-upscale.ts", import.meta.url),
    "utf8",
  );
  const { outputText } = ts.transpileModule(src, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const mod = { exports: {} };
  new Function("require", "module", "exports", outputText)((name) => deps[name], mod, mod.exports);
  const job = {
    mangaId: "m",
    chapterId: "p",
    quality: "best",
    autoDownload: false,
    individualPage: {
      root: f.root,
      mangaFolder: "Example_Manga",
      name: "Chapter 2_Page 2.jpg",
      page: 2,
    },
  };
  return {
    ...f,
    files,
    calls,
    job,
    run: mod.exports.upscaleSavedIndividualPage,
    legacy: mod.exports.legacySavedPageModel,
    setQuality: (q) => (actualQuality = q),
    after: (fn) => (afterEnhance = fn),
    notices: () => notices,
  };
}

test("saved originals upscale locally and write a separate actual-quality export without overwriting", async () => {
  const f = upscaleFixture();
  await f.run(f.job, () => true);
  assert.equal(f.calls.length, 1);
  assert.deepEqual(
    new Uint8Array(await f.calls[0].sourceBlob.arrayBuffer()),
    new Uint8Array([1, 2, 3]),
  );
  assert.equal(f.calls[0].priority, true);
  assert.deepEqual(f.files.get(f.folder + "/Chapter 2_Page 2_Best.png"), new Uint8Array([7, 8, 9]));
  assert.deepEqual(f.files.get(f.folder + "/Chapter 2_Page 2.jpg"), new Uint8Array([1, 2, 3]));
  assert.equal(f.notices(), 1);
  await f.run(f.job, () => true);
  assert.equal(f.calls.length, 1);
});

test("color fallback never overwrites an existing Fast file; invalid roots, enhanced inputs and cancellation are rejected", async () => {
  const f = upscaleFixture();
  f.setQuality("fast");
  await f.run(f.job, () => true);
  assert(!f.files.has(f.folder + "/Chapter 2_Page 2_Best.png"));
  assert.deepEqual(f.files.get(f.folder + "/Chapter 2_Page 2_Fast.png"), new Uint8Array([4, 5, 6]));
  await assert.rejects(
    f.run({ ...f.job, individualPage: { ...f.job.individualPage, root: "/outside" } }, () => true),
    /folder is no longer available/,
  );
  await assert.rejects(
    f.run(
      { ...f.job, individualPage: { ...f.job.individualPage, name: "Chapter 2_Page 2_Fast.png" } },
      () => true,
    ),
    /Original page/,
  );
  let valid = true;
  f.after(() => (valid = false));
  await assert.rejects(
    f.run(f.job, () => valid),
    /Page is no longer available/,
  );
  assert.equal(f.notices(), 0);
});

test("legacy color page results are identified as Fast from the saved file", async () => {
  const f = upscaleFixture();
  assert.equal(await f.legacy(f.job), "fast");
  await f.run(f.job, () => true);
  assert.equal(await f.legacy(f.job), undefined);
});

test("page preview navigation follows sorted gallery variants and wraps within its group", async () => {
  const f = fixture();
  const [g] = await f.api.listIndividualPages([f.root]);
  const [first, second, last] = g.pages;
  assert.equal(f.api.adjacentIndividualPage(g, first.path, 1), second);
  assert.equal(f.api.adjacentIndividualPage(g, last.path, 1), first);
  assert.equal(f.api.adjacentIndividualPage(g, first.path, -1), last);
  assert.equal(f.api.adjacentIndividualPage(g, second.path, -1), first);
  assert.equal(f.api.adjacentIndividualPage({ ...g, pages: [first] }, first.path, 1), undefined);
  assert.equal(f.api.adjacentIndividualPage(g, "missing", 1), undefined);
});

function retentionFixture() {
  const f = fixture(),
    original = "Chapter 2_Page 2.jpg",
    enhanced = "Chapter 2_Page 2_Fast.png";
  const files = new Map([
    [f.folder + "/" + original, new Uint8Array([1])],
    [f.folder + "/" + enhanced, new Uint8Array([2])],
  ]);
  let removed = [];
  let mutate = false;
  const deps = {
    "@tauri-apps/api/path": { join: async (...p) => p.join("/") },
    "@tauri-apps/plugin-fs": {
      readDir: async (p) => f.dirs.get(p) || [],
      readFile: async (p) => {
        if (!files.has(p)) throw Error("missing");
        return files.get(p);
      },
      remove: async (p) => {
        removed.push(p);
        files.delete(p);
      },
    },
    "./download-integrity": {
      pageDigest: async (b) => Array.from(b).join(","),
      validateRaster: async (b) => (b[0] > 0 ? "png" : null),
    },
    "./individual-pages": f.api,
  };
  const source = readFileSync(
    new URL("../src/lib/manga/individual-page-retention.ts", import.meta.url),
    "utf8",
  );
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const mod = { exports: {} };
  new Function("require", "module", "exports", "createImageBitmap", outputText)(
    (name) => deps[name],
    mod,
    mod.exports,
    async (blob) => {
      const b = new Uint8Array(await blob.arrayBuffer());
      if (mutate && b[0] === 2) files.set(f.folder + "/" + original, new Uint8Array([3]));
      return { width: b[0] === 2 ? 200 : 100, height: b[0] === 2 ? 400 : 200, close() {} };
    },
  );
  return {
    ...f,
    files,
    removed,
    api: mod.exports,
    input: {
      root: f.root,
      mangaFolder: "Example_Manga",
      originalName: original,
      enhancedName: enhanced,
    },
    originalPath: f.folder + "/" + original,
    enhancedPath: f.folder + "/" + enhanced,
    mutate: () => (mutate = true),
  };
}
test("retention removes only verified originals, never an unverified replacement", async () => {
  const f = retentionFixture();
  assert(await f.api.removeReplacedOriginal({ ...f.input, expectedDigest: "1" }));
  assert.deepEqual(f.removed, [f.originalPath]);
  assert(f.files.has(f.enhancedPath));
});
test("retention protects missing, invalid, same-size, changed and symlink copies", async () => {
  for (const mode of ["missing", "corrupt", "same-size", "changed", "link", "cancel", "digest"]) {
    const f = retentionFixture();
    if (mode === "missing") f.files.delete(f.enhancedPath);
    if (mode === "corrupt") f.files.set(f.enhancedPath, new Uint8Array([0]));
    if (mode === "same-size") f.files.set(f.enhancedPath, new Uint8Array([1]));
    if (mode === "changed") f.mutate();
    if (mode === "link")
      f.dirs.get(f.folder).find((e) => e.name === f.input.enhancedName).isSymlink = true;
    assert.equal(
      await f.api.removeReplacedOriginal({
        ...f.input,
        valid: () => mode !== "cancel",
        expectedDigest: mode === "digest" ? "different" : undefined,
      }),
      false,
      mode,
    );
    assert(f.files.has(f.originalPath));
    assert.deepEqual(f.removed, []);
  }
});
