import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";
import * as episodeFile from "../src/lib/streams/episode-file.ts";
import * as stremioStream from "../src/lib/torrent/stremio-stream.ts";
import { prepareCachedDebridStreams } from "../src/lib/debrid/playback-preparation.ts";
import { hashFromMagnet, magnetFromHash } from "../src/lib/debrid/types.ts";
import type { DebridStore } from "../src/lib/debrid/types.ts";
import type { ScoredStream } from "../src/lib/streams/types.ts";
import { createLibraryCache } from "../src/lib/debrid/library-cache.ts";
import * as selection from "../src/lib/streams/selection.ts";

const { providerFileIndex, sameTorrentFile } = episodeFile;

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

type TbFile = { id: number; name: string; short_name: string; size: number };

function torbox(
  files: TbFile[],
  opts: { abortRequestdl?: boolean; requestdlStatus?: number; hash?: string } = {},
) {
  const requested: string[] = [];
  const torrent = { id: 7, hash: opts.hash ?? "fixture-hash", download_finished: true, files };
  const mod = load("src/lib/debrid/torbox.ts", {
    "@/lib/debug": { dlog() {}, dwarn() {} },
    "@/lib/streams/episode-file": episodeFile,
    "./types": { hashFromMagnet, magnetFromHash },
    "./library-cache": { createLibraryCache },
    "@/lib/safe-fetch": {
      safeFetch: async (url: string) => {
        const parsed = new URL(url);
        let data: unknown;
        if (parsed.pathname.endsWith("/torrents/mylist")) {
          data = parsed.searchParams.has("id") ? torrent : [torrent];
        } else if (parsed.pathname.endsWith("/torrents/requestdl")) {
          if (opts.abortRequestdl) {
            const error = new Error("aborted");
            error.name = "AbortError";
            throw error;
          }
          if (opts.requestdlStatus != null) {
            return {
              ok: false,
              status: opts.requestdlStatus,
              json: async () => ({ detail: `status ${opts.requestdlStatus}` }),
            };
          }
          requested.push(parsed.searchParams.get("file_id") ?? "");
          data = `https://cdn.invalid/${parsed.searchParams.get("file_id")}`;
        } else throw new Error(`Unexpected fixture path: ${parsed.pathname}`);
        return { ok: true, status: 200, json: async () => ({ success: true, data }) };
      },
    },
  });
  return { client: mod.createTorbox("fixture-key") as DebridStore, requested };
}

type RdFile = { id: number; path: string; bytes: number; selected: 0 | 1 };

function realDebrid(files: RdFile[]) {
  const unrestricted: string[] = [];
  const mod = load("src/lib/debrid/realdebrid.ts", {
    "@/lib/streams/episode-file": episodeFile,
    "./types": { hashFromMagnet, magnetFromHash },
    "./library-cache": { createLibraryCache },
    "@/lib/safe-fetch": {
      safeFetch: async (url: string, init?: { body?: string }) => {
        const parsed = new URL(url);
        let data: unknown;
        if (parsed.pathname.endsWith("/torrents/addMagnet")) data = { id: "T1" };
        else if (parsed.pathname.includes("/torrents/info/")) {
          const links = files.filter((f) => f.selected === 1).map((f) => `https://rd/${f.id}`);
          data = { id: "T1", status: "downloaded", files, links };
        } else if (parsed.pathname.endsWith("/unrestrict/link")) {
          const link = new URLSearchParams(init?.body ?? "").get("link") ?? "";
          unrestricted.push(link);
          data = { download: link, filename: "file.mkv", filesize: 1 };
        } else throw new Error(`Unexpected fixture path: ${parsed.pathname}`);
        return { ok: true, status: 200, json: async () => data };
      },
    },
  });
  return { client: mod.createRealDebrid("fixture-key") as DebridStore, unrestricted };
}

const signal = () => new AbortController().signal;

test("an addon index is mapped through its declared file name, not its position", () => {
  const listing = ["Show/Show.S01E03.mkv", "Show/Show.S01E01.mkv", "Show/Show.S01E02.mkv"];
  assert.equal(providerFileIndex(listing, 2, "Show.S01E03.mkv"), 0);
  assert.equal(providerFileIndex(listing, 2, "Show/Show.S01E03.mkv"), 0);
  assert.equal(providerFileIndex(listing, 2, undefined), 2);
});

