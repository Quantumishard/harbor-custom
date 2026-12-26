import assert from "node:assert/strict";
import test from "node:test";
import {
  cachedDebridPreparationSignature,
  getPreparedDebridLink,
  prepareCachedDebridStreams,
} from "../src/lib/debrid/playback-preparation.ts";
import type { DebridStore, DirectLink } from "../src/lib/debrid/types.ts";
import type { SelectionContext } from "../src/lib/streams/selection.ts";
import type { ScoredStream } from "../src/lib/streams/types.ts";

const hint = { season: 2, episode: 5 };
const GB = 1024 ** 3;
const FILE = "Show/Show.S02E05.720p.mkv";

function encode(name: string, infoHash: string): ScoredStream {
  return {
    infoHash,
    behaviorHints: { filename: name },
    cacheVerified: { tb: true },
    addonId: "fixture",
    addonName: "Fixture",
  } as unknown as ScoredStream;
}

function unnamed(
  infoHash: string,
  size: number | null,
  extra: Record<string, unknown> = {},
): ScoredStream {
  return {
    infoHash,
    size,
    cacheVerified: { tb: true },
    addonId: "fixture",
    addonName: "Fixture",
    ...extra,
  } as unknown as ScoredStream;
}

function provider(make: (call: number) => DirectLink) {
  const debrid = {
    slug: "tb",
    name: "TorBox",
    calls: 0,
    playableUrl: async () => {
      debrid.calls += 1;
      return { ok: true, data: make(debrid.calls) };
    },
  };
  return debrid as unknown as DebridStore & { calls: number };
}

function fileSelection(file: Record<string, unknown>): SelectionContext {
  return {
    mediaKind: "movie",
    scope: "file",
    provenance: "manual",
    file: file as SelectionContext["file"],
  };
}

test("declared file size is part of the preparation key", () => {
  const hash = "1000000123456789abcdef0123456789abcdef01";
  const debrid = provider(() => ({ url: "https://cdn.invalid", filesize: 1.2 * GB }));
  const sd = unnamed(hash, 1.2 * GB);
  const hd = unnamed(hash, 4 * GB);

  const sdKey = cachedDebridPreparationSignature([sd], [debrid], hint);
  const hdKey = cachedDebridPreparationSignature([hd], [debrid], hint);
  assert.ok(sdKey);
  assert.ok(hdKey);
  assert.notEqual(sdKey, hdKey, "the size-only rows do not share a cache entry");
});

test("an empty or whitespace-only declared name behaves as absent", async () => {
  const hash = "2000000123456789abcdef0123456789abcdef01";
  const debrid = provider(() => ({
    url: "https://cdn.invalid/720p",
    filename: FILE,
    filesize: 1.2 * GB,
  }));
  const signal = new AbortController().signal;
  const blank = {
    infoHash: hash,
    size: 1.2 * GB,
    behaviorHints: { filename: "   " },
    cacheVerified: { tb: true },
  } as unknown as ScoredStream;
  const nameless = unnamed(hash, 1.2 * GB);

  assert.equal(
    cachedDebridPreparationSignature([blank], [debrid], hint),
    cachedDebridPreparationSignature([nameless], [debrid], hint),
  );

  await prepareCachedDebridStreams([blank], [debrid], hint, signal);
  assert.equal(debrid.calls, 1);
  assert.equal((await getPreparedDebridLink(blank, debrid, hint, signal))?.filename, FILE);
});

test("a cached link that does not confirm the requested file is evicted and prepared fresh", async () => {
  const hash = "3000000123456789abcdef0123456789abcdef01";
  const debrid = provider(() => ({
    url: "https://cdn.invalid/other",
    filename: "Show/Show.S02E05.720p.mkv",
    filesize: 1.2 * GB,
  }));
  const signal = new AbortController().signal;
  const requested = encode("Show.S02E05.1080p.mkv", hash);

  await prepareCachedDebridStreams([requested], [debrid], hint, signal);
  await prepareCachedDebridStreams([requested], [debrid], hint, signal);
  assert.equal(debrid.calls, 2, "the unconfirmed entry never answers the second prepare");
});

test("a file-scoped prepared lookup checks the verified file identity", async () => {
  const hash = "4000000123456789abcdef0123456789abcdef01";
  const identity = {
    infoHash: hash,
    provider: "tb" as const,
    providerFileId: "11",
    torrentPath: FILE,
    name: FILE,
    sizeBytes: 1.2 * GB,
  };
  const debrid = provider(() => ({
    url: "https://cdn.invalid/720p",
    filename: "Show.S02E05.720p.mkv",
    filesize: 1.2 * GB,
    fileIdentity: identity,
  }));
  const signal = new AbortController().signal;
  const stream = encode("Show.S02E05.720p.mkv", hash);
  const acceptedSelection = fileSelection({
    infoHash: hash,
    provider: "tb",
    providerFileId: "11",
  });

  await prepareCachedDebridStreams([stream], [debrid], hint, signal, acceptedSelection);

  const accepted = await getPreparedDebridLink(stream, debrid, hint, signal, acceptedSelection);
  assert.equal(accepted?.filename, "Show.S02E05.720p.mkv");

  const anotherProviderId = await getPreparedDebridLink(
    stream,
    debrid,
    hint,
    signal,
    fileSelection({ infoHash: hash, provider: "tb", providerFileId: "12" }),
  );
  assert.equal(anotherProviderId, null, "another request is not served this link");

  const anotherFile = await getPreparedDebridLink(
    stream,
    debrid,
    hint,
    signal,
    fileSelection({
      infoHash: hash,
      provider: "rd",
      torrentPath: "Show/Show.S02E06.720p.mkv",
    }),
  );
  assert.equal(anotherFile, null, "another file is rejected");
});

test("a series pack's aggregate size is never the per-file size", async () => {
  const packHash = "5000000123456789abcdef0123456789abcdef01";
  const aggregateOnly = provider(() => ({
    url: "https://cdn.invalid/pack",
    filename: FILE,
    filesize: 1.2 * GB,
  }));
  const pack = unnamed(packHash, 20 * GB, { seasonPack: true });

  await prepareCachedDebridStreams([pack], [aggregateOnly], hint, new AbortController().signal);
  assert.equal(aggregateOnly.calls, 0, "an aggregate-only pack cannot bind one file");

  const perFileHash = "6000000123456789abcdef0123456789abcdef01";
  const withPerFileSize = provider(() => ({
    url: "https://cdn.invalid/per-file",
    filename: FILE,
    filesize: 1.2 * GB,
  }));
  const packWithFileSize = unnamed(perFileHash, 20 * GB, {
    seasonPack: true,
    behaviorHints: { videoSize: 1.2 * GB },
  });

  await prepareCachedDebridStreams(
    [packWithFileSize],
    [withPerFileSize],
    hint,
    new AbortController().signal,
  );
  assert.equal(withPerFileSize.calls, 1);
  assert.equal(
    (
      await getPreparedDebridLink(
        packWithFileSize,
        withPerFileSize,
        hint,
        new AbortController().signal,
      )
    )?.filename,
    FILE,
  );
});
