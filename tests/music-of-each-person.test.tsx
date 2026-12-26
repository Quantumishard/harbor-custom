import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { type ReactNode } from "react";
import { openHarbor, said } from "./helpers/harbor-page.tsx";
import { act } from "./helpers/picker-dom.tsx";
import { wholePage } from "./helpers/whole-page.tsx";
import { settle } from "./helpers/window-keys.tsx";
import type { MusicPlaylist, MusicTrack } from "../src/lib/music/types.ts";

/** What the native side of Harbor does: it has one library open, and every command goes into it. */
const libraries = new Map<string | null, { playlists: MusicPlaylist[]; songs: MusicTrack[] }>();
let open: string | null = null;
const library = (name = open) => {
  if (!libraries.has(name)) libraries.set(name, { playlists: [], songs: [] });
  return libraries.get(name)!;
};
/** What is asked with a command that is `slow` is answered once somebody else is there. */
let slow = /^$/;
let made = 0;
let fails = 0;
let engine = { live: false, paused: true };
const waiting: (() => void)[] = [];
const song = (id: string) =>
  ({
    id,
    connectorId: "local",
    title: `Song ${id}`,
    artist: "A band",
    album: "",
    artwork: "",
    durationSeconds: 180,
    durationLabel: "3:00",
  }) as MusicTrack;
const found = song("found");

type Asked = { profile: string | null; name: string; playlistId: string };
type Given = Asked & { track: MusicTrack; tracks: MusicTrack[]; liked: boolean };
const native: Record<string, (given: Given) => unknown> = {
  music_db_init: ({ profile }) => {
    if (fails-- > 0) throw new Error("It is in use");
    fails = 0;
    open = profile;
    return { likedIds: [], likedTracks: library().songs, recents: [], queue: [] };
  },
  music_list_playlists: () => [...library().playlists],
  music_create_playlist: ({ name }) => {
    const playlist = { id: `made-${++made}`, name, tracks: [] } as unknown as MusicPlaylist;
    library().playlists.push(playlist);
    return playlist;
  },
  music_add_tracks_to_playlist: ({ playlistId, tracks }) => {
    const playlist = library().playlists.find(({ id }) => id === playlistId);
    if (!playlist) throw new Error("There is no such playlist");
    return Object.assign(playlist, { tracks });
  },
  music_delete_playlist: ({ playlistId }) => {
    const held = library();
    held.playlists = held.playlists.filter(({ id }) => id !== playlistId);
  },
  music_set_liked: ({ track, liked }) => {
    const held = library();
    held.songs = held.songs.filter(({ id }) => id !== track.id);
    if (liked) held.songs.push(track);
  },
  music_spotify_library_page: () => ({
    tracks: [found],
    playlists: [],
    nextOffset: null,
    skipped: 0,
  }),
  music_search_typed: () => ({ tracks: [found], albums: [], artists: [], playlists: [] }),
  music_engine_state: () => ({
    engine: "stream",
    deck: 0,
    trackId: found.id,
    connectorId: "local",
    positionSeconds: 9,
    durationSeconds: 180,
    ...engine,
  }),
  music_connections: () => [
    {
      id: "local",
      name: "",
      kind: "local",
      status: "connected",
      capabilities: ["play"],
      needs: [],
    },
  ],
  music_source_candidates: () => [
    { connectorId: "local", connectorName: "", health: "healthy", track: found },
  ],
};
const played: string[] = [];
Object.assign(window, {
  __TAURI_INTERNALS__: {
    metadata: { currentWindow: { label: "main" }, currentWebview: { label: "main" } },
    transformCallback: () => 1,
    invoke: async (command: string, given: Given) => {
      if (slow.test(command)) await new Promise<void>((done) => waiting.push(done));
      if (command === "music_play_track") played.push(given.track.id);
      return native[command]?.(given) ?? (/_(rows|albums|artists)$/.test(command) ? [] : null);
    },
  },
});

Object.assign(globalThis, { matchMedia: window.matchMedia });

const { SongIdSave } = await import("@/components/song-id-save");
const { useMusicOfWhoeverIsThere } = await import("@/lib/music/use-music-profile");
const { getMusicState, playMusic } = await import("@/lib/music/player");
const { createMusicPlaylist, listMusicPlaylists } = await import("@/lib/music/library");
const { importSpotifyCollection } = await import("@/lib/music/spotify-library");
const { loadTastePool } = await import("@/lib/music/taste-pool");
const { trackPlaylistsIn, useMusicPlaylistIndex } = await import("@/lib/music/playlist-membership");
const { requestMusicPlaylist } = await import("@/lib/music/navigation");
const { MusicView } = await import("@/views/music");
const { openMusicLibrary } = await import("@/lib/music/whose-library");
const { useProfiles } = await import("@/lib/profiles");
const { useWhoIsThere } = await import("@/lib/who-is-there");

