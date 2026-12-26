// @ts-expect-error Node-only tests
import assert from "node:assert/strict";
// @ts-expect-error Node-only tests
import test from "node:test";
import type { DebridStore, LibraryEntry } from "../src/lib/debrid/types.ts";
import { fetchLibraryStreams, type LibraryQuery } from "../src/lib/streams/library.ts";
import { parseStream } from "../src/lib/streams/parser.ts";
import { applyTrust } from "../src/lib/streams/trust.ts";

function store(entries: LibraryEntry[]): DebridStore {
  return {
    slug: "tb",
    name: "TorBox",
    listLibrary: async () => ({ ok: true, data: entries }),
  } as unknown as DebridStore;
}

function entry(name: string, files: string[]): LibraryEntry {
  return {
    slug: "tb",
    id: "1",
    hash: "0123456789abcdef0123456789abcdef01234567",
    name,
    files: files.map((f, i) => ({ id: String(i), name: f, size: 500 * 1024 ** 2 })),
  };
}

function episode(season: number, ep: number): LibraryQuery {
  return { type: "series", imdbId: "tt0000001", title: "Show", season, episode: ep };
}

const seasonOnePack = entry("Show S01 Complete 1080p", [
  "Show.S01E01.mkv",
  "Show.S01E02.mkv",
  "Show.S01E03.mkv",
  "Show.S01E04.mkv",
  "Show.S01E05.mkv",
]);

const run = (entries: LibraryEntry[], query: LibraryQuery) =>
  fetchLibraryStreams([store(entries)], query, new AbortController().signal);

test("a season 1 pack does not answer a season 2 episode", async () => {
  assert.deepEqual(await run([seasonOnePack], episode(2, 5)), []);
});

test("a season 1 pack still answers its own episode, and only it does", async () => {
  const seasonTwoPack = entry("Show S02 1080p", [
    "Show.S02E01.mkv",
    "Show.S02E02.mkv",
    "Show.S02E03.mkv",
    "Show.S02E04.mkv",
    "Show.S02E05.mkv",
  ]);
  const rows = await run([seasonOnePack, seasonTwoPack], episode(1, 5));
  assert.equal(rows.length, 1);
  assert.equal(rows[0].fileIdx, 4);
  assert.equal(rows[0].name, "Show.S01E05.mkv");
});

test("a pack without season tokens still matches by position", async () => {
  const pack = entry("Show 1080p", [
    "Show - 01.mkv",
    "Show - 02.mkv",
    "Show - 03.mkv",
    "Show - 04.mkv",
    "Show - 05.mkv",
  ]);
  const rows = await run([pack, seasonOnePack], episode(2, 3));
  assert.equal(rows.length, 1);
  assert.equal(rows[0].name, "Show - 03.mkv");
});

test("non-video files are never chosen", async () => {
  const pack = entry("Show S01 1080p", [
    "Show.S01E03.nfo",
    "Show.S01E03.srt",
    "Show.S01E03.1080p.mkv",
  ]);
  const rows = await run([pack], episode(1, 3));
  assert.equal(rows.length, 1);
  assert.equal(rows[0].name, "Show.S01E03.1080p.mkv");
});

test("strict trust checks a library row's own filename but keeps addon file indexes", () => {
  const stream = {
    name: "Show.S01E05.mkv",
    title: "[TB+] TorBox Library",
    infoHash: "0123456789abcdef0123456789abcdef01234567",
    fileIdx: 4,
    behaviorHints: { videoSize: 500 * 1024 ** 2 },
  };
  const library = parseStream({ ...stream, addonId: "tb-library", addonName: "TorBox Library" });
  const addon = parseStream({ ...stream, addonId: "torrentio", addonName: "Torrentio" });
  const result = applyTrust([library, addon], {
    kind: "series",
    strict: true,
    expectedTitle: "Show",
    expectedSeason: 2,
    expectedEpisode: 5,
  });
  assert.deepEqual(
    result.keep.map((s) => s.addonId),
    ["torrentio"],
  );
  assert.equal(result.rejected[0].stream.addonId, "tb-library");
  assert.match(result.rejected[0].reason, /^season-mismatch/);
});
