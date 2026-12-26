import assert from "node:assert/strict";
import test from "node:test";
import { persistablePlaybackSource } from "../src/lib/player/playback-history-source.ts";
import type { PlayerSrc } from "../src/lib/view.tsx";

const selection = {
  mediaKind: "series" as const,
  scope: "episode" as const,
  provenance: "pack" as const,
  expected: { season: 2, episode: 5 },
  file: {
    infoHash: "abc123",
    provider: "tb" as const,
    providerFileId: "11",
    torrentPath: "Show/Show.S02E05.1080p.mkv",
    fileIdx: 4,
    sizeBytes: 2 * 1024 ** 3,
    name: "Show.S02E05.1080p.mkv",
  },
};

const fileIdentity = {
  infoHash: "abc123",
  provider: "tb" as const,
  providerFileId: "11",
  torrentPath: "Show/Show.S02E05.1080p.mkv",
  fileIdx: 4,
  sizeBytes: 2 * 1024 ** 3,
  name: "Show.S02E05.1080p.mkv",
};

const source = {
  meta: { id: "tt100", type: "series", name: "Show" },
  url: "https://debrid.test/file.mkv",
  title: "Show",
  streamRef: {
    infoHash: "abc123",
    fileIdx: 4,
    selection,
    fileIdentity,
  },
} as PlayerSrc;

test("persisted source identity keeps selection and file identity", () => {
  const saved = persistablePlaybackSource(source);
  assert.deepEqual(saved.streamRef?.selection, selection);
  assert.deepEqual(saved.streamRef?.fileIdentity, fileIdentity);
});

test("persisted selection identity applies the same scalar URL filtering", () => {
  const saved = persistablePlaybackSource({
    ...source,
    streamRef: {
      ...source.streamRef,
      fileIdentity: {
        infoHash: "abc123",
        torrentPath: "https://secret.test/file.mkv",
        name: "Show.S02E05.mkv",
      },
    },
  });
  assert.equal(saved.streamRef?.fileIdentity?.torrentPath, undefined);
  assert.equal(saved.streamRef?.fileIdentity?.name, "Show.S02E05.mkv");
});

test("persisted selection drops malformed enums and string coordinates", () => {
  const saved = persistablePlaybackSource({
    ...source,
    streamRef: {
      ...source.streamRef,
      selection: {
        mediaKind: "song",
        scope: "chapter",
        provenance: "guess",
        expected: { season: "2", episode: 5 },
        file: { infoHash: "" },
      },
    } as unknown as PlayerSrc["streamRef"],
  });
  assert.equal(saved.streamRef?.selection, undefined);
});

test("persisted selection drops negative and fractional indices and sizes", () => {
  const saved = persistablePlaybackSource({
    ...source,
    streamRef: {
      ...source.streamRef,
      selection: { ...selection, expected: { season: 2, episode: 5, episodeEnd: -3 } },
      fileIdentity: {
        infoHash: "abc123",
        fileIdx: -1,
        sizeBytes: 2.5,
        provider: "nope",
        name: "Show.S02E05.mkv",
      } as unknown as NonNullable<PlayerSrc["streamRef"]>["fileIdentity"],
    },
  });
  assert.deepEqual(saved.streamRef?.selection?.expected, { season: 2, episode: 5 });
  assert.equal(saved.streamRef?.fileIdentity?.fileIdx, undefined);
  assert.equal(saved.streamRef?.fileIdentity?.sizeBytes, undefined);
  assert.equal(saved.streamRef?.fileIdentity?.provider, undefined);
  assert.equal(saved.streamRef?.fileIdentity?.name, "Show.S02E05.mkv");
});

test("persisted selection keeps file index zero", () => {
  const saved = persistablePlaybackSource({
    ...source,
    streamRef: {
      ...source.streamRef,
      fileIdentity: { infoHash: "abc123", fileIdx: 0, name: "Show.S02E05.mkv" },
    },
  });
  assert.equal(saved.streamRef?.fileIdentity?.fileIdx, 0);
});
