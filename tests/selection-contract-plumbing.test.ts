import assert from "node:assert/strict";
import test from "node:test";
import {
  selectionContextFor,
  selectionContextForMetaType,
  mediaKindForMetaType,
  fileIdentityFromStream,
  expectedEpisodeFromHint,
} from "../src/lib/streams/selection.ts";
import { resolveStream, resolveViaDebrids } from "../src/lib/streams/resolve.ts";
import { prepareCachedDebridStreams } from "../src/lib/debrid/playback-preparation.ts";
import type { ParsedStream } from "../src/lib/streams/types.ts";
import type { DebridStore } from "../src/lib/debrid/types.ts";

const stream = {
  infoHash: "ABC",
  size: 200,
  behaviorHints: { filename: "episode.mkv", videoSize: 100 },
  cached: {},
} as ParsedStream;
const hint = { season: 2, episode: 3 };

test("derives scope, provenance and media kind from request metadata", () => {
  assert.equal(mediaKindForMetaType("movie"), "movie");
  assert.equal(mediaKindForMetaType("series"), "series");
  assert.equal(mediaKindForMetaType("anime"), "series");
  assert.equal(mediaKindForMetaType("channel"), undefined);
  assert.equal(mediaKindForMetaType(undefined), undefined);

  const series = selectionContextForMetaType("series", stream, hint);
  assert.equal(series?.mediaKind, "series");
  assert.equal(series?.scope, "episode");
  assert.equal(series?.provenance, "pack");

  // Regression: a series with no coordinates yet must stay a series.
  const seriesWithoutCoordinates = selectionContextForMetaType("series", stream);
  assert.equal(seriesWithoutCoordinates?.mediaKind, "series");
  assert.equal(seriesWithoutCoordinates?.scope, "episode");
  assert.equal(seriesWithoutCoordinates?.provenance, "fallback");

  const movie = selectionContextForMetaType("movie", stream);
  assert.equal(movie?.mediaKind, "movie");
  assert.equal(movie?.scope, "title");
  assert.equal(movie?.provenance, "fallback");

  // Unsupported kinds get no context rather than a wrong one.
  assert.equal(selectionContextForMetaType("channel", stream), undefined);

  const explicitFile = selectionContextForMetaType("series", { ...stream, fileIdx: 0 }, hint, {
    scope: "file",
    provenance: "manual",
  });
  assert.equal(explicitFile?.scope, "file");
  assert.equal(explicitFile?.provenance, "manual");

  const direct = selectionContextFor(stream, hint, { mediaKind: "movie" });
  assert.equal(direct.scope, "title");
});

test("maps expected episode and declared file identity", () => {
  const selection = selectionContextForMetaType("series", { ...stream, fileIdx: 0 }, hint);
  assert.deepEqual(selection?.expected, hint);
  assert.deepEqual(selection?.file, {
    infoHash: "ABC",
    fileIdx: 0,
    name: "episode.mkv",
    sizeBytes: 100,
  });
  assert.deepEqual(fileIdentityFromStream({ ...stream, behaviorHints: { fileName: "alt.mkv" } }), {
    infoHash: "ABC",
    name: "alt.mkv",
    sizeBytes: 200,
  });
  assert.equal(fileIdentityFromStream({ ...stream, infoHash: undefined }), undefined);
  assert.equal(expectedEpisodeFromHint({ season: 1, episode: null }), undefined);
});

test("debrid resolver forwards the same selection object", async () => {
  const selection = selectionContextForMetaType("series", stream, hint)!;
  let received: unknown;
  const debrid = {
    slug: "realdebrid",
    playableUrl: async (...args: unknown[]) => {
      received = args[5];
      return { ok: true, data: { url: "https://example.test/video" } };
    },
  } as unknown as DebridStore;
  const result = await resolveViaDebrids(
    "ABC",
    undefined,
    { realdebrid: true },
    [debrid],
    new AbortController().signal,
    false,
    {},
    hint,
    false,
    undefined,
    selection,
  );
  assert.equal(result.ok, true);
  assert.equal(received, selection);
});

test("resolveStream forwards the same selection object to the provider", async () => {
  const selection = selectionContextForMetaType("series", stream, hint)!;
  let received: unknown;
  const debrid = {
    slug: "realdebrid",
    playableUrl: async (...args: unknown[]) => {
      received = args[5];
      return { ok: true, data: { url: "https://example.test/video" } };
    },
  } as unknown as DebridStore;
  const result = await resolveStream(
    { ...stream, infoHash: "RESOLVE" },
    [debrid],
    new AbortController().signal,
    true,
    false,
    hint,
    false,
    false,
    selection,
  );
  assert.equal(result.ok, true);
  assert.equal(received, selection);
});

test("preparation forwards the selector context to the provider", async () => {
  const preparedStream = {
    ...stream,
    infoHash: "PREPARE",
    cacheVerified: { realdebrid: true },
  } as ParsedStream;
  const selection = selectionContextForMetaType("series", preparedStream, hint)!;
  let received: unknown;
  const debrid = {
    slug: "realdebrid",
    playableUrl: async (...args: unknown[]) => {
      received = args[5];
      return { ok: true, data: { url: "https://example.test/video" } };
    },
  } as unknown as DebridStore;
  await prepareCachedDebridStreams(
    [preparedStream],
    [debrid],
    hint,
    new AbortController().signal,
    selection,
  );
  assert.equal(received, selection);
});

test("preparation omits the context for an unsupported kind", async () => {
  const preparedStream = {
    ...stream,
    infoHash: "PREPARE-LIVE",
    cacheVerified: { realdebrid: true },
  } as ParsedStream;
  let received: unknown = "unset";
  const debrid = {
    slug: "realdebrid",
    playableUrl: async (...args: unknown[]) => {
      received = args[5];
      return { ok: true, data: { url: "https://example.test/video" } };
    },
  } as unknown as DebridStore;
  await prepareCachedDebridStreams(
    [preparedStream],
    [debrid],
    hint,
    new AbortController().signal,
    (s) => selectionContextForMetaType("channel", s, hint),
  );
  assert.equal(received, undefined);
});
