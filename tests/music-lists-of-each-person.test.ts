import "./helpers/picker-dom.tsx";
import assert from "node:assert/strict";
import test from "node:test";

const contexts = await import("../src/lib/music/recent-context.ts");
const pins = await import("../src/lib/music/pinned-playlists.ts");

function open(id: "anna" | "ben") {
  localStorage.setItem(
    "harbor.profiles.v1",
    JSON.stringify({ activeId: id, profiles: [{ id: "anna", isPrimary: true }, { id: "ben" }] }),
  );
}
const song = (id: string) => ({ id, connectorId: "youtube", title: id, artist: id }) as never;
const names = () => contexts.getMusicRecentContexts().map((entry) => entry.name);
const pinned = () => pins.getPinnedMusicPlaylists().map((entry) => entry.name);

test("what one person pinned and played is not shown to the next one", async () => {
  open("anna");
  await pins.hydratePinnedMusicPlaylists();
  pins.pinMusicPlaylist({ id: "a", name: "Anna's", artwork: [] });
  contexts.recordMusicRecentContext({ kind: "playlist", id: "a", name: "Anna's", artwork: [] }, [
    song("one"),
  ]);
  contexts.rememberMusicContextTracks("similar", "mix", [song("one")]);

  open("ben");
  assert.deepEqual([pinned(), names()], [[], []], "at once, before his lists are read");
  assert.equal(contexts.heldMusicContextTracks("similar", "mix"), null);
  assert.equal(contexts.getMusicTrackContext(song("one")), null);
  pins.pinMusicPlaylist({ id: "b", name: "Ben's", artwork: [] });
  contexts.recordMusicRecentContext({ kind: "playlist", id: "b", name: "Ben's", artwork: [] });
  assert.deepEqual([pinned(), names()], [["Ben's"], ["Ben's"]]);

  open("anna");
  await pins.hydratePinnedMusicPlaylists();
  await contexts.hydrateMusicContextTracks();
  assert.deepEqual([pinned(), names()], [["Anna's"], ["Anna's"]]);
  assert.equal(contexts.heldMusicContextTracks("similar", "mix")?.length, 1);
});
