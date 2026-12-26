import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";
import * as episodeFile from "../src/lib/streams/episode-file.ts";
import { hashFromMagnet, magnetFromHash } from "../src/lib/debrid/types.ts";
import { createLibraryCache } from "../src/lib/debrid/library-cache.ts";

function load(path: string, mocks: Record<string, unknown>) {
  const compiled = ts.transpileModule(readFileSync(path, "utf8"), {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  }).outputText;
  const exports: Record<string, any> = {};
  new Function("require", "exports", "setTimeout", "clearTimeout", compiled)(
    (id: string) => {
      assert.ok(Object.hasOwn(mocks, id), `Unexpected dependency: ${id}`);
      return mocks[id];
    },
    exports,
    (fn: () => void) => {
      queueMicrotask(fn);
      return 1;
    },
    () => {},
  );
  return exports;
}

function premiumize(content: unknown[]) {
  const mod = load("src/lib/debrid/premiumize.ts", {
    "@/lib/debug": { dlog() {}, dwarn() {} },
    "@/lib/streams/episode-file": episodeFile,
    "./types": { hashFromMagnet, magnetFromHash },
    "./library-cache": { createLibraryCache },
    "@/lib/safe-fetch": {
      safeFetch: async (url: string) => {
        const parsed = new URL(url);
        if (!parsed.pathname.endsWith("/transfer/directdl"))
          throw new Error(`Unexpected fixture path: ${parsed.pathname}`);
        return {
          ok: true,
          status: 200,
          json: async () => ({ status: "success", content }),
        };
      },
    },
  });
  return mod.createPremiumize("fixture-key");
}

function debridLink(files: unknown[]) {
  const seedbox = { id: "S1", status: 6, downloadPercent: 100, files };
  const mod = load("src/lib/debrid/debridlink.ts", {
    "@/lib/debug": { dlog() {}, dwarn() {} },
    "@/lib/streams/episode-file": episodeFile,
    "./types": { hashFromMagnet, magnetFromHash },
    "./library-cache": { createLibraryCache },
    "@/lib/safe-fetch": {
      safeFetch: async (url: string) => {
        const parsed = new URL(url);
        let value: unknown;
        if (parsed.pathname.endsWith("/seedbox/add")) value = seedbox;
        else if (parsed.pathname.endsWith("/seedbox/list")) value = [seedbox];
        else throw new Error(`Unexpected fixture path: ${parsed.pathname}`);
        return { ok: true, status: 200, json: async () => ({ success: true, value }) };
      },
    },
  });
  return mod.createDebridLink("fixture-key");
}

const signal = () => new AbortController().signal;

test("Premiumize reports the selected file's verified identity", async () => {
  const client = premiumize([
    {
      path: "Show/Show.S01E02.1080p.mkv",
      size: "2048",
      link: "https://pm.invalid/wrong",
    },
    {
      path: "Show/Show.S01E02.720p.mkv",
      size: "1024",
      link: "https://pm.invalid/right",
    },
  ]);
  const result = await client.playableUrl(
    "fixture-hash",
    0,
    signal(),
    undefined,
    "Show.S01E02.720p.mkv",
  );
  assert.equal(result.ok, true);
  assert.equal(result.data.url, "https://pm.invalid/right");
  assert.deepEqual(result.data.fileIdentity, {
    infoHash: "fixture-hash",
    provider: "pm",
    torrentPath: "Show/Show.S01E02.720p.mkv",
    name: "Show/Show.S01E02.720p.mkv",
    sizeBytes: 1024,
  });
});

test("Debrid-Link reports the selected file's verified identity", async () => {
  const client = debridLink([
    {
      id: "F2",
      name: "Show/Show.S01E02.720p.mkv",
      size: 1024,
      downloadUrl: "https://dl.invalid/right",
    },
    {
      id: "F1",
      name: "Show/Show.S01E02.1080p.mkv",
      size: 2048,
      downloadUrl: "https://dl.invalid/wrong",
    },
  ]);
  const result = await client.playableUrl(
    "fixture-hash",
    0,
    signal(),
    undefined,
    "Show.S01E02.720p.mkv",
  );
  assert.equal(result.ok, true);
  assert.equal(result.data.url, "https://dl.invalid/right");
  assert.deepEqual(result.data.fileIdentity, {
    infoHash: "fixture-hash",
    provider: "dl",
    providerFileId: "F2",
    torrentPath: "Show/Show.S01E02.720p.mkv",
    name: "Show/Show.S01E02.720p.mkv",
    sizeBytes: 1024,
  });
});
