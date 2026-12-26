import assert from "node:assert/strict";
import test from "node:test";
import {
  getPreparedDebridLink,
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

function episodeSelection(season: number, episode: number, expected = true): SelectionContext {
  return {
    mediaKind: "series",
    scope: "episode",
    provenance: "pack",
    ...(expected ? { expected: { season, episode } } : {}),
  };
}

function link(name: string): DirectLink {
  return {
    url: `https://cdn.invalid/${name}`,
    filename: name,
    filesize: 1.2 * GB,
    fileIdentity: {
      infoHash: HASH,
      provider: "tb",
      providerFileId: name,
      torrentPath: `Show/${name}`,
      name,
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

test("an S00E02 lookup rejects an S00E01 prepared identity", async () => {
  const debrid = providerFor(() => link("Show.S00E01.mkv"));
  const signal = new AbortController().signal;
  const selection = episodeSelection(0, 2);

  await prepareCachedDebridStreams([stream], [debrid], undefined, signal, selection);
  assert.equal(await getPreparedDebridLink(stream, debrid, undefined, signal, selection), null);
});

test("a rejected cross-season range identity is rejected", async () => {
  const debrid = providerFor(() => link("Show.S01E01-S02E02.mkv"));
  const signal = new AbortController().signal;
  const selection = episodeSelection(2, 2);

  await prepareCachedDebridStreams([stream], [debrid], undefined, signal, selection);
  assert.equal(await getPreparedDebridLink(stream, debrid, undefined, signal, selection), null);
});

test("a complete legacy hint rejects an episode link naming another episode", async () => {
  const debrid = providerFor(() => link("Show.S02E01.mkv"));
  const signal = new AbortController().signal;
  const hint = { season: 2, episode: 2 };
  const selection = episodeSelection(2, 2, false);

  await prepareCachedDebridStreams([stream], [debrid], hint, signal, selection);
  assert.equal(await getPreparedDebridLink(stream, debrid, hint, signal, selection), null);
});

test("a truly unnumbered identity still falls back to row confirmation", async () => {
  const debrid = providerFor(() => link("Show.Pilot.mkv"));
  const signal = new AbortController().signal;
  const selection = episodeSelection(2, 2);

  await prepareCachedDebridStreams([stream], [debrid], undefined, signal, selection);
  assert.equal(
    (await getPreparedDebridLink(stream, debrid, undefined, signal, selection))?.url,
    "https://cdn.invalid/Show.Pilot.mkv",
  );
});

test("a containing range still accepts", async () => {
  const debrid = providerFor(() => link("Show.S01E01-E04.mkv"));
  const signal = new AbortController().signal;
  const selection = episodeSelection(1, 2);

  await prepareCachedDebridStreams([stream], [debrid], undefined, signal, selection);
  assert.equal(
    (await getPreparedDebridLink(stream, debrid, undefined, signal, selection))?.url,
    "https://cdn.invalid/Show.S01E01-E04.mkv",
  );
});