test("a name that matches no listed file or several identifies no file", () => {
  const seasons = ["Season 01/Episode 05.mkv", "Season 02/Episode 05.mkv"];
  assert.equal(providerFileIndex(seasons, 1, "Episode 05.mkv"), undefined);
  assert.equal(providerFileIndex(seasons, 0, "Season 02/Episode 05.mkv"), 1);
  assert.equal(providerFileIndex(seasons, 1, "Other.mkv"), undefined);
});

test("file names match whole path segments only", () => {
  assert.equal(sameTorrentFile("/Show/Show.S01E03.mkv", "Show.S01E03.mkv"), true);
  assert.equal(sameTorrentFile("Show\\Show.S01E03.mkv", "Show/Show.S01E03.mkv"), true);
  assert.equal(sameTorrentFile("Show/XShow.S01E03.mkv", "Show.S01E03.mkv"), false);
  assert.equal(sameTorrentFile("", "Show.S01E03.mkv"), false);
});

test("TorBox plays the declared absolute-numbered episode from a listing in another order", async () => {
  // Torrent order: 1047 then 1048; the addon picks index 1 (1048). TorBox lists 1048 first.
  const f = torbox([
    {
      id: 11,
      name: "Pack/[Group] Anime - 1048.mkv",
      short_name: "[Group] Anime - 1048.mkv",
      size: 1,
    },
    {
      id: 10,
      name: "Pack/[Group] Anime - 1047.mkv",
      short_name: "[Group] Anime - 1047.mkv",
      size: 1,
    },
  ]);
  const result = await f.client.playableUrl(
    "fixture-hash",
    1,
    signal(),
    { season: 21, episode: 48 },
    "[Group] Anime - 1048.mkv",
  );
  assert.equal(result.ok, true);
  assert.deepEqual(f.requested, ["11"]);
});

test("TorBox plays the addon's encode of the episode, not the one at its index", async () => {
  // Torrent order: E01, E03.720p, E03.1080p; the addon picks index 2 (1080p).
  const f = torbox([
    { id: 1, name: "Show/Show.S01E01.mkv", short_name: "Show.S01E01.mkv", size: 1 },
    { id: 3, name: "Show/Show.S01E03.1080p.mkv", short_name: "Show.S01E03.1080p.mkv", size: 2 },
    { id: 2, name: "Show/Show.S01E03.720p.mkv", short_name: "Show.S01E03.720p.mkv", size: 1 },
  ]);
  const result = await f.client.playableUrl(
    "fixture-hash",
    2,
    signal(),
    { season: 1, episode: 3 },
    "Show.S01E03.1080p.mkv",
  );
  assert.equal(result.ok, true);
  assert.deepEqual(f.requested, ["3"]);
});

test("TorBox still verifies the episode when the declared name is ambiguous", async () => {
  const f = torbox([
    { id: 2, name: "Show/Season 02/Episode 05.mkv", short_name: "Episode 05.mkv", size: 1 },
    { id: 1, name: "Show/Season 01/Episode 05.mkv", short_name: "Episode 05.mkv", size: 1 },
    { id: 3, name: "Show/Show.S01E05.mkv", short_name: "Show.S01E05.mkv", size: 1 },
  ]);
  const result = await f.client.playableUrl(
    "fixture-hash",
    1,
    signal(),
    { season: 1, episode: 5 },
    "Episode 05.mkv",
  );
  assert.equal(result.ok, true);
  // The name is ambiguous, so the index is verified instead: "Season 01/Episode 05.mkv" is S01E05.
  assert.deepEqual(f.requested, ["1"]);
});

const fileSelection = (name: string) => ({
  mediaKind: "movie" as const,
  scope: "file" as const,
  provenance: "manual" as const,
  file: { infoHash: "fixture-hash", name },
});

test("TorBox refuses a file-scope name that matches no listed file", async () => {
  const f = torbox([
    { id: 11, name: "Movie.Part1.mkv", short_name: "Movie.Part1.mkv", size: 1 },
    { id: 12, name: "Movie.Part2.mkv", short_name: "Movie.Part2.mkv", size: 1 },
  ]);
  const result = await f.client.playableUrl(
    "fixture-hash",
    0,
    signal(),
    undefined,
    undefined,
    fileSelection("Movie.Missing.mkv"),
  );
  assert.equal(result.ok, false);
  assert.equal(result.code, "exact-file-unavailable");
  assert.deepEqual(f.requested, []);
});

