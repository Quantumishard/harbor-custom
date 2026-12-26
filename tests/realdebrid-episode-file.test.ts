import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";
import {
  isSeriesHint,
  pickEpisodeFile,
  providerFileIndex,
} from "../src/lib/streams/episode-file.ts";
import { hashFromMagnet, magnetFromHash } from "../src/lib/debrid/types.ts";
import { createLibraryCache } from "../src/lib/debrid/library-cache.ts";

type RdFile = { id: number; path: string; bytes: number; selected: 0 | 1 };
type RdListing = { files: RdFile[]; status: string };

function fixture(
  input: RdFile[] | RdListing[],
  opts: { abortUnrestrict?: boolean; emptyLinks?: boolean } = {},
) {
  const requests: URL[] = [];
  const bodies: string[] = [];
  const listings: RdListing[] =
    input.length > 0 && !Array.isArray(input[0]) && "files" in (input[0] as object)
      ? (input as RdListing[])
      : [{ files: input as RdFile[], status: "downloaded" }];
  let infoCalls = 0;
  const mocks: Record<string, unknown> = {
    "@/lib/streams/episode-file": { isSeriesHint, pickEpisodeFile, providerFileIndex },
    "./types": { hashFromMagnet, magnetFromHash },
    "./library-cache": { createLibraryCache },
    "@/lib/safe-fetch": {
      safeFetch: async (url: string, init?: { body?: string }) => {
        const parsed = new URL(url);
        requests.push(parsed);
        if (init?.body) bodies.push(init.body);
        let data: unknown;
        if (parsed.pathname.endsWith("/torrents/addMagnet")) data = { id: "T1" };
        else if (parsed.pathname.includes("/torrents/info/")) {
          const listing = listings[Math.min(infoCalls, listings.length - 1)];
          infoCalls++;
          const links = opts.emptyLinks
            ? []
            : listing.files.filter((f) => f.selected === 1).map((f) => `https://rd/${f.id}`);
          data = { id: "T1", status: listing.status, files: listing.files, links };
        } else if (parsed.pathname.endsWith("/unrestrict/link")) {
          if (opts.abortUnrestrict) {
            const error = new Error("aborted");
            error.name = "AbortError";
            throw error;
          }
          data = { download: "https://cdn/file", filename: "file.mkv", filesize: 1 };
        } else if (parsed.pathname.includes("/torrents/selectFiles/")) {
          data = {};
        } else if (parsed.pathname.includes("/torrents/delete/")) {
          return { ok: true, status: 204, json: async () => ({}) };
        } else throw new Error(`Unexpected fixture path: ${parsed.pathname}`);
        return { ok: true, status: 200, json: async () => data };
      },
    },
  };
  const compiled = ts.transpileModule(readFileSync("src/lib/debrid/realdebrid.ts", "utf8"), {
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
  return { client: exports.createRealDebrid("fixture-key"), requests, bodies };
}

const unrestricted = (requests: URL[]) =>
  requests.some((url) => url.pathname.endsWith("/unrestrict/link"));

test("a season pack without the requested episode is not unrestricted", async () => {
  const f = fixture([
    { id: 1, path: "/Show - 01.mkv", bytes: 1000, selected: 1 },
    { id: 2, path: "/Show - 02.mkv", bytes: 5000, selected: 1 },
    { id: 3, path: "/Show.S01E05.mkv", bytes: 1000, selected: 1 },
  ]);
  const result = await f.client.playableUrl(
    "fixture-hash",
    undefined,
    new AbortController().signal,
    {
      season: 2,
      episode: 5,
    },
  );
  assert.equal(result.ok, false);
  assert.equal(result.code, "episode-unconfirmed");
  assert.equal(unrestricted(f.requests), false);
});

test("a file index naming another episode is not unrestricted", async () => {
  const f = fixture([
    { id: 1, path: "/Show.S01E05.mkv", bytes: 1000, selected: 1 },
    { id: 2, path: "/Show.S01E06.mkv", bytes: 1000, selected: 1 },
  ]);
  const result = await f.client.playableUrl("fixture-hash", 0, new AbortController().signal, {
    season: 2,
    episode: 5,
  });
  assert.equal(result.ok, false);
  assert.equal(result.code, "episode-unconfirmed");
  assert.equal(unrestricted(f.requests), false);
});

test("the matching episode is unrestricted from its own link", async () => {
  const f = fixture([
    { id: 1, path: "/Show.S02E04.mkv", bytes: 1000, selected: 1 },
    { id: 2, path: "/Show.S02E05.mkv", bytes: 1000, selected: 1 },
  ]);
  const result = await f.client.playableUrl("fixture-hash", 0, new AbortController().signal, {
    season: 2,
    episode: 5,
  });
  assert.equal(result.ok, true);
  assert.equal(f.bodies.at(-1), new URLSearchParams({ link: "https://rd/2" }).toString());
});

test("a movie index whose file has no link fails as a link failure instead of unrestricting link 0", async () => {
  const f = fixture([
    { id: 1, path: "/Movie.mkv", bytes: 5000, selected: 1 },
    { id: 2, path: "/Movie.Extras.mkv", bytes: 1000, selected: 0 },
  ]);
  const result = await f.client.playableUrl("fixture-hash", 1, new AbortController().signal);
  assert.equal(result.ok, false);
  assert.equal(result.code, "link-failure");
  assert.equal(unrestricted(f.requests), false);
});

test("a movie index outside the file list fails instead of unrestricting link 0", async () => {
  const f = fixture([{ id: 1, path: "/Movie.mkv", bytes: 5000, selected: 1 }]);
  const result = await f.client.playableUrl("fixture-hash", 3, new AbortController().signal);
  assert.equal(result.ok, false);
  assert.equal(result.code, "exact-file-unavailable");
  assert.equal(unrestricted(f.requests), false);
});

test("a movie index maps to its own link among the selected files", async () => {
  const f = fixture([
    { id: 1, path: "/Movie.Part1.mkv", bytes: 5000, selected: 1 },
    { id: 2, path: "/Movie.nfo", bytes: 1, selected: 0 },
    { id: 3, path: "/Movie.Part2.mkv", bytes: 5000, selected: 1 },
  ]);
  const result = await f.client.playableUrl("fixture-hash", 2, new AbortController().signal);
  assert.equal(result.ok, true);
  assert.equal(f.bodies.at(-1), new URLSearchParams({ link: "https://rd/3" }).toString());
});

const fileSelection = (name: string) => ({
  mediaKind: "movie" as const,
  scope: "file" as const,
  provenance: "manual" as const,
  file: { infoHash: "fixture-hash", name },
});

test("a file-scope name that matches no listed file is refused before unrestricting", async () => {
  const f = fixture([{ id: 1, path: "/Movie.Part1.mkv", bytes: 5000, selected: 1 }]);
  const result = await f.client.playableUrl(
    "fixture-hash",
    0,
    new AbortController().signal,
    undefined,
    undefined,
    fileSelection("Movie.Missing.mkv"),
  );
  assert.equal(result.ok, false);
  assert.equal(result.code, "exact-file-unavailable");
  assert.equal(unrestricted(f.requests), false);
});

test("a file-scope declared name unrestricts exactly that file", async () => {
  const f = fixture([
    { id: 1, path: "/Movie.Part1.mkv", bytes: 5000, selected: 1 },
    { id: 2, path: "/Movie.Part2.mkv", bytes: 5000, selected: 1 },
  ]);
  const result = await f.client.playableUrl(
    "fixture-hash",
    0,
    new AbortController().signal,
    undefined,
    undefined,
    fileSelection("Movie.Part2.mkv"),
  );
  assert.equal(result.ok, true);
  assert.equal(f.bodies.at(-1), new URLSearchParams({ link: "https://rd/2" }).toString());
});

const episodeSelection = {
  mediaKind: "series" as const,
  scope: "episode" as const,
  provenance: "pack" as const,
  expected: { season: 2, episode: 5 },
};

test("the chosen file id is remapped when the listing order changes", async () => {
  const f = fixture([
    {
      status: "waiting_files_selection",
      files: [
        { id: 11, path: "/Show.S02E05.mkv", bytes: 1000, selected: 0 },
        { id: 22, path: "/Show.S02E06.mkv", bytes: 1000, selected: 0 },
      ],
    },
    {
      status: "downloaded",
      files: [
        { id: 22, path: "/Show.S02E06.mkv", bytes: 1000, selected: 1 },
        { id: 11, path: "/Show.S02E05.mkv", bytes: 1000, selected: 1 },
      ],
    },
  ]);
  const result = await f.client.playableUrl(
    "fixture-hash",
    undefined,
    new AbortController().signal,
    { season: 2, episode: 5 },
    undefined,
    episodeSelection,
  );
  assert.equal(result.ok, true);
  // The first read chose file 11; after the reorder its link is still the right one.
  assert.equal(f.bodies.at(-1), new URLSearchParams({ link: "https://rd/11" }).toString());
});

test("a chosen file missing from the final listing fails as episode-unconfirmed", async () => {
  const f = fixture([
    {
      status: "waiting_files_selection",
      files: [{ id: 11, path: "/Show.S02E05.mkv", bytes: 1000, selected: 0 }],
    },
    {
      status: "downloaded",
      files: [{ id: 33, path: "/Show.S02E06.mkv", bytes: 1000, selected: 1 }],
    },
  ]);
  const result = await f.client.playableUrl(
    "fixture-hash",
    undefined,
    new AbortController().signal,
    { season: 2, episode: 5 },
    undefined,
    episodeSelection,
  );
  assert.equal(result.ok, false);
  assert.equal(result.code, "episode-unconfirmed");
  assert.equal(unrestricted(f.requests), false);
});

test("a chosen file missing from a file-scope listing fails as exact-file-unavailable", async () => {
  const f = fixture([
    {
      status: "waiting_files_selection",
      files: [{ id: 2, path: "/Movie.Part2.mkv", bytes: 5000, selected: 0 }],
    },
    {
      status: "downloaded",
      files: [{ id: 9, path: "/Movie.Other.mkv", bytes: 5000, selected: 1 }],
    },
  ]);
  const result = await f.client.playableUrl(
    "fixture-hash",
    0,
    new AbortController().signal,
    undefined,
    undefined,
    fileSelection("Movie.Part2.mkv"),
  );
  assert.equal(result.ok, false);
  assert.equal(result.code, "exact-file-unavailable");
  assert.equal(unrestricted(f.requests), false);
});

test("an aborted unrestrict stays aborted", async () => {
  const f = fixture([{ id: 1, path: "/Movie.mkv", bytes: 5000, selected: 1 }], {
    abortUnrestrict: true,
  });
  const result = await f.client.playableUrl("fixture-hash", 0, new AbortController().signal);
  assert.equal(result.ok, false);
  assert.equal(result.code, "aborted");
});

test("a confirmed file with no links is a link failure", async () => {
  const f = fixture([{ id: 2, path: "/Show.S02E05.mkv", bytes: 1000, selected: 1 }], {
    emptyLinks: true,
  });
  const result = await f.client.playableUrl(
    "fixture-hash",
    undefined,
    new AbortController().signal,
    { season: 2, episode: 5 },
    undefined,
    episodeSelection,
  );
  assert.equal(result.ok, false);
  assert.equal(result.code, "link-failure");
});

test("a missing chosen file is a selection failure even when the torrent has no links", async () => {
  const f = fixture(
    [
      {
        status: "waiting_files_selection",
        files: [{ id: 11, path: "/Show.S02E05.mkv", bytes: 1000, selected: 0 }],
      },
      {
        status: "downloaded",
        files: [{ id: 33, path: "/Show.S02E06.mkv", bytes: 1000, selected: 1 }],
      },
    ],
    { emptyLinks: true },
  );
  const result = await f.client.playableUrl(
    "fixture-hash",
    undefined,
    new AbortController().signal,
    { season: 2, episode: 5 },
    undefined,
    episodeSelection,
  );
  assert.equal(result.ok, false);
  assert.equal(result.code, "episode-unconfirmed");
});

test("a file-scope file missing with no links is exact-file-unavailable", async () => {
  const f = fixture(
    [
      {
        status: "waiting_files_selection",
        files: [{ id: 2, path: "/Movie.Part2.mkv", bytes: 5000, selected: 0 }],
      },
      {
        status: "downloaded",
        files: [{ id: 9, path: "/Movie.Other.mkv", bytes: 5000, selected: 1 }],
      },
    ],
    { emptyLinks: true },
  );
  const result = await f.client.playableUrl(
    "fixture-hash",
    0,
    new AbortController().signal,
    undefined,
    undefined,
    fileSelection("Movie.Part2.mkv"),
  );
  assert.equal(result.ok, false);
  assert.equal(result.code, "exact-file-unavailable");
});
