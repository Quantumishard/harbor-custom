import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import ts from "typescript";
import * as episodeFile from "../src/lib/streams/episode-file.ts";
import * as selection from "../src/lib/streams/selection.ts";
import * as stremioStream from "../src/lib/torrent/stremio-stream.ts";

type File = { idx: number; name: string; path?: string; length: number };
type EngineOptions = {
  files: File[];
  remote?: boolean;
  completed?: Record<string, unknown> | null;
};

function engineResolver({ files: listed, remote = false, completed = null }: EngineOptions) {
  const files = listed.map((f) => ({ ...f, path: f.path ?? f.name }));
  const calls = { add: 0, select: [] as number[], remoteCreate: 0, removed: [] as string[] };
  const output = ts.transpileModule(readFileSync("src/lib/streams/resolve.ts", "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const modules: Record<string, unknown> = {
    "@/lib/safe-fetch": { safeFetch: fetch },
    "@tauri-apps/api/core": { invoke: async () => null },
    "@/lib/debug": { dwarn: () => {} },
    "@/lib/download/downloads-store": {
      completedTorrentDownloadFor: async () => completed,
    },
    "./cached": { hasUncachedMarker: () => false, isP2pStream: () => true },
    "./p2p-prewarm": { prewarmP2pStream: () => null },
    "./stream-subtitles": { streamSubtitles: () => [] },
    "@/lib/debrid/types": { magnetFromHash: (hash: string) => `magnet:?xt=urn:btih:${hash}` },
    "@/lib/debrid/playback-preparation": {
      getPreparedDebridLink: async () => null,
      invalidatePreparedDebridLink: () => {},
    },
    "@/lib/torrent/local-engine": {
      beginTorrentPlaybackHandoff: () => {},
      lastEngineAddError: () => null,
      scheduleAbandonedTorrentRemoval: (hash: string) => calls.removed.push(hash),
      torrentEngineAdd: async () => {
        calls.add++;
        return { info_hash: "ABC", files, stream_base: "http://127.0.0.1:1" };
      },
      torrentEngineSelect: async (_hash: string, idx: number) => {
        calls.select.push(idx);
        return true;
      },
    },
    "@/lib/torrent/stremio-stream": {
      ...stremioStream,
      createAndListFiles: async () => {
        calls.remoteCreate++;
        return { files, guessedFileIdx: null };
      },
      directTorrentEnabled: () => true,
      engineP2pEligible: () => true,
      localTorrentAllowed: () => true,
    },
    "@/lib/stremio-server": {
      probeStremioServer: async () => true,
      remoteStreamServerStrict: () => false,
      remoteStreamServerUrl: () => (remote ? "http://remote.example:11470" : ""),
    },
    "./episode-file": episodeFile,
    "./selection": selection,
  };
  const api: Record<string, unknown> = {};
  new Function("require", "exports", output)((name: string) => {
    if (!(name in modules)) throw new Error(`Unexpected import ${name}`);
    return modules[name];
  }, api);
  const resolveStream = api.resolveStream as (...args: unknown[]) => Promise<any>;
  const play = (
    stream: Record<string, unknown>,
    hint?: { season: number; episode: number },
    selection?: Record<string, unknown>,
  ) =>
    resolveStream(
      { infoHash: "abc", sources: [], ...stream },
      [],
      new AbortController().signal,
      true,
      true,
      hint,
      true,
      false,
      selection,
    );
  // Force P2P off and allow the completed-download short circuit.
  const playCompleted = (
    stream: Record<string, unknown>,
    hint?: { season: number; episode: number },
    selection?: Record<string, unknown>,
  ) =>
    resolveStream(
      { infoHash: "abc", sources: [], ...stream },
      [],
      new AbortController().signal,
      true,
      false,
      hint,
      true,
      true,
      selection,
    );
  return { play, playCompleted, calls };
}

const GB = 1024 ** 3;
const packWithoutEpisode: File[] = [
  { idx: 0, name: "Show.S02E01.1080p.mkv", length: 2 * GB },
  { idx: 1, name: "Show.S02E02.1080p.mkv", length: 3 * GB },
  { idx: 2, name: "Show.S02E03.1080p.mkv", length: 2 * GB },
];

test("a season pack without the requested episode fails as episode-unconfirmed", async () => {
  const { play, calls } = engineResolver({ files: packWithoutEpisode });
  const result = await play({}, { season: 2, episode: 5 });
  assert.equal(result.ok, false);
  assert.equal(result.code, "episode-unconfirmed");
  assert.deepEqual(calls.select, []);
  assert.deepEqual(calls.removed, ["ABC"]);
});

test("the remote engine reports an unconfirmed episode without trying the local engine", async () => {
  const { play, calls } = engineResolver({ files: packWithoutEpisode, remote: true });
  const result = await play({}, { season: 2, episode: 5 });
  assert.equal(result.code, "episode-unconfirmed");
  assert.equal(calls.remoteCreate, 1);
  assert.equal(calls.add, 0);
});

test("a hosted torrent URL is not played when the engine cannot confirm the episode", async () => {
  const { play } = engineResolver({ files: packWithoutEpisode });
  const result = await play(
    { url: "https://hosted.strem.io/0123456789abcdef0123456789abcdef01234567/1" },
    { season: 2, episode: 5 },
  );
  assert.equal(result.code, "episode-unconfirmed");
});

test("the file naming the requested episode is selected", async () => {
  const { play, calls } = engineResolver({ files: packWithoutEpisode });
  const result = await play({}, { season: 2, episode: 3 });
  assert.equal(result.ok, true);
  assert.equal(result.data.fileIdx, 2);
  assert.deepEqual(calls.select, [2]);
});

test("the only video plays when it names no other episode", async () => {
  const files = [
    { idx: 0, name: "Show.Episode.Five.mkv", length: GB },
    { idx: 1, name: "Show.nfo", length: 100 },
  ];
  const { play } = engineResolver({ files });
  const result = await play({}, { season: 2, episode: 5 });
  assert.equal(result.ok, true);
  assert.equal(result.data.fileIdx, 0);
});

test("a season-0 special does not make an absolute-numbered engine batch numbered", async () => {
  const files = [
    ...Array.from({ length: 12 }, (_, i) => ({
      idx: i,
      name: `[Grp] Show - ${String(i + 1).padStart(2, "0")}.mkv`,
      length: GB,
    })),
    { idx: 12, name: "Specials/[Grp] Show - S00E01.mkv", length: GB },
  ];
  const { play, calls } = engineResolver({ files });
  const result = await play({ fileIdx: 4 }, { season: 1, episode: 5 });
  assert.equal(result.ok, true);
  assert.equal(result.data.fileIdx, 4);
  assert.deepEqual(calls.select, [4]);
});

test("movies keep the largest video file", async () => {
  const files = [
    { idx: 0, name: "Movie.Sample.mkv", length: 50 * 1024 ** 2 },
    { idx: 1, name: "Movie.2024.1080p.mkv", length: 8 * GB },
    { idx: 2, name: "Movie.Extras.mkv", length: GB },
  ];
  const { play, calls } = engineResolver({ files });
  const result = await play({});
  assert.equal(result.ok, true);
  assert.equal(result.data.fileIdx, 1);
  assert.deepEqual(calls.select, [1]);
});

const twoSeasonPack: File[] = [1, 2].flatMap((season) =>
  [1, 2, 3].map((episode, i) => ({
    idx: (season - 1) * 3 + i,
    name: `Episode 0${episode}.mkv`,
    path: `Show/Season 0${season}/Episode 0${episode}.mkv`,
    length: (season === 1 && episode === 3 ? 4 : 2) * GB,
  })),
);

test("a pack with per-season folders and bare episode names picks the requested season", async () => {
  const { play, calls } = engineResolver({ files: twoSeasonPack });
  const result = await play({}, { season: 2, episode: 3 });
  assert.equal(result.ok, true);
  assert.equal(result.data.fileIdx, 5);
  assert.deepEqual(calls.select, [5]);
});

test("the remote engine also matches the season folder of a file path", async () => {
  const { play } = engineResolver({ files: twoSeasonPack, remote: true });
  const result = await play({}, { season: 2, episode: 2 });
  assert.equal(result.ok, true);
  assert.equal(result.data.fileIdx, 4);
});

test("an addon index into the wrong season folder is corrected", async () => {
  const { play, calls } = engineResolver({ files: twoSeasonPack });
  const result = await play({ fileIdx: 2 }, { season: 2, episode: 3 });
  assert.equal(result.ok, true);
  assert.deepEqual(calls.select, [5]);
});

test("a season absent from the pack folders is unconfirmed", async () => {
  const { play, calls } = engineResolver({ files: twoSeasonPack });
  const result = await play({}, { season: 3, episode: 1 });
  assert.equal(result.code, "episode-unconfirmed");
  assert.deepEqual(calls.select, []);
});

const episodeSelection = (season: number, episode: number) => ({
  mediaKind: "series",
  scope: "episode",
  provenance: "pack",
  expected: { season, episode },
});

const fileSelection = (name?: string) => ({
  mediaKind: "movie",
  scope: "file",
  provenance: "manual",
  file: { infoHash: "abc", ...(name ? { name } : {}) },
});

test("an episode addon index naming another episode selects nothing without an alternate", async () => {
  const files = [
    { idx: 0, name: "Show.S01E05.mkv", length: 2 * GB },
    { idx: 1, name: "Show.S01E06.mkv", length: 2 * GB },
  ];
  const { play, calls } = engineResolver({ files });
  const result = await play({ fileIdx: 0 }, { season: 2, episode: 5 }, episodeSelection(2, 5));
  assert.equal(result.ok, false);
  assert.equal(result.code, "episode-unconfirmed");
  assert.deepEqual(calls.select, []);
});

test("an episode selection without a hint still matches the expected coordinates", async () => {
  const files = [
    { idx: 0, name: "Show.S02E04.mkv", length: 2 * GB },
    { idx: 1, name: "Show.S02E05.mkv", length: 2 * GB },
  ];
  const { play, calls } = engineResolver({ files });
  const result = await play({}, undefined, episodeSelection(2, 5));
  assert.equal(result.ok, true);
  assert.equal(result.data.fileIdx, 1);
  assert.deepEqual(calls.select, [1]);
});

test("file scope selects the exact declared file", async () => {
  const files = [
    { idx: 0, name: "Movie.Part1.mkv", length: GB },
    { idx: 1, name: "Movie.Part2.mkv", length: 2 * GB },
  ];
  const { play, calls } = engineResolver({ files });
  const result = await play({ fileIdx: 0 }, undefined, fileSelection("Movie.Part2.mkv"));
  assert.equal(result.ok, true);
  assert.equal(result.data.fileIdx, 1);
  assert.deepEqual(calls.select, [1]);
});

test("file scope refuses to substitute another file", async () => {
  const files = [
    { idx: 0, name: "Movie.Part1.mkv", length: GB },
    { idx: 1, name: "Movie.Part2.mkv", length: 2 * GB },
  ];
  const { play, calls } = engineResolver({ files });
  const result = await play({ fileIdx: 0 }, undefined, fileSelection("Movie.Part3.mkv"));
  assert.equal(result.ok, false);
  assert.equal(result.code, "exact-file-unavailable");
  assert.deepEqual(calls.select, []);
});

test("file scope rejects a request for another torrent hash", async () => {
  const files = [
    { idx: 0, name: "Movie.Part1.mkv", length: GB },
    { idx: 1, name: "Movie.Part2.mkv", length: 2 * GB },
  ];
  const { play, calls } = engineResolver({ files });
  const result = await play({ fileIdx: 0 }, undefined, {
    mediaKind: "movie",
    scope: "file",
    provenance: "manual",
    file: { infoHash: "another-hash", name: "Movie.Part2.mkv" },
  });
  assert.equal(result.ok, false);
  assert.equal(result.code, "exact-file-unavailable");
  assert.deepEqual(calls.select, []);
});

test("file scope refuses an out-of-range index", async () => {
  const files = [{ idx: 0, name: "Movie.Part1.mkv", length: GB }];
  const { play } = engineResolver({ files });
  const result = await play({ fileIdx: 7 }, undefined, fileSelection());
  assert.equal(result.ok, false);
  assert.equal(result.code, "exact-file-unavailable");
});

test("file scope refuses an in-range index without a declared name", async () => {
  const files = [{ idx: 0, name: "Movie.Part1.mkv", length: GB }];
  const { play } = engineResolver({ files });
  const result = await play({ fileIdx: 0 }, undefined, fileSelection());
  assert.equal(result.ok, false);
  assert.equal(result.code, "exact-file-unavailable");
});

test("a missing addon index still lets an explicit episode match play", async () => {
  const files = [{ idx: 0, name: "Show.S02E05.mkv", length: 2 * GB }];
  const { play, calls } = engineResolver({ files });
  const result = await play({ fileIdx: 5 }, { season: 2, episode: 5 });
  assert.equal(result.ok, true);
  assert.equal(result.data.fileIdx, 0);
  assert.deepEqual(calls.select, [0]);
});

test("a contextual series without request coordinates does not use the stream's release guess", async () => {
  const files = [
    { idx: 0, name: "Show.S02E04.mkv", length: 2 * GB },
    { idx: 1, name: "Show.S02E05.mkv", length: 2 * GB },
  ];
  const { play, calls } = engineResolver({ files });
  const result = await play({ fileIdx: 1, season: 2, episode: 5 }, undefined, {
    mediaKind: "series",
    scope: "episode",
    provenance: "fallback",
  });
  assert.equal(result.ok, false);
  assert.equal(result.code, "episode-unconfirmed");
  assert.deepEqual(calls.select, []);
});

test("a contextual series without request coordinates still plays its only video", async () => {
  const files = [{ idx: 0, name: "Show.S02E05.mkv", length: 2 * GB }];
  const { play, calls } = engineResolver({ files });
  const result = await play({ season: 2, episode: 5 }, undefined, {
    mediaKind: "series",
    scope: "episode",
    provenance: "fallback",
  });
  assert.equal(result.ok, true);
  assert.equal(result.data.fileIdx, 0);
  assert.deepEqual(calls.select, [0]);
});

test("a contextual series without coordinates still fails on multiple videos", async () => {
  const files = [
    { idx: 0, name: "Show.Part.One.mkv", length: 2 * GB },
    { idx: 1, name: "Show.Part.Two.mkv", length: 2 * GB },
  ];
  const { play, calls } = engineResolver({ files });
  const result = await play({}, undefined, {
    mediaKind: "series",
    scope: "episode",
    provenance: "fallback",
  });
  assert.equal(result.ok, false);
  assert.equal(result.code, "episode-unconfirmed");
  assert.deepEqual(calls.select, []);
});

test("an indexed subtitle is not played and the real episode is selected instead", async () => {
  const files = [
    { idx: 0, name: "Show.S02E05.srt", length: 100 },
    { idx: 1, name: "Show.S02E05.mkv", length: 2 * GB },
  ];
  const { play, calls } = engineResolver({ files });
  const result = await play({ fileIdx: 0 }, { season: 2, episode: 5 });
  assert.equal(result.ok, true);
  assert.equal(result.data.fileIdx, 1);
  assert.deepEqual(calls.select, [1]);
});

test("an episode request with only a subtitle candidate fails", async () => {
  const files = [{ idx: 0, name: "Show.S02E05.srt", length: 100 }];
  const { play } = engineResolver({ files });
  const result = await play({ fileIdx: 0 }, { season: 2, episode: 5 });
  assert.equal(result.ok, false);
  assert.equal(result.code, "episode-unconfirmed");
});

test("an unnumbered indexed file inside an episode-named pack fails", async () => {
  const files = [
    { idx: 0, name: "Show.Behind.The.Scenes.mkv", length: 2 * GB },
    { idx: 1, name: "Show.S02E01.mkv", length: 2 * GB },
    { idx: 2, name: "Show.S02E02.mkv", length: 2 * GB },
  ];
  const { play, calls } = engineResolver({ files });
  const result = await play({ fileIdx: 0 }, { season: 2, episode: 5 });
  assert.equal(result.ok, false);
  assert.equal(result.code, "episode-unconfirmed");
  assert.deepEqual(calls.select, []);
});

test("a special naming another episode is refused", async () => {
  const files = [{ idx: 0, name: "Show.S00E04.mkv", length: 2 * GB }];
  const { play } = engineResolver({ files });
  const result = await play({ fileIdx: 0 }, { season: 0, episode: 3 });
  assert.equal(result.ok, false);
  assert.equal(result.code, "episode-unconfirmed");
});

test("selection coordinates win over the stream's release guess when no hint is passed", async () => {
  const files = [
    { idx: 0, name: "Show.S01E01.mkv", length: 2 * GB },
    { idx: 1, name: "Show.S02E05.mkv", length: 2 * GB },
  ];
  const { play, calls } = engineResolver({ files });
  const result = await play(
    { fileIdx: 0, season: 1, episode: 1 },
    undefined,
    episodeSelection(2, 5),
  );
  assert.equal(result.ok, true);
  assert.equal(result.data.fileIdx, 1);
  assert.deepEqual(calls.select, [1]);
});

test("title scope keeps the addon index instead of the largest file", async () => {
  const files = [
    { idx: 0, name: "Movie.Part1.mkv", length: GB },
    { idx: 1, name: "Movie.Main.mkv", length: 8 * GB },
    { idx: 2, name: "Movie.Part2.mkv", length: 2 * GB },
  ];
  const { play, calls } = engineResolver({ files });
  const result = await play({ fileIdx: 2 }, undefined, {
    mediaKind: "movie",
    scope: "title",
    provenance: "addon-index",
  });
  assert.equal(result.ok, true);
  assert.equal(result.data.fileIdx, 2);
  assert.deepEqual(calls.select, [2]);
});

const rangeHintPack: File[] = [
  { idx: 0, name: "Show.S01E01.mkv", path: "Season 1/Show.S01E01.mkv", length: 2 * GB },
  { idx: 1, name: "Show.S01E02.mkv", path: "Season 1/Show.S01E02.mkv", length: 2 * GB },
];

test("the local engine returns the selected file path, not the addon range hint", async () => {
  const { play, calls } = engineResolver({ files: rangeHintPack });
  const result = await play(
    { behaviorHints: { filename: "Show.S01E01-E04.mkv" } },
    { season: 1, episode: 2 },
  );
  assert.equal(result.ok, true);
  assert.equal(result.data.fileIdx, 1);
  assert.deepEqual(calls.select, [1]);
  assert.equal(result.data.filename, "Season 1/Show.S01E02.mkv");
  assert.deepEqual(episodeFile.playbackEpisodeSpan(1, 2, result.data.filename), {
    season: 1,
    episode: 2,
    episodeEnd: 2,
  });
});

test("the remote engine returns the selected file path, not the addon range hint", async () => {
  const { play } = engineResolver({ files: rangeHintPack, remote: true });
  const result = await play(
    { behaviorHints: { filename: "Show.S01E01-E04.mkv" } },
    { season: 1, episode: 2 },
  );
  assert.equal(result.ok, true);
  assert.equal(result.data.fileIdx, 1);
  assert.equal(result.data.filename, "Season 1/Show.S01E02.mkv");
  assert.deepEqual(episodeFile.playbackEpisodeSpan(1, 2, result.data.filename), {
    season: 1,
    episode: 2,
    episodeEnd: 2,
  });
});

test("the local engine reports the selected listing entry as the file identity", async () => {
  const { play } = engineResolver({ files: rangeHintPack });
  const result = await play(
    { behaviorHints: { filename: "Show.S01E01-E04.mkv" } },
    { season: 1, episode: 2 },
  );
  assert.equal(result.ok, true);
  assert.deepEqual(result.data.fileIdentity, {
    infoHash: "abc",
    fileIdx: 1,
    torrentPath: "Season 1/Show.S01E02.mkv",
    name: "Season 1/Show.S01E02.mkv",
    sizeBytes: 2 * GB,
  });
});

test("the remote engine reports the selected listing entry as the file identity", async () => {
  const { play } = engineResolver({ files: rangeHintPack, remote: true });
  const result = await play(
    { behaviorHints: { filename: "Show.S01E01-E04.mkv" } },
    { season: 1, episode: 2 },
  );
  assert.equal(result.ok, true);
  assert.deepEqual(result.data.fileIdentity, {
    infoHash: "abc",
    fileIdx: 1,
    torrentPath: "Season 1/Show.S01E02.mkv",
    name: "Season 1/Show.S01E02.mkv",
    sizeBytes: 2 * GB,
  });
});

test("a multi-episode physical file still covers its whole range", async () => {
  const files: File[] = [
    { idx: 0, name: "Show.S01E01-E04.mkv", path: "Show.S01E01-E04.mkv", length: 8 * GB },
  ];
  const { play } = engineResolver({ files });
  const result = await play({}, { season: 1, episode: 2 });
  assert.equal(result.ok, true);
  assert.equal(result.data.filename, "Show.S01E01-E04.mkv");
  assert.deepEqual(episodeFile.playbackEpisodeSpan(1, 2, result.data.filename), {
    season: 1,
    episode: 1,
    episodeEnd: 4,
  });
});

test("a completed download reports the local file basename, not its display label", async () => {
  const completed = {
    path: "C:\\Downloads\\Show\\Show.S01E02.mkv",
    streamLabel: "Show S01E01-E04 1080p",
    torrentFileIdx: 1,
    totalBytes: 2 * GB,
    receivedBytes: 2 * GB,
  };
  const { playCompleted } = engineResolver({ files: packWithoutEpisode, completed });
  const result = await playCompleted({}, { season: 2, episode: 2 });
  assert.equal(result.ok, true);
  assert.equal(result.via, "local-download");
  assert.equal(result.data.filename, "Show.S01E02.mkv");
  assert.equal(result.data.fileIdentity, undefined);
  assert.deepEqual(episodeFile.playbackEpisodeSpan(2, 2, result.data.filename), {
    season: 2,
    episode: 2,
    episodeEnd: 2,
  });
});

test("a completed download with no path basename falls back to its label", async () => {
  const completed = {
    path: "",
    streamLabel: "Show.S01E02.1080p",
    torrentFileIdx: 1,
    totalBytes: 2 * GB,
    receivedBytes: 2 * GB,
  };
  const { playCompleted } = engineResolver({ files: packWithoutEpisode, completed });
  const result = await playCompleted({}, { season: 2, episode: 2 });
  assert.equal(result.ok, true);
  assert.equal(result.data.filename, "Show.S01E02.1080p");
});

test("a completed download's embedded range label cannot widen coverage", async () => {
  const completed = {
    path: "C:\\Downloads\\Show - S01E02 [Show.S01E01-E04.mkv].mkv",
    streamLabel: "Show S01E01-E04 1080p",
    torrentFileIdx: 1,
    totalBytes: 2 * GB,
    receivedBytes: 2 * GB,
  };
  const { playCompleted } = engineResolver({ files: packWithoutEpisode, completed });
  const result = await playCompleted({}, { season: 1, episode: 2 });
  assert.equal(result.ok, true);
  assert.equal(result.data.filename, "Show - S01E02 [Show.S01E01-E04.mkv].mkv");
  assert.deepEqual(
    episodeFile.playbackEpisodeSpan(
      1,
      2,
      episodeFile.verifiedPlaybackFileName(result.via, result.data.filename),
    ),
    { season: 1, episode: 2, episodeEnd: 2 },
  );
});

test("an engine index absent from the listing plays and names a file that is there", async () => {
  for (const remote of [false, true]) {
    const { play } = engineResolver({ files: packWithoutEpisode, remote });
    const result = await play(
      { fileIdx: 99, behaviorHints: { filename: "Show.S01E01-E04.mkv" } },
      undefined,
      { mediaKind: "movie", scope: "title", provenance: "fallback" },
    );
    assert.equal(result.ok, true, remote ? "remote" : "local");
    const played = packWithoutEpisode.find((file) => file.idx === result.data.fileIdx);
    assert.ok(played, remote ? "remote" : "local");
    assert.equal(result.data.filename, played.name);
    assert.equal(result.data.fileIdentity?.fileIdx, played.idx);
  }
});

test("a movie's index the torrent does not have falls back to its video", async () => {
  const { play, calls } = engineResolver({
    files: [{ idx: 0, name: "Movie.mkv", length: 2 * GB }],
  });
  const result = await play({ fileIdx: 7 }, undefined, { mediaKind: "movie", scope: "title" });
  assert.equal(result.ok, true);
  assert.equal(JSON.stringify(calls.select).includes("7"), false);
});

test("a release year never beats the file that names the episode", async () => {
  const { play } = engineResolver({
    files: [
      { idx: 0, name: "Show.2024.Bonus.mkv", length: GB },
      { idx: 1, name: "Show.S20E24.mkv", length: GB },
    ],
  });
  const result = await play({}, { season: 20, episode: 24 });
  assert.equal(result.ok, true);
  assert.equal(result.data?.fileIdx, 1);
});