test("TorBox plays exactly the file-scope declared file", async () => {
  const f = torbox([
    { id: 11, name: "Movie.Part1.mkv", short_name: "Movie.Part1.mkv", size: 1 },
    { id: 12, name: "Movie.Part2.mkv", short_name: "Movie.Part2.mkv", size: 1 },
  ]);
  const result = await f.client.playableUrl(
    "fixture-hash",
    0,
    signal(),
    undefined,
    undefined,
    fileSelection("Movie.Part2.mkv"),
  );
  assert.equal(result.ok, true);
  assert.deepEqual(f.requested, ["12"]);
});

test("TorBox reports the selected file's verified identity", async () => {
  const f = torbox([
    {
      id: 11,
      name: "Collection/Movie.Part1.mkv",
      short_name: "Movie.Part1.mkv",
      size: 1,
    },
    {
      id: 12,
      name: "Collection/Movie.Part2.mkv",
      short_name: "Movie.Part2.mkv",
      size: 2,
    },
  ]);
  const result = await f.client.playableUrl(
    "fixture-hash",
    0,
    signal(),
    undefined,
    undefined,
    fileSelection("Movie.Part2.mkv"),
  );
  assert.equal(result.ok, true);
  assert.deepEqual(result.data.fileIdentity, {
    infoHash: "fixture-hash",
    provider: "tb",
    providerFileId: "12",
    torrentPath: "Collection/Movie.Part2.mkv",
    name: "Collection/Movie.Part2.mkv",
    sizeBytes: 2,
  });
});

test("TorBox reuses the same chosen file on a second resolve", async () => {
  const f = torbox([
    { id: 11, name: "Movie.Part1.mkv", short_name: "Movie.Part1.mkv", size: 1 },
    { id: 12, name: "Movie.Part2.mkv", short_name: "Movie.Part2.mkv", size: 1 },
  ]);
  const first = await f.client.playableUrl(
    "fixture-hash",
    0,
    signal(),
    undefined,
    undefined,
    fileSelection("Movie.Part2.mkv"),
  );
  const second = await f.client.playableUrl(
    "fixture-hash",
    0,
    signal(),
    undefined,
    undefined,
    fileSelection("Movie.Part2.mkv"),
  );
  assert.equal(first.ok, true);
  assert.equal(second.ok, true);
  assert.deepEqual(f.requested, ["12", "12"]);
});

test("an aborted TorBox requestdl stays aborted", async () => {
  const f = torbox([{ id: 11, name: "Movie.mkv", short_name: "Movie.mkv", size: 1 }], {
    abortRequestdl: true,
  });
  const result = await f.client.playableUrl(
    "fixture-hash",
    0,
    signal(),
    undefined,
    undefined,
    fileSelection("Movie.mkv"),
  );
  assert.equal(result.ok, false);
  assert.equal(result.code, "aborted");
});

test("a 429 after file selection reaches the resolver as rate-limited", async () => {
  const hash = "ab".repeat(20);
  const f = torbox([{ id: 11, name: "Show.S02E05.mkv", short_name: "Show.S02E05.mkv", size: 1 }], {
    requestdlStatus: 429,
    hash,
  });
  const api = resolveModule();
  const selection = {
    mediaKind: "series",
    scope: "episode",
    provenance: "pack",
    expected: { season: 2, episode: 5 },
  };
  const result = await api.resolveStream(
    {
      infoHash: hash,
      cached: { tb: true },
      behaviorHints: { filename: "Show.S02E05.mkv" },
    },
    [f.client],
    signal(),
    true,
    false,
    { season: 2, episode: 5 },
    false,
    false,
    selection,
  );
  assert.equal(result.ok, false);
  assert.equal(result.code, "rate-limited");
  assert.equal(result.diagnostics[0].stage, "link");
  assert.equal(result.diagnostics[0].cause, "rate-limited");
  assert.equal(result.diagnostics[0].status, 429);
});

