import assert from "node:assert/strict";
import test from "node:test";
import {
  parseSeekrVtt,
  seekrQueryFor,
  seekrStart,
  seekrStop,
  seekrTileFromCues,
  seekrTilesNear,
  type SeekrCue,
} from "../src/lib/seekr.ts";

const VTT = `WEBVTT

00:00:00.000 --> 00:00:10.000
https://sprites.seekr.tv/603/8280000/sheet_001.jpg?sig=1#xywh=0,0,320,180

00:00:10.000 --> 00:00:20.000
https://sprites.seekr.tv/603/8280000/sheet_001.jpg?sig=1#xywh=320,0,320,180

00:00:20.000 --> 00:00:30.000
sheet_002.jpg?sig=1#xywh=0,0,320,180
`;

test("Seekr VTT parses timed sprite tiles and resolves relative sheets", () => {
  const cues = parseSeekrVtt(VTT, "https://sprites.seekr.tv/603/8280000/thumbnails.vtt?sig=1");
  assert.equal(cues.length, 3);
  assert.deepEqual(cues[1].tile, {
    url: "https://sprites.seekr.tv/603/8280000/sheet_001.jpg?sig=1",
    x: 320,
    y: 0,
    w: 320,
    h: 180,
  });
  assert.equal(cues[2].tile.url, "https://sprites.seekr.tv/603/8280000/sheet_002.jpg?sig=1");
});

test("Seekr tile lookup applies the source scale", () => {
  const cues: SeekrCue[] = [
    {
      start: 0,
      end: 10,
      tile: { url: "a.jpg", x: 0, y: 0, w: 320, h: 180 },
    },
    {
      start: 10,
      end: 20,
      tile: { url: "b.jpg", x: 320, y: 0, w: 320, h: 180 },
    },
  ];
  assert.equal(seekrTileFromCues(cues, 1, 5)?.url, "a.jpg");
  assert.equal(seekrTileFromCues(cues, 1, 15)?.url, "b.jpg");
  // Client duration is twice the sprite source, so 15s maps to 7.5s.
  assert.equal(seekrTileFromCues(cues, 2, 15)?.url, "a.jpg");
  assert.equal(seekrTileFromCues(cues, 1, 25)?.url, "b.jpg");
});

test("Seekr lookup uses movie and episode identifiers", () => {
  assert.equal(
    seekrQueryFor({ apiKey: "k", metaId: "tmdb:movie:603", durationSec: 120 }),
    "duration_ms=120000&tmdb_id=603",
  );
  assert.equal(
    seekrQueryFor({ apiKey: "k", metaId: "tt0133093", durationSec: 120 }),
    "duration_ms=120000&imdb_id=tt0133093",
  );
  assert.equal(
    seekrQueryFor({
      apiKey: "k",
      metaId: "tt0944947",
      episode: { season: 1, episode: 2 },
      durationSec: 60,
    }),
    "duration_ms=60000&show_imdb_id=tt0944947&season=1&episode=2",
  );
  assert.equal(
    seekrQueryFor({
      apiKey: "k",
      metaId: "tmdb:tv:1399",
      type: "series",
      episode: { season: 1, episode: 1 },
      durationSec: 60,
    }),
    "duration_ms=60000&show_tmdb_id=1399&season=1&episode=1",
  );
  assert.equal(
    seekrQueryFor({ apiKey: "k", metaId: "tmdb:tv:1399", type: "series", durationSec: 60 }),
    null,
  );
  assert.equal(seekrQueryFor({ apiKey: "k", metaId: "kitsu:1", durationSec: 60 }), null);
});

test("Seekr uses the verified provider coordinates for Tanya the Evil S2E8", () => {
  assert.equal(
    seekrQueryFor({
      apiKey: "k",
      metaId: "kitsu:44778",
      imdbId: "tt6455986",
      imdbIdVerified: true,
      type: "series",
      episode: {
        season: 1,
        episode: 8,
        kitsuStreamId: "kitsu:44778:8",
        sourceMetaId: "kitsu:44778",
        imdbId: "tt6455986",
        imdbSeason: 2,
        imdbEpisode: 8,
      },
      durationSec: 1420.054,
    }),
    "duration_ms=1420054&show_imdb_id=tt6455986&season=2&episode=8",
  );
});

