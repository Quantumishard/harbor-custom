import raw from "@/data/christmas-music.json";
import type { MusicTrack } from "@/lib/music/types";

type ChristmasSong = {
  /** iTunes track id. */
  id: number;
  title: string;
  artist: string;
  album: string;
  artwork: string;
  duration: number;
  explicit?: boolean;
};
type ChristmasMusicIndex = { builtAt: string; playlists: { id: string; songs: ChristmasSong[] }[] };

export type ChristmasPlaylist = { id: string; tracks: MusicTrack[] };

/** Harbor's catalog identity, so its source picker resolves the full recording. */
function toTrack(song: ChristmasSong): MusicTrack {
  return {
    id: `itunes:track:${song.id}`,
    connectorId: "catalog",
    sourceId: String(song.id),
    title: song.title,
    artist: song.artist,
    album: song.album,
    artwork: song.artwork,
    durationSeconds: song.duration,
    durationLabel: `${Math.floor(song.duration / 60)}:${String(song.duration % 60).padStart(2, "0")}`,
    explicit: song.explicit,
    mediaKind: "audio",
  };
}

export const CHRISTMAS_PLAYLISTS: readonly ChristmasPlaylist[] = (
  raw as ChristmasMusicIndex
).playlists.map((playlist) => ({ id: playlist.id, tracks: playlist.songs.map(toTrack) }));
