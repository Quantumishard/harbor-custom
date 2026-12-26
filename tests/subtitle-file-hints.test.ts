import assert from "node:assert/strict";
import test from "node:test";
import { initialPlayerSnapshot } from "../src/lib/player/bridge.ts";
import { persistablePlaybackSource } from "../src/lib/player/playback-history-source.ts";
import { parseStream } from "../src/lib/streams/parser/parser-stream.ts";
import { toStreams } from "../src/lib/streams/plugins/adapter.ts";
import { buildPivotSearchQuery } from "../src/lib/subtitles/autosync/pivot-runtime.ts";
import { playbackFileHints, subtitleFileQuery } from "../src/lib/subtitles/file-hints.ts";
import { subtitleStreamFilename } from "../src/lib/subtitles/provider-label.ts";
import { buildContext } from "../src/views/player/hooks/use-auto-sync.helpers.ts";
import { playingSubtitleQuery } from "../src/components/player/subtitle-menu/subtitle-context-store.ts";

const hash = "8e245d9679d31e12";

test("a picked source keeps the addon's file hash and the played file's exact size", () => {
  assert.deepEqual(
    playbackFileHints(
      { behaviorHints: { videoHash: hash, videoSize: 652_174_912 } },
      {
        filesize: 652_174_912,
      },
    ),
    { videoHash: hash, videoSize: 652_174_912 },
  );
  assert.deepEqual(
    playbackFileHints({}, { fileIdentity: { infoHash: "a".repeat(40), sizeBytes: 1_234_567 } }),
    { videoHash: null, videoSize: 1_234_567 },
    "the resolver's own file listing gives the exact size",
  );
  assert.deepEqual(
    playbackFileHints({ behaviorHints: { videoHash: hash, videoSize: 652_174_912 } }, {}),
    { videoHash: hash, videoSize: 652_174_912 },
  );
});

test("an addon hash that names another file, or no hash at all, is not sent", () => {
  assert.deepEqual(
    playbackFileHints(
      { behaviorHints: { videoHash: hash, videoSize: 652_174_912 } },
      {
        filesize: 700_000_000,
      },
    ),
    { videoHash: null, videoSize: 700_000_000 },
    "the resolver played a different file than the addon described",
  );
  for (const videoHash of ["", "not-a-hash", "8e245d9679d31e1", "8e245d9679d31e12ff"]) {
    const hints = { videoHash, videoSize: 652_174_912 };
    assert.equal(playbackFileHints({ behaviorHints: hints }, {}).videoHash, null);
  }
  assert.equal(
    playbackFileHints({ behaviorHints: { videoHash: hash } }, { filesize: 652_174_912 }).videoHash,
    null,
    "a hash without the size it was taken from can't be checked against the played file",
  );
  for (const videoSize of [0, -5, 1.5, Number.NaN]) {
    assert.equal(playbackFileHints({ behaviorHints: { videoSize } }, {}).videoSize, null);
  }
});

function pluginSource(item: Record<string, unknown>, resolved: { filename?: string } = {}) {
  const [raw] = toStreams([{ url: "https://cdn.example.test/play/abc", ...item }], {
    req: {
      type: "movie",
      id: "tt0133093",
      ids: ["tt0133093"],
      imdbId: "tt0133093",
      tmdb: { id: 603, kind: "movie" },
      title: "The Matrix",
      year: 1999,
      season: null,
      episode: null,
      absoluteEpisode: null,
      settings: {},
    },
    addonId: "plugin:abc.example",
    addonName: "Example",
    addonUrl: "harbor-plugin://plugin:abc.example",
    pluginName: "Example",
  });
  const stream = parseStream(raw);
  const data = {
    filename: resolved.filename ?? stream.behaviorHints?.filename,
    filesize: resolved.filename ? undefined : stream.behaviorHints?.videoSize,
  };
  return {
    url: "https://cdn.example.test/play/abc",
    streamRef: { resolvedFilename: data.filename ?? null, ...playbackFileHints(stream, data) },
  };
}

test("a name Harbor built for a plugin stream is not sent as the file's name", () => {
  const built = pluginSource({ title: "Auto Quality Stream", quality: "1080p" });
  assert.equal(built.streamRef.resolvedFilename, "The Matrix (1999) 1080p");
  assert.equal(subtitleStreamFilename(built), undefined);

  const real = "The.Matrix.1999.2160p.WEB-DL.x265.mkv";
  assert.equal(subtitleStreamFilename(pluginSource({ filename: real })), real);
  assert.equal(
    subtitleStreamFilename(
      pluginSource({ title: "Auto Quality Stream", quality: "1080p" }, { filename: real }),
    ),
    real,
    "the resolver's own file name is real even when the plugin's was built",
  );
});

