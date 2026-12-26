import assert from "node:assert/strict";
import { test } from "node:test";
import { CHRISTMAS_PLAYLISTS } from "../src/lib/christmas-music.ts";
import en from "../src/lib/i18n/locales/en/christmas.ts";

const texts: Record<string, string> = en;

test("every Christmas playlist is filled with catalog tracks the source picker can resolve", () => {
  assert.ok(CHRISTMAS_PLAYLISTS.length >= 3);
  const seen = new Set<string>();
  for (const playlist of CHRISTMAS_PLAYLISTS) {
    assert.ok(playlist.tracks.length >= 15, playlist.id);
    for (const track of playlist.tracks) {
      const label = `${playlist.id}: ${track.title}`;
      assert.match(track.id, /^itunes:track:\d+$/, label);
      assert.equal(track.id, `itunes:track:${track.sourceId}`, label);
      assert.equal(track.connectorId, "catalog", label);
      assert.ok(track.title.trim() && track.artist.trim() && track.album?.trim(), label);
      assert.match(
        track.artwork,
        /^https:\/\/is\d-ssl\.mzstatic\.com\/image\/thumb\/.+\/400x400bb\.jpg$/,
        label,
      );
      assert.ok(track.durationSeconds >= 60 && track.durationSeconds < 600, label);
      // Minutes and seconds, the seconds always in two digits.
      assert.match(track.durationLabel, /^\d:\d\d$/, label);
      const [minutes, seconds] = track.durationLabel.split(":").map(Number);
      assert.equal(minutes * 60 + seconds, track.durationSeconds, label);
      assert.equal(seen.has(track.id), false, `${label} is listed twice`);
      seen.add(track.id);
    }
  }
});

test("the lengths cover songs whose seconds need a leading zero", () => {
  const seconds = CHRISTMAS_PLAYLISTS.flatMap((playlist) => playlist.tracks).map(
    (track) => track.durationSeconds % 60,
  );
  assert.ok(seconds.some((value) => value < 10));
  assert.ok(seconds.some((value) => value >= 10));
});

test("every Christmas playlist has its title and description", () => {
  for (const playlist of CHRISTMAS_PLAYLISTS) {
    assert.ok(texts[`christmas.playlist.${playlist.id}.title`], playlist.id);
    assert.ok(texts[`christmas.playlist.${playlist.id}.description`], playlist.id);
  }
});