let households = 0;

/** Anna and Ben live together, and Anna is there with `part` of the music. */
async function atAnnas(
  t: TestContext,
  part: ReactNode = null,
  playlists: MusicPlaylist[] = [],
  opensMusic = true,
) {
  households += 1;
  const ids = { anna: `p-anna-${households}`, ben: `p-ben-${households}` };
  libraries.clear();
  library(null).playlists.push(...playlists);
  waiting.length = played.length = 0;
  let profiles!: ReturnType<typeof useProfiles>;
  function House() {
    profiles = useProfiles();
    useMusicOfWhoeverIsThere(opensMusic);
    return part;
  }
  const { unmount } = await openHarbor(wholePage(<House />), () => {
    const person = { avatar: null, color: "#888888", createdAt: 1, kid: null, passwordHash: null };
    const people = (["anna", "ben"] as const).map((name) => ({
      ...person,
      id: ids[name],
      name,
      isPrimary: name === "anna",
      shareStremioWith: null,
    }));
    const settings = JSON.stringify({ profilePromptInterval: "never" });
    localStorage.setItem("harbor.settings", settings);
    localStorage.setItem("harbor.settings.shared", settings);
    localStorage.setItem(
      "harbor.profiles.v1",
      JSON.stringify({ profiles: people, activeId: ids.anna }),
    );
  });
  t.after(async () => {
    slow = /^$/;
    engine = { live: false, paused: true };
    await unmount();
  });
  await settle(600);
  const names = (name: string | null) => library(name).playlists.map((playlist) => playlist.name);
  return {
    ben: ids.ben,
    waits: () => waiting.length,
    choosesBen: async () => {
      await act(() => void profiles.selectProfile(ids.ben));
      await settle(600);
      slow = /^$/;
      await act(() => waiting.splice(0).forEach((answer) => answer()));
      await settle(600);
    },
    /** What each of them has, Anna first. */
    playlists: () => [names(null), names(ids.ben)],
    songs: () => [null, ids.ben].map((name) => library(name).songs.map(({ id }) => id)),
  };
}

test("a playlist that is copied from Spotify does not land at the next person", async (t) => {
  const house = await atAnnas(t);
  slow = /spotify_library_page/;
  let error: unknown = null;
  const copy = importSpotifyCollection({ kind: "liked", name: "Mine" });
  copy.catch((why: unknown) => (error = why));
  await settle();
  assert.equal(house.waits(), 1);
  await house.choosesBen();
  assert.deepEqual(house.playlists(), [[], []]);
  assert.ok(error, "it says so");
});

test("music is chosen for somebody by their own playlists", async (t) => {
  const hers = { id: "hers", name: "Hers", tracks: [] } as unknown as MusicPlaylist;
  const house = await atAnnas(t, null, [hers]);
  const names = async () => (await loadTastePool()).playlists.map(({ name }) => name);
  assert.deepEqual(await names(), ["Hers"]);
  await house.choosesBen();
  assert.deepEqual(await names(), []);
});

test("a song is marked with the playlists of whoever is there", async (t) => {
  const drawn: string[] = [];
  function Holders() {
    const names = trackPlaylistsIn(useMusicPlaylistIndex(), found).map(({ name }) => name);
    drawn.push(`${useWhoIsThere()}: ${names}`);
    return <output>{names}</output>;
  }
  const mark = () => document.querySelector("output")!.textContent;
  const [hers, his] = ["Hers", "His"].map(
    (name) => ({ id: name, name, tracks: [found] }) as unknown as MusicPlaylist,
  );
  const house = await atAnnas(t, <Holders />, [hers!]);
  library(house.ben).playlists.push(his!);
  assert.equal(mark(), "Hers");
  slow = /list_playlists/;
  await house.choosesBen();
  assert.equal(mark(), "His");
  assert.ok(!drawn.some((line) => /p-ben.*Hers/.test(line)), "not while his are read either");
});