test("Seekr skips native anime episodes without a verified IMDb episode candidate", () => {
  const playback = {
    apiKey: "k",
    metaId: "kitsu:44778",
    imdbId: "tt6455986",
    type: "series",
    durationSec: 1420,
  };
  assert.equal(
    seekrQueryFor({ ...playback, imdbIdVerified: true, episode: { season: 1, episode: 8 } }),
    null,
  );
  assert.equal(
    seekrQueryFor({
      ...playback,
      episode: { season: 1, episode: 8, imdbSeason: 2, imdbEpisode: 8 },
    }),
    null,
  );
});

test("Seekr does not use the base show alias for an excluded split-franchise episode", () => {
  assert.equal(
    seekrQueryFor({
      apiKey: "k",
      metaId: "tt0434665",
      imdbIdVerified: true,
      type: "series",
      episode: {
        season: 4,
        episode: 9,
        kitsuStreamId: "kitsu:49444:9",
        sourceMetaId: "kitsu:49444",
        imdbId: "tt0434665",
        imdbSeason: 17,
        imdbEpisode: 49,
      },
      durationSec: 1420,
    }),
    null,
  );
});

const cueStamp = (seconds: number) => {
  const minutes = String(Math.floor(seconds / 60)).padStart(2, "0");
  const rest = String(seconds % 60).padStart(2, "0");
  return `00:${minutes}:${rest}.000`;
};

/** Loads one 10s cue per start time through the real lookup path. */
async function activateSeekr(cueStarts: number[]): Promise<() => void> {
  const vtt = ["WEBVTT", ""];
  for (const start of cueStarts) {
    vtt.push(
      `${cueStamp(start)} --> ${cueStamp(start + 10)}`,
      `https://sprites.test/cue-${start}.jpg#xywh=0,0,320,180`,
      "",
    );
  }
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL) =>
    String(input).includes("/sprites?")
      ? new Response(JSON.stringify({ vtt_url: "https://sprites.test/thumbnails.vtt", scale: 1 }))
      : new Response(vtt.join("\n"))) as typeof fetch;
  await seekrStart({ apiKey: "k", metaId: "tmdb:movie:603", durationSec: 600 });
  return () => {
    seekrStop();
    globalThis.fetch = originalFetch;
  };
}

test("seekrTilesNear centres on the target and reports its place in the window", async () => {
  const restore = await activateSeekr(Array.from({ length: 60 }, (_, index) => index * 10));
  try {
    const middle = seekrTilesNear(185, 20);
    assert.equal(middle.tiles.length, 20);
    assert.equal(middle.index, 10);
    assert.equal(middle.tiles[middle.index].url, "https://sprites.test/cue-180.jpg");
    assert.equal(middle.tiles[0].url, "https://sprites.test/cue-80.jpg");

    const head = seekrTilesNear(5, 20);
    assert.equal(head.index, 0);
    assert.equal(head.tiles[0].url, "https://sprites.test/cue-0.jpg");

    const tail = seekrTilesNear(595, 20);
    assert.equal(tail.index, 19);
    assert.equal(tail.tiles[19].url, "https://sprites.test/cue-590.jpg");

    const skip = seekrTilesNear(185, 20, true);
    assert.equal(skip.index, 10);
    assert.equal(skip.tiles[skip.index].url, "https://sprites.test/cue-180.jpg");
    assert.equal(skip.tiles[0].url, "https://sprites.test/cue-80.jpg");
  } finally {
    restore();
  }
});

test("seekrTilesNear starts on the nearest cue when the time falls in a gap", async () => {
  // Cues run 0-20 and 100-120, leaving the gap the test hovers into.
  const restore = await activateSeekr([0, 10, 100, 110]);
  try {
    const early = seekrTilesNear(25, 4);
    assert.equal(early.tiles[early.index].url, "https://sprites.test/cue-10.jpg");
    const late = seekrTilesNear(95, 4);
    assert.equal(late.tiles[late.index].url, "https://sprites.test/cue-100.jpg");
    // An exact tie picks the following cue, matching the thumbnail cache.
    const tie = seekrTilesNear(60, 4);
    assert.equal(tie.tiles[tie.index].url, "https://sprites.test/cue-100.jpg");
  } finally {
    restore();
  }
});
