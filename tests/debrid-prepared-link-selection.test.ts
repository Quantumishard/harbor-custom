import assert from "node:assert/strict";
import test from "node:test";
import {
  getPreparedDebridLink,
  invalidatePreparedDebridLink,
  prepareCachedDebridStreams,
} from "../src/lib/debrid/playback-preparation.ts";
import type { DebridStore, DirectLink } from "../src/lib/debrid/types.ts";
import type { SelectionContext } from "../src/lib/streams/selection.ts";
import type { ScoredStream } from "../src/lib/streams/types.ts";

const GB = 1024 ** 3;
const HASH = "abcdef0123456789abcdef0123456789abcdef01";

const stream = {
  infoHash: HASH,
  behaviorHints: { videoSize: 1.2 * GB },
  cacheVerified: { tb: true },
  addonId: "fixture",
  addonName: "Fixture",
} as unknown as ScoredStream;

const titleSelection: SelectionContext = {
  mediaKind: "movie",
  scope: "title",
  provenance: "fallback",
};

const episodeSelection = (episode: number): SelectionContext => ({
  mediaKind: "series",
  scope: "episode",
  provenance: "pack",
  expected: { season: 2, episode },
});

function linkFor(file: string, episode: number): DirectLink {
  return {
    url: `https://cdn.invalid/${file}`,
    filename: file,
    filesize: 1.2 * GB,
    fileIdentity: {
      infoHash: HASH,
      provider: "tb",
      providerFileId: String(episode),
      torrentPath: `Show/${file}`,
      name: file,
      sizeBytes: 1.2 * GB,
    },
  };
}

function providerFor(make: (selection?: SelectionContext) => DirectLink) {
  const debrid = {
    slug: "tb",
    name: "TorBox",
    calls: 0,
    playableUrl: async (
      _magnet: string,
      _fileIdx: number | undefined,
      _signal: AbortSignal,
      _hint?: unknown,
      _fileName?: string,
      selection?: SelectionContext,
    ) => {
      debrid.calls += 1;
      return { ok: true, data: make(selection) };
    },
  };
  return debrid as unknown as DebridStore & { calls: number };
}

test("a title-prepared E01 link cannot answer an episode E02 request", async () => {
  const debrid = providerFor((selection) =>
    selection?.scope === "episode" ? linkFor("Show.S02E02.mkv", 2) : linkFor("Show.S02E01.mkv", 1),
  );
  const signal = new AbortController().signal;

  await prepareCachedDebridStreams([stream], [debrid], undefined, signal, titleSelection);
  assert.equal(debrid.calls, 1);
  assert.equal(
    await getPreparedDebridLink(stream, debrid, undefined, signal, episodeSelection(2)),
    null,
  );

  await prepareCachedDebridStreams([stream], [debrid], undefined, signal, episodeSelection(2));
  assert.equal(debrid.calls, 2, "the episode request has its own preparation");
  assert.equal(
    (await getPreparedDebridLink(stream, debrid, undefined, signal, episodeSelection(2)))?.url,
    "https://cdn.invalid/Show.S02E02.mkv",
  );
  assert.equal(
    (await getPreparedDebridLink(stream, debrid, undefined, signal, titleSelection))?.url,
    "https://cdn.invalid/Show.S02E01.mkv",
  );
});

test("an episode request rejects a prepared link whose identity names another episode", async () => {
  const debrid = providerFor(() => linkFor("Show.S02E01.mkv", 1));
  const signal = new AbortController().signal;

  await prepareCachedDebridStreams([stream], [debrid], undefined, signal, episodeSelection(2));
  assert.equal(debrid.calls, 1);
  assert.equal(
    await getPreparedDebridLink(stream, debrid, undefined, signal, episodeSelection(2)),
    null,
  );
});

test("invalidation with a selection clears only that request", async () => {
  const debrid = providerFor((selection) =>
    selection?.scope === "episode" ? linkFor("Show.S02E02.mkv", 2) : linkFor("Show.S02E01.mkv", 1),
  );
  const signal = new AbortController().signal;

  await prepareCachedDebridStreams([stream], [debrid], undefined, signal, titleSelection);
  await prepareCachedDebridStreams([stream], [debrid], undefined, signal, episodeSelection(2));
  assert.equal(debrid.calls, 2);

  invalidatePreparedDebridLink(stream, debrid, undefined, episodeSelection(2));
  assert.equal(
    await getPreparedDebridLink(stream, debrid, undefined, signal, episodeSelection(2)),
    null,
  );
  assert.equal(
    (await getPreparedDebridLink(stream, debrid, undefined, signal, titleSelection))?.url,
    "https://cdn.invalid/Show.S02E01.mkv",
  );
});
