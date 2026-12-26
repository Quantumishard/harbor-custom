import assert from "node:assert/strict";
import test from "node:test";
import {
  pickEpisodeFile,
  restoredSelectionCoversEpisode,
} from "../src/lib/streams/episode-file.ts";
import { resolveStream } from "../src/lib/streams/resolve.ts";
import { selectionForRestoredStream, type SelectionContext } from "../src/lib/streams/selection.ts";
import type { DebridStore } from "../src/lib/debrid/types.ts";
import type { ParsedStream } from "../src/lib/streams/types.ts";

type File = { name: string; size: number };
const fields = {
  name: (f: File) => f.name,
  size: (f: File) => f.size,
  isVideo: (name: string) => /\.(mkv|mp4)$/i.test(name),
};

const saved: SelectionContext = {
  mediaKind: "series",
  scope: "file",
  provenance: "manual",
  expected: { season: 2, episode: 5 },
  file: { infoHash: "ABC", provider: "tb", fileIdx: 4, name: "Show.S02E05.mkv" },
};

const fallback: SelectionContext = {
  mediaKind: "series",
  scope: "episode",
  provenance: "fallback",
  expected: { season: 2, episode: 5 },
};

const stream = (infoHash?: string) => ({ infoHash }) as ParsedStream;

test("a restored exact-file selection is reused for the torrent that issued it", () => {
  assert.equal(selectionForRestoredStream(saved, stream("abc"), fallback), saved);
});

test("a restored exact-file selection never follows another torrent", () => {
  assert.equal(selectionForRestoredStream(saved, stream("other"), fallback), fallback);
});

test("a saved selection without a hash cannot claim any torrent", () => {
  const withoutHash: SelectionContext = { ...saved, file: { name: "Show.S02E05.mkv" } };
  assert.equal(selectionForRestoredStream(withoutHash, stream("abc"), fallback), fallback);
});

test("a restored exact-file selection fails closed when the file is gone", () => {
  const pick = pickEpisodeFile(
    [{ name: "Show.S02E04.mkv", size: 1 }],
    undefined,
    { season: 2, episode: 5 },
    fields,
    undefined,
    saved,
    "tb",
    "abc",
  );
  assert.deepEqual(pick, { ok: false, code: "exact-file-unavailable" });
});

test("a restored exact-file selection still plays its listed file", () => {
  const files = [
    { name: "Show.S02E05.mkv", size: 1 },
    { name: "Show.S02E06.mkv", size: 1 },
  ];
  const pick = pickEpisodeFile(
    files,
    undefined,
    { season: 2, episode: 5 },
    fields,
    undefined,
    saved,
    "tb",
    "abc",
  );
  assert.deepEqual(pick, { ok: true, file: files[0] });
});

test("a restored exact-file request bypasses an otherwise playable row URL", async () => {
  const files = [{ name: "Show.S02E04.mkv", size: 1 }];
  const debrid = {
    slug: "tb",
    name: "TorBox",
    playableUrl: async (
      _magnet: string,
      _fileIdx: number | undefined,
      _signal: AbortSignal,
      hint: { season: number | null; episode: number | null } | undefined,
      fileName?: string,
      selection?: SelectionContext,
    ) => {
      const pick = pickEpisodeFile(
        files,
        undefined,
        hint,
        fields,
        fileName,
        selection,
        "tb",
        "abc",
      );
      return pick.ok
        ? { ok: true as const, data: { url: "https://cdn.test/file.mkv", filesize: 1 } }
        : { ok: false as const, code: pick.code, status: 0 };
    },
  } as unknown as DebridStore;
  const stream = {
    infoHash: "abc",
    cached: { tb: true },
    url: "https://addon.invalid/whole-torrent",
    behaviorHints: { filename: "Show.S02E05.mkv" },
  } as ParsedStream;
  const result = await resolveStream(
    stream,
    [debrid],
    new AbortController().signal,
    true,
    false,
    { season: 2, episode: 5 },
    false,
    false,
    saved,
  );
  assert.equal(result.ok, false);
  assert.equal(result.code, "exact-file-unavailable");
});

test("a restored selection is only reused for the episode it names", () => {
  const later = { season: 2, episode: 6 };
  const same = { season: 2, episode: 5 };
  assert.equal(selectionForRestoredStream(saved, stream("abc"), fallback, later), fallback);
  assert.equal(selectionForRestoredStream(saved, stream("abc"), fallback, same), saved);
  const pack = { ...saved, expected: { season: 2, episode: 1, episodeEnd: 5 } };
  assert.equal(selectionForRestoredStream(pack, stream("abc"), fallback, same), pack);
});

test("a saved series exact file without expected still has to name the episode", () => {
  const noExpected = { ...saved, expected: undefined };
  assert.equal(restoredSelectionCoversEpisode(noExpected, { season: 2, episode: 6 }), false);
  assert.equal(restoredSelectionCoversEpisode(noExpected, { season: 2, episode: 5 }), true);
  const movie: SelectionContext = {
    mediaKind: "movie",
    scope: "file",
    provenance: "manual",
    file: { infoHash: "abc", name: "Movie.mkv" },
  };
  assert.equal(restoredSelectionCoversEpisode(movie, { season: 2, episode: 5 }), true);
});

test("a provider-id-only series selection cannot claim an episode", () => {
  const providerOnly: SelectionContext = {
    mediaKind: "series",
    scope: "file",
    provenance: "manual",
    file: { infoHash: "abc", provider: "tb", providerFileId: "123" },
  };
  assert.equal(restoredSelectionCoversEpisode(providerOnly, { season: 2, episode: 6 }), false);
  assert.equal(restoredSelectionCoversEpisode(providerOnly, { season: 2, episode: 5 }), false);
});
