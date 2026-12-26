import assert from "node:assert/strict";
import test from "node:test";
import {
  playlistAutoplayEligible,
  playlistAutoplayPreviewEligible,
  PLAYLIST_AUTOPLAY_BATCH_SIZE,
  playlistSeeds,
  getPlaylistAutoplayPreview,
  publishPlaylistAutoplayPreview,
  reorderPlaylistRecommendations,
} from "../src/lib/music/playlist-autoplay";
import { RecommendationContinuation } from "../src/lib/music/recommendation-continuation";
import type { MusicTrack } from "../src/lib/music/types";
import type { MusicPlaybackOrigin } from "../src/lib/music/playback-origin";
const playlist: MusicPlaybackOrigin = { kind: "playlist", id: "p", name: "P" };
const song = (id: string): MusicTrack => ({
  id,
  title: id,
  artist: "Artist",
  connectorId: "local",
  artwork: "",
  durationSeconds: 180,
  durationLabel: "3:00",
});
test("playlist autoplay respects repeat and explicit setting, and waits for Spotify pages", () => {
  assert.equal(playlistAutoplayEligible(playlist, "off", true), true);
  for (const repeat of ["all", "one"])
    assert.equal(playlistAutoplayEligible(playlist, repeat, true), false);
  assert.equal(playlistAutoplayEligible(playlist, "off", false), false);
  assert.equal(playlistAutoplayEligible(null, "off", true), false);
  assert.equal(
    playlistAutoplayEligible(
      { kind: "spotify", id: "p", name: "P", collection: "playlist", nextOffset: 50 },
      "off",
      true,
    ),
    false,
  );
  assert.equal(
    playlistAutoplayEligible(
      { kind: "spotify", id: "p", name: "P", collection: "playlist", nextOffset: null },
      "off",
      true,
    ),
    true,
  );
});
test("reordering prepared recommendations preserves membership and ignores stale targets", () => {
  const tracks = [song("a"), song("b"), song("c")];
  const moved = reorderPlaylistRecommendations(tracks, "local:a", "local:c");
  assert.deepEqual(
    moved.map((track) => track.id),
    ["b", "c", "a"],
  );
  assert.deepEqual(
    tracks.map((track) => track.id),
    ["a", "b", "c"],
  );
  assert.deepEqual(reorderPlaylistRecommendations(moved, "local:a", "local:b"), tracks);
  assert.equal(reorderPlaylistRecommendations(tracks, "local:a", "local:missing"), tracks);
  assert.equal(reorderPlaylistRecommendations(tracks, "local:a", "local:a"), tracks);
});

test("playlist seeds keep multiple distinct audio tracks and exclude music videos", () => {
  const a = song("a"),
    b = song("b");
  assert.deepEqual(playlistSeeds([a, b, { ...a }, { ...song("c"), mediaKind: "video" }]), [a, b]);
});
test("a pending recommendation batch cannot append after repeat turns on or the end is superseded", async () => {
  for (const reason of ["repeat", "new intent"]) {
    const a = song("a"),
      b = song("b");
    let enabled = true,
      atEnd = true,
      queue = [a];
    let finish!: (tracks: MusicTrack[]) => void;
    const pending = new Promise<MusicTrack[]>((resolve) => {
      finish = resolve;
    });
    const c = new RecommendationContinuation({
      snapshot: () => ({ current: a, queue, phase: "paused", enabled }),
      remaining: () => 0,
      recommendations: () => pending,
      filter: (t) => t,
      canApply: () => atEnd,
      apply: (next) => {
        queue = next;
      },
    });
    const request = c.request(true)!;
    await Promise.resolve();
    if (reason === "repeat") enabled = false;
    else atEnd = false;
    finish([b]);
    assert.equal(await request, false);
    assert.deepEqual(queue, [a]);
  }
});

test("preview matches the batch ultimately appended at EOF, without mutating the original queue", async () => {
  const a = song("a"),
    b = song("b"),
    c = song("c");
  let queue = [a],
    atEnd = false;
  const controller = new RecommendationContinuation({
    snapshot: () => ({ current: a, queue, phase: "playing", enabled: true }),
    remaining: () => 0,
    recommendations: async () => [a, b, b, c],
    filter: (tracks) => tracks.filter((t) => t.id !== "c"),
    canApply: () => atEnd,
    apply: (next) => {
      queue = next;
    },
  });
  const tracks = controller.preview([a, b, b, c]);
  assert.deepEqual(tracks, [b]);
  assert.deepEqual(queue, [a]);
  publishPlaylistAutoplayPreview({ status: "ready", tracks });
  assert.deepEqual(getPlaylistAutoplayPreview().tracks, [b]);
  atEnd = true;
  assert.equal(await controller.request(true), true);
  assert.deepEqual(queue, [a, b]);
  publishPlaylistAutoplayPreview();
  assert.equal(getPlaylistAutoplayPreview().status, "idle");
});

test("preview starts for paginated playlists without allowing premature automatic continuation", () => {
  const origin: MusicPlaybackOrigin = {
    kind: "spotify",
    id: "p",
    name: "P",
    collection: "playlist",
    nextOffset: 50,
  };
  assert.equal(playlistAutoplayPreviewEligible(origin, "off", true), true);
  assert.equal(playlistAutoplayEligible(origin, "off", true), false);
  assert.equal(playlistAutoplayPreviewEligible(origin, "all", true), false);
  assert.equal(playlistAutoplayPreviewEligible(origin, "off", false), false);
});

test("playlist preview supports fifty unique recommendations without inserting them early", async () => {
  const a = song("a"),
    b = song("b");
  let queue = [a, b],
    current = a,
    atEnd = false;
  const candidates = Array.from({ length: 65 }, (_, i) => song("rec-" + i));
  const controller = new RecommendationContinuation({
    snapshot: () => ({ current, queue, phase: "playing", enabled: true }),
    remaining: () => (atEnd ? 0 : 1),
    recommendations: async () => candidates,
    filter: (tracks) => tracks,
    batchSize: PLAYLIST_AUTOPLAY_BATCH_SIZE,
    canApply: () => atEnd,
    apply: (next) => {
      queue = next;
    },
  });
  assert.equal(controller.preview([a, b, ...candidates]).length, 50);
  assert.deepEqual(queue, [a, b]);
  current = b;
  atEnd = true;
  assert.equal(await controller.request(true), true);
  assert.equal(queue.length, 52);
  assert.equal(controller.preview(candidates).length, 15);
});
