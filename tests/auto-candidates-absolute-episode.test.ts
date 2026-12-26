import assert from "node:assert/strict";
import test from "node:test";
import * as episodeSpan from "../src/lib/episode-span.ts";
import { absoluteNumberInVideos } from "../src/lib/episode-absolute.ts";
import { hookHarness } from "./helpers/hook-harness.ts";

const videos = [
  [0, 2],
  [1, 58],
  [2, 78],
].flatMap(([season, count]) => Array.from({ length: count }, () => ({ season })));

type Row = { url: string; season: number | null; episode: number | null };

function candidates(rows: Row[], absoluteEpisode: number | null) {
  const hook = hookHarness("src/views/play-picker/use-auto-candidates.ts", "useAutoCandidates", {
    "@/lib/dead-streams": { isStreamDead: () => false },
    "@/lib/torrent/stremio-stream": { engineP2pEligible: () => false },
    "@/lib/playback-history": {
      findPreferredSourceMatch: () => null,
      findRememberedSourceMatch: () => null,
    },
    "@/lib/together/source-match": { buildMatchScores: () => new Map() },
    "@/lib/together/host-stream": { hostSourceStream: () => null },
    "./picker-utils": {
      hasInstantMarker: () => false,
      isWatchHub: () => false,
      needsDownload: () => false,
      streamMatchesLangs: () => true,
    },
    "@/lib/streams/trust": { titleTokensPresent: () => true },
    "@/lib/episode-span": episodeSpan,
  });
  const out = hook.render({
    filteredPicker: { all: rows, allRaw: rows, primary: null },
    previousPlayback: null,
    sourceEntry: null,
    isCached: () => true,
    addons: [],
    hasStrongAddon: false,
    isTorrentioStream: () => false,
    preferredLangs: [],
    season: 2,
    episode: 75,
    absoluteEpisode,
    expectedTitle: "Hunter x Hunter",
  });
  hook.unmount();
  return (out as Row[]).map((row) => row.url);
}

test("the show-wide number counts earlier seasons and leaves out specials", () => {
  assert.equal(absoluteNumberInVideos(videos, 2, 75), 133);
  assert.equal(absoluteNumberInVideos(videos, 1, 4), 4);
  assert.equal(absoluteNumberInVideos(videos, 0, 1), null);
  assert.equal(absoluteNumberInVideos(undefined, 2, 75), null);
  assert.equal(absoluteNumberInVideos(videos, 2, null), null);
});

test("a file numbered across the show starts, and other episodes still don't", () => {
  const rows: Row[] = [
    { url: "wrong-episode", season: null, episode: 132 },
    { url: "wrong-season", season: 1, episode: 133 },
    { url: "absolute", season: null, episode: 133 },
    { url: "scoped", season: 2, episode: 75 },
  ];
  assert.deepEqual(candidates(rows, 133).sort(), ["absolute", "scoped"]);
  assert.deepEqual(candidates(rows, null), ["scoped"]);
});
