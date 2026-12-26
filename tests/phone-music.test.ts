import assert from "node:assert/strict";
import test from "node:test";
import { spotifyEmbed } from "../src/lib/music/phone-sources.ts";

test("Spotify embeds only forward the media id", () => {
  const id = "1234567890123456789012";
  assert.equal(
    spotifyEmbed("https://open.spotify.com/intl-de/track/" + id + "?si=ignored"),
    "https://open.spotify.com/embed/track/" + id,
  );
});
test("Spotify embeds reject other origins and malformed media ids", () => {
  for (const input of [
    "https://open.spotify.com.example.com/track/1234567890123456789012",
    "http://open.spotify.com/track/1234567890123456789012",
    "https://open.spotify.com/track/tooshort",
    "https://music.youtube.com/watch?v=abcdefghijk",
    "javascript:alert(1)",
  ]) {
    assert.equal(spotifyEmbed(input), null);
  }
});
