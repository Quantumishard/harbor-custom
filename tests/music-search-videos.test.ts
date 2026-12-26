import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { musicVideoRecommendationSeed } from "../src/lib/music/video-queue";
import { adoptRequestedIdentity } from "../src/lib/music/queue-source";
import type { MusicTrack } from "../src/lib/music/types";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const panel = read("../src/views/music/music-search-panel.tsx");
const song: MusicTrack = {
  id: "one",
  title: "Example",
  artist: "Artist",
  artwork: "",
  durationSeconds: 180,
  durationLabel: "3:00",
  connectorId: "youtube",
  mediaKind: "video",
};

test("ordinary videos seed radio; long form and interviews keep discovery queues", () => {
  assert.equal(musicVideoRecommendationSeed(song), true);
  assert.equal(musicVideoRecommendationSeed({ ...song, durationSeconds: 3600 }), false);
  assert.equal(musicVideoRecommendationSeed({ ...song, title: "Artist interview" }), false);
});

test("video intent survives audio source resolution for a generated queue", () => {
  const original = { ...song, connectorId: "catalog", videoSearch: true };
  const resolved = adoptRequestedIdentity(
    { ...song, mediaKind: "audio", id: "resolved" },
    original,
  );
  assert.equal(resolved.mediaKind, "video");
  assert.equal(resolved.videoSearch, true);
  assert.equal(resolved.collectionOrigin?.id, original.id);
});

test("general music search uses the same term, separate video loading and direct video selections", () => {
  assert.match(panel, /variant === "search" && !!query.trim\(\)/);
  assert.match(panel, /searchMusicVideoPage\(query, false, null, videoRetry > 0\)/);
  assert.match(panel, /generation === videoGeneration.current/);
  assert.match(panel, /category === "videos"/);
  assert.match(panel, /onOpenItem\(item, \[item\]\)/);
  assert.match(panel, /appendMusicVideos\(previous.tracks, page.tracks\)/);
  for (const lang of [
    "ar",
    "de",
    "en",
    "es",
    "fr",
    "hi",
    "id",
    "it",
    "ja",
    "ko",
    "pl",
    "pt",
    "ru",
    "tr",
    "vi",
    "zh",
  ]) {
    assert.match(
      read(`../src/lib/i18n/locales/${lang}/music-videos.ts`),
      /"music.videos.title":\s*"[^"]+"/,
    );
  }
});