test("a size read from a plugin's text is not sent as the file's exact size", () => {
  assert.equal(pluginSource({ size: "1.4 GB" }).streamRef.videoSize, null);
  assert.equal(pluginSource({ size: 1_503_238_554 }).streamRef.videoSize, 1_503_238_554);
  assert.equal(
    pluginSource({ size: 1_503_238_553.6 }).streamRef.videoSize,
    null,
    "a fraction of a byte is a converted size",
  );
});

test("a resumed plugin source still knows its name was built", () => {
  const built = pluginSource({ title: "Auto Quality Stream", quality: "1080p" });
  const saved = persistablePlaybackSource({
    ...built,
    title: "The Matrix",
    meta: { id: "tt0133093", type: "movie", name: "The Matrix" },
  });
  assert.equal(saved.streamRef?.resolvedFilename, "The Matrix (1999) 1080p");
  assert.equal(subtitleStreamFilename({ ...saved, url: built.url }), undefined);
});

test("Auto Sync searches with the played file's size, never the whole torrent's", () => {
  const src = {
    url: "https://cdn.example.test/play/abc",
    title: "Show",
    meta: { id: "tt100", type: "series" as const, name: "Show" },
    episode: { season: 1, episode: 1 },
    streamRef: { size: 9_000_000_000, videoSize: 700_000_000 },
  };
  const searchedSize = (
    source: typeof src | (Omit<typeof src, "streamRef"> & { streamRef: { size: number } }),
  ) =>
    buildPivotSearchQuery(
      source,
      buildContext(source, initialPlayerSnapshot(), "http", [], {
        preferredLanguages: ["en"],
        format: "srt",
      }),
      "en",
    ).videoSize;
  assert.equal(searchedSize(src), 700_000_000);
  assert.equal(searchedSize({ ...src, streamRef: { size: 9_000_000_000 } }), undefined);
});

test("a computed hash goes out with its own size, otherwise the source's details do", () => {
  const source = { videoHash: hash, videoSize: 652_174_912 };
  assert.deepEqual(subtitleFileQuery(source), source);
  assert.deepEqual(
    subtitleFileQuery(source, { videoHash: "0123456789abcdef", videoSize: 700_000_000 }),
    { videoHash: "0123456789abcdef", videoSize: 700_000_000 },
  );
  assert.deepEqual(
    subtitleFileQuery(source, {}),
    source,
    "a failed computation keeps the source's",
  );
  assert.deepEqual(subtitleFileQuery(null), { videoHash: undefined, videoSize: undefined });
});

test("manual searches send what the player published about the playing file", () => {
  assert.deepEqual(
    playingSubtitleQuery({
      candidateIds: ["tt100"],
      stremioId: "tt100",
      filename: "Movie.2024.1080p.WEB-DL-GROUP.mkv",
      release: "Movie 2024 WEB-DL 1080p GROUP",
      videoHash: hash,
      videoSize: 652_174_912,
    }),
    {
      candidateIds: ["tt100"],
      stremioId: "tt100",
      filename: "Movie.2024.1080p.WEB-DL-GROUP.mkv",
      videoHash: hash,
      videoSize: 652_174_912,
    },
  );
  assert.deepEqual(playingSubtitleQuery({ candidateIds: [], stremioId: null, filename: null }), {
    candidateIds: [],
    stremioId: undefined,
    filename: undefined,
    videoHash: undefined,
    videoSize: undefined,
  });
  assert.deepEqual(playingSubtitleQuery(null), {});
});

test("equal sizes cannot preserve the hash of a different torrent file", () => {
  const stream = {
    fileIdx: 0,
    behaviorHints: { filename: "Season/One.mkv", videoHash: hash, videoSize: 1234 },
  };
  for (const fileIdentity of [{ fileIdx: 1 }, { torrentPath: "Season/Two.mkv" }]) {
    assert.deepEqual(playbackFileHints(stream, { filesize: 1234, fileIdentity }), {
      videoHash: null,
      videoSize: 1234,
    });
  }
  assert.equal(playbackFileHints(stream, { fileIdx: 1, filesize: 1234 }).videoHash, null);
  assert.equal(playbackFileHints(stream, { fileIdx: 0, filesize: 1234 }).videoHash, hash);
});
