import {
  getMusicState,
  toggleMusicPlayback,
  nextMusic,
  previousMusic,
  seekMusic,
  setMusicVolume,
  playQueuedMusic,
} from "@/lib/music/player";
import { musicVolumeCeiling } from "@/lib/music/audio-settings";
import type { RemoteCommand, RemoteMusicState } from "./protocol";
import type { MusicTrack } from "@/lib/music/types";

const publicTrack = (track: MusicTrack) => ({
  id: track.id,
  title: track.title,
  artist: track.artist,
  artwork:
    /^https?:\/\//i.test(track.artwork) && !track.artwork.includes(".localhost")
      ? track.artwork
      : "",
});

export function buildRemoteMusicState(): RemoteMusicState | null {
  const s = getMusicState();
  if (!s.current) return null;
  const start = Math.max(0, s.queueIndex - 10);
  return {
    ...publicTrack(s.current),
    phase: s.phase,
    positionSec: s.currentTime,
    durationSec: s.duration || s.current.durationSeconds,
    volume: s.volume,
    maxVolume: musicVolumeCeiling(s.current.connectorId),
    queueIndex: s.queueIndex,
    queue: s.queue
      .slice(start, start + 50)
      .map((track, i) => ({ ...publicTrack(track), index: start + i })),
  };
}

export async function dispatchMusicCommand(command: RemoteCommand) {
  const state = getMusicState();
  if (!state.current) return;
  switch (command.action) {
    case "musicToggle":
      toggleMusicPlayback();
      return;
    case "musicNext":
      nextMusic();
      return;
    case "musicPrevious":
      previousMusic();
      return;
    case "musicSeek":
      if (Number.isFinite(command.positionSec))
        seekMusic(Math.max(0, Math.min(state.duration, command.positionSec)));
      return;
    case "musicVolume":
      if (Number.isFinite(command.volume)) setMusicVolume(command.volume);
      return;
    case "musicQueuePlay": {
      const track = state.queue[command.index];
      if (track?.id === command.id) await playQueuedMusic(track, state.queue);
      return;
    }
  }
}