test("playlists that come late are not taken for those of the next person", async (t) => {
  const hers = { id: "hers", name: "Hers", tracks: [] } as unknown as MusicPlaylist;
  const house = await atAnnas(t, null, [hers]);
  slow = /list_playlists/;
  const asked = listMusicPlaylists().then(
    (found) => found.length,
    (error: Error) => error.name,
  );
  await settle();
  assert.equal(house.waits(), 1);
  await house.choosesBen();
  assert.equal(await asked, "AnotherListener");
});

test("the music page shows the playlists of whoever is there", async (t) => {
  const hers = { id: "hers", name: "Hers alone", tracks: [found] } as unknown as MusicPlaylist;
  requestMusicPlaylist("hers");
  const house = await atAnnas(t, <MusicView active />, [hers]);
  const shown = () => document.body.textContent!.includes("Hers alone");
  assert.equal(shown(), true);
  await house.choosesBen();
  assert.equal(shown(), false);
});

const a = { title: found.title, artist: found.artist, album: "", artwork: "" };
for (const stays of [true, false])
  test(`a song that was heard is saved for who saves it${stays ? "" : ", never for the next"}`, async (t) => {
    const house = await atAnnas(t, <SongIdSave song={a} compact />);
    slow = /search_typed/;
    await act(() => document.querySelector("button")!.click());
    await settle();
    assert.equal(house.waits(), 1);
    if (!stays) await house.choosesBen();
    else await act(() => waiting.splice(0).forEach((answer) => answer()));
    await settle(600);
    assert.deepEqual(house.songs(), [stays ? [found.id] : [], []]);
    assert.equal(said() !== null, !stays);
  });

test("a song is saved for whoever saves it where nobody has opened the music", async (t) => {
  function Heard() {
    return <SongIdSave key={useProfiles().activeId} song={a} compact />;
  }
  const house = await atAnnas(t, <Heard />, [], false);
  const search = native.music_search_typed;
  t.after(() => (native.music_search_typed = search));
  for (const heard of [found, song("another")]) {
    native.music_search_typed = () => ({ tracks: [heard], albums: [], artists: [], playlists: [] });
    await act(() => document.querySelector("button")!.click());
    await settle(600);
    if (heard === found) await house.choosesBen();
  }
  assert.deepEqual(house.songs(), [[found.id], ["another"]]);
});

test("a song that waits for the library does not start for the next person", async (t) => {
  slow = /db_init/;
  const house = await atAnnas(t);
  void playMusic(found).catch(() => {});
  await settle();
  assert.ok(house.waits() > 0);
  await house.choosesBen();
  assert.deepEqual(played, []);
});

test("a song that is looked up does not start for the next person", async (t) => {
  const house = await atAnnas(t);
  slow = /source_candidates/;
  void playMusic({ ...song("wanted"), connectorId: "catalog" }).catch(() => {});
  await settle(600);
  assert.ok(house.waits() > 0);
  await house.choosesBen();
  assert.deepEqual(played, []);
  assert.equal(getMusicState().current, null);
});

for (const [live, paused] of [
  [false, true],
  [true, true],
  [true, false],
])
  test(`the last song is that of who heard it, ${live} ${paused}`, async (t) => {
    const house = await atAnnas(t);
    await act(() => playMusic(found));
    await settle(600);
    assert.equal(getMusicState().current?.id, found.id);
    engine = { live, paused };
    await house.choosesBen();
    // Only a song that can be heard is there for the next one too, who can stop it.
    assert.equal(getMusicState().current?.id, live && !paused ? found.id : undefined);
  });

test("a library that does not open at first leaves the one before alone", async (t) => {
  const house = await atAnnas(t);
  fails = 1;
  await house.choosesBen();
  assert.equal(fails, 0);
  await createMusicPlaylist("Of Ben");
  assert.deepEqual(house.playlists(), [[], ["Of Ben"]]);
});

test("a song waits for the library while people are chosen one after another", async (t) => {
  const house = await atAnnas(t);
  const opens = () => {
    let done!: () => void;
    const ready = new Promise<void>((open) => (done = open));
    return { ready, done };
  };
  const [first, again] = [opens(), opens()];
  void openMusicLibrary(null, first.ready);
  const made = createMusicPlaylist("Of Anna");
  // Ben, and Anna again.
  void openMusicLibrary("ben", first.ready);
  void openMusicLibrary(null, again.ready);
  first.done();
  await settle();
  assert.deepEqual(house.playlists(), [[], []]);
  again.done();
  await made;
  assert.deepEqual(house.playlists(), [["Of Anna"], []]);
});