test("Real-Debrid unrestricts the declared movie, not the file at the addon's index", async () => {
  const f = realDebrid([
    { id: 1, path: "/Collection/Movie.Two.mkv", bytes: 5, selected: 1 },
    { id: 2, path: "/Collection/Movie.One.mkv", bytes: 5, selected: 1 },
  ]);
  const result = await f.client.playableUrl(
    "fixture-hash",
    0,
    signal(),
    undefined,
    "Movie.One.mkv",
  );
  assert.equal(result.ok, true);
  assert.deepEqual(f.unrestricted, ["https://rd/2"]);
});

test("Real-Debrid reports the file confirmed in the final listing", async () => {
  const f = realDebrid([
    { id: 1, path: "/Collection/Movie.Two.mkv", bytes: 5, selected: 1 },
    { id: 2, path: "/Collection/Movie.One.mkv", bytes: 7, selected: 1 },
  ]);
  const result = await f.client.playableUrl(
    "fixture-hash",
    0,
    signal(),
    undefined,
    "Movie.One.mkv",
  );
  assert.equal(result.ok, true);
  assert.deepEqual(result.data.fileIdentity, {
    infoHash: "fixture-hash",
    provider: "rd",
    providerFileId: "2",
    torrentPath: "/Collection/Movie.One.mkv",
    name: "/Collection/Movie.One.mkv",
    sizeBytes: 7,
  });
});

function resolveModule() {
  return load("src/lib/streams/resolve.ts", {
    "@/lib/safe-fetch": { safeFetch: fetch },
    "@tauri-apps/api/core": { invoke: async () => null },
    "@/lib/debug": { dwarn: () => {} },
    "@/lib/download/downloads-store": { completedTorrentDownloadFor: async () => null },
    "./cached": { hasUncachedMarker: () => false, isP2pStream: () => false },
    "./p2p-prewarm": { prewarmP2pStream: () => null },
    "./stream-subtitles": { streamSubtitles: () => [] },
    "@/lib/debrid/types": { magnetFromHash },
    "@/lib/debrid/playback-preparation": {
      getPreparedDebridLink: async () => null,
      invalidatePreparedDebridLink: () => {},
    },
    "@/lib/torrent/local-engine": {},
    "@/lib/torrent/stremio-stream": {
      ...stremioStream,
      directTorrentEnabled: () => false,
      engineP2pEligible: () => false,
      localTorrentAllowed: () => false,
    },
    "@/lib/stremio-server": {},
    "./episode-file": episodeFile,
    "./selection": selection,
  });
}

test("resolveStream hands every debrid the addon's declared file name", async () => {
  const calls: unknown[][] = [];
  const debrid = {
    slug: "tb",
    name: "TorBox",
    playableUrl: async (...args: unknown[]) => {
      calls.push(args);
      return { ok: true, data: { url: "https://cdn.invalid/file" } };
    },
  };
  const api = resolveModule();
  const hint = { season: 1, episode: 3 };
  const result = await api.resolveStream(
    {
      infoHash: "abc",
      fileIdx: 2,
      cached: { tb: true },
      behaviorHints: { filename: "Show.S01E03.mkv" },
    },
    [debrid],
    signal(),
    true,
    false,
    hint,
    false,
    false,
  );
  assert.equal(result.ok, true);
  const retry = await api.resolveViaDebrids(
    "abc",
    2,
    { tb: true },
    [debrid],
    signal(),
    true,
    {},
    hint,
    true,
    "Show.S01E03.mkv",
  );
  assert.equal(retry.ok, true);
  assert.deepEqual(
    calls.map((args) => [args[1], args[4]]),
    [
      [2, "Show.S01E03.mkv"],
      [2, "Show.S01E03.mkv"],
    ],
  );
});

test("link preparation hands the debrid the addon's declared file name", async () => {
  const calls: unknown[][] = [];
  const debrid = {
    slug: "tb",
    name: "TorBox",
    playableUrl: async (...args: unknown[]) => {
      calls.push(args);
      return { ok: true, data: { url: "https://cdn.invalid/file" } };
    },
  } as unknown as DebridStore;
  const stream = {
    infoHash: "0123456789abcdef0123456789abcdef01234567",
    fileIdx: 4,
    behaviorHints: { filename: "Show.S03E04.mkv" },
    cacheVerified: { tb: true },
  } as unknown as ScoredStream;
  await prepareCachedDebridStreams([stream], [debrid], { season: 3, episode: 4 }, signal());
  assert.deepEqual(
    calls.map((args) => [args[1], args[4]]),
    [[4, "Show.S03E04.mkv"]],
  );
});
