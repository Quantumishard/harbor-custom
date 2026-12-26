import assert from "node:assert/strict";
import test from "node:test";
import {
  getPreparedDebridLink,
  prepareCachedDebridStreams,
} from "../src/lib/debrid/playback-preparation.ts";
import type { DebridStore, DirectLink } from "../src/lib/debrid/types.ts";
import type { SelectionContext } from "../src/lib/streams/selection.ts";
import type { ScoredStream } from "../src/lib/streams/types.ts";

const hint = { season: 2, episode: 5 };
const GB = 1024 ** 3;
const HASH = "abcdef0123456789abcdef0123456789abcdef01";
const FILE = "Show/Show.S02E05.720p.mkv";

const stream = {
  infoHash: HASH,
  behaviorHints: { filename: "Show.S02E05.720p.mkv", videoSize: 1.2 * GB },
  cacheVerified: { tb: true },
  addonId: "fixture",
  addonName: "Fixture",
} as unknown as ScoredStream;

function providerFor(
  linkFor: (requestedId: string) => DirectLink,
): DebridStore & { calls: number } {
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
      return { ok: true, data: linkFor(selection?.file?.providerFileId ?? "") };
    },
  };
  return debrid as unknown as DebridStore & { calls: number };
}

function request(providerFileId: string, extra: Record<string, unknown> = {}): SelectionContext {
  return {
    mediaKind: "movie",
    scope: "file",
    provenance: "manual",
    file: {
      infoHash: HASH,
      provider: "tb",
      providerFileId,
      torrentPath: FILE,
      name: FILE,
      sizeBytes: 1.2 * GB,
      ...extra,
    },
  };
}

function link(providerFileId: string): DirectLink {
  return {
    url: `https://cdn.invalid/${providerFileId}`,
    filename: "Show.S02E05.720p.mkv",
    filesize: 1.2 * GB,
    fileIdentity: {
      infoHash: HASH,
      provider: "tb",
      providerFileId,
      torrentPath: FILE,
      name: FILE,
      sizeBytes: 1.2 * GB,
    },
  };
}

test("preparing ID 1 cannot answer ID 2 for the same row", async () => {
  const debrid = providerFor((id) => link(id));
  const signal = new AbortController().signal;
  const first = request("1");
  const second = request("2");

  await prepareCachedDebridStreams([stream], [debrid], hint, signal, first);
  assert.equal(debrid.calls, 1);
  assert.equal(await getPreparedDebridLink(stream, debrid, hint, signal, second), null);

  await prepareCachedDebridStreams([stream], [debrid], hint, signal, second);
  assert.equal(debrid.calls, 2, "ID 2 gets its own prepare");

  assert.equal(
    (await getPreparedDebridLink(stream, debrid, hint, signal, first))?.url,
    link("1").url,
  );
  assert.equal(
    (await getPreparedDebridLink(stream, debrid, hint, signal, second))?.url,
    link("2").url,
  );
});

test("a prepared link whose listing identity contradicts the request is not stored", async () => {
  const debrid = providerFor(() => link("2"));
  const signal = new AbortController().signal;
  const requested = request("1");

  await prepareCachedDebridStreams([stream], [debrid], hint, signal, requested);
  assert.equal(debrid.calls, 1);
  assert.equal(await getPreparedDebridLink(stream, debrid, hint, signal, requested), null);
});

test("a file-scoped lookup with no usable identity returns null", async () => {
  const debrid = providerFor((id) => link(id));
  const signal = new AbortController().signal;
  assert.equal(
    await getPreparedDebridLink(stream, debrid, hint, signal, {
      mediaKind: "movie",
      scope: "file",
      provenance: "manual",
      file: { infoHash: HASH },
    }),
    null,
  );
  assert.equal(debrid.calls, 0);
});
