import assert from "node:assert/strict";
import test from "node:test";
import {
  getPreparedDebridLink,
  prepareCachedDebridStreams,
} from "../src/lib/debrid/playback-preparation.ts";
import type { DebridStore } from "../src/lib/debrid/types.ts";
import type { ScoredStream } from "../src/lib/streams/types.ts";

const hint = { season: 2, episode: 5 };
const GB = 1024 ** 3;

function encode(
  filename: string,
  infoHash = "abcdef0123456789abcdef0123456789abcdef01",
): ScoredStream {
  return {
    infoHash,
    behaviorHints: { filename },
    cacheVerified: { tb: true },
    addonId: "fixture",
    addonName: "Fixture",
  } as unknown as ScoredStream;
}

function unnamed(infoHash: string, size: number | null): ScoredStream {
  return {
    infoHash,
    size,
    cacheVerified: { tb: true },
    addonId: "fixture",
    addonName: "Fixture",
  } as unknown as ScoredStream;
}

function provider(filename: string, filesize: number) {
  const debrid = {
    slug: "tb",
    name: "TorBox",
    calls: 0,
    playableUrl: async () => {
      debrid.calls += 1;
      return { ok: true, data: { url: `https://cdn.invalid/${filename}`, filename, filesize } };
    },
  };
  return debrid as unknown as DebridStore & { calls: number };
}

test("a warm link for one unnamed encode is not reused for another encode of the episode", async () => {
  const hash = "1111110123456789abcdef0123456789abcdef01";
  const debrid = provider("Show.S02E05.720p.mkv", 1.2 * GB);
  const signal = new AbortController().signal;
  const sd = unnamed(hash, 1.2 * GB);
  const hd = unnamed(hash, 4 * GB);

  await prepareCachedDebridStreams([sd], [debrid], hint, signal);
  assert.equal(debrid.calls, 1);
  assert.equal(
    (await getPreparedDebridLink(sd, debrid, hint, signal))?.filename,
    "Show.S02E05.720p.mkv",
  );
  assert.equal(await getPreparedDebridLink(hd, debrid, hint, signal), null);
});

test("a prepared link is not reused when the provider confirmed another file than the row names", async () => {
  const hash = "2222220123456789abcdef0123456789abcdef01";
  const debrid = provider("Show/Show.S02E05.720p.mkv", 1.2 * GB);
  const signal = new AbortController().signal;
  const hd = encode("Show.S02E05.1080p.mkv", hash);

  await prepareCachedDebridStreams([hd], [debrid], hint, signal);
  assert.equal(debrid.calls, 1);
  assert.equal(await getPreparedDebridLink(hd, debrid, hint, signal), null);
});

test("a row with neither a file name nor a size is not prepared or served a prepared link", async () => {
  const hash = "3333330123456789abcdef0123456789abcdef01";
  const debrid = provider("Show.S02E05.720p.mkv", 1.2 * GB);
  const signal = new AbortController().signal;
  const bare = unnamed(hash, null);

  await prepareCachedDebridStreams([bare], [debrid], hint, signal);
  assert.equal(debrid.calls, 0);
  assert.equal(await getPreparedDebridLink(bare, debrid, hint, signal), null);
});

test("a prepared link for one encode is not reused for another encode of the same episode", async () => {
  let calls = 0;
  const debrid = {
    slug: "tb",
    name: "TorBox",
    playableUrl: async () => {
      calls += 1;
      return {
        ok: true,
        data: { url: "https://cdn.invalid/720p", filename: "Show.S02E05.720p.mkv" },
      };
    },
  } as unknown as DebridStore;
  const signal = new AbortController().signal;
  const sd = encode("Show.S02E05.720p.mkv");
  const hd = encode("Show.S02E05.1080p.mkv");

  await prepareCachedDebridStreams([sd], [debrid], hint, signal);
  assert.equal(calls, 1);
  assert.equal(
    (await getPreparedDebridLink(sd, debrid, hint, signal))?.url,
    "https://cdn.invalid/720p",
  );
  assert.equal(await getPreparedDebridLink(hd, debrid, hint, signal), null);
});
