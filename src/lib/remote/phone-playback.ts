import type { Meta } from "../cinemeta";
import { playbackTransportFingerprint } from "../player/playback-history-source";
import type { RemotePlayback, RemoteStream } from "./protocol";
import type { PlayEpisode, PlayerSrc, PlayerStreamRef } from "../view";

type Send = (
  meta: Meta,
  episode: PlayEpisode | undefined,
  resume: boolean,
  stream?: RemoteStream,
  positionMs?: number,
) => void;

const hash = /^[a-f0-9]{40}$/i;
const digest = /^[a-f0-9]{64}$/;
const index = (n: unknown) => typeof n === "number" && Number.isSafeInteger(n) && n >= 0;

// Addon-provided labels can themselves contain signed URLs. Compare fingerprints
// of the history fields so no provider-controlled text crosses the link.
export function remoteStream(ref: PlayerStreamRef): RemoteStream | undefined {
  const stream: RemoteStream = {};
  if (ref.addonId && /^[a-z0-9._-]{1,256}$/i.test(ref.addonId))
    stream.addon = playbackTransportFingerprint(ref.addonId);
  if (ref.parsedTitle)
    stream.release = playbackTransportFingerprint(
      JSON.stringify([ref.parsedTitle, ref.resolution, ref.source]),
    );
  if (typeof ref.infoHash === "string" && hash.test(ref.infoHash))
    stream.infoHash = ref.infoHash.toLowerCase();
  if (!stream.infoHash && !(stream.addon && stream.release)) return;
  if (ref.fileIdx != null && index(ref.fileIdx)) stream.fileIdx = ref.fileIdx;
  if (ref.size && index(ref.size)) stream.size = ref.size;
  return stream;
}

export function validRemotePlayback({
  resume,
  stream,
  positionMs,
  season,
  episode,
}: RemotePlayback & { season?: number; episode?: number }): boolean {
  if ((season !== undefined || episode !== undefined) && (!index(season) || !index(episode)))
    return false;
  if (positionMs !== undefined && !index(positionMs)) return false;
  if (resume !== undefined && typeof resume !== "boolean") return false;
  if (stream === undefined) return true;
  if (!stream || typeof stream !== "object" || Object.getPrototypeOf(stream) !== Object.prototype)
    return false;
  for (const [key, value] of Object.entries(stream)) {
    if (key === "addon" || key === "release" || key === "infoHash") {
      if (typeof value !== "string" || !(key === "infoHash" ? hash : digest).test(value))
        return false;
    } else if (key === "fileIdx" || key === "size") {
      if (!index(value) || (key === "size" && !value)) return false;
    } else return false;
  }
  return !!stream.infoHash || !!(stream.addon && stream.release);
}

/** Start where the sending device asked, over the point saved on this one. */
export function startAsRequested(src: PlayerSrc, remote?: RemotePlayback): PlayerSrc {
  if (remote?.resume === false) return { ...src, resume: false, startFromZero: true };
  return remote?.positionMs ? { ...src, resume: true, startPositionMs: remote.positionMs } : src;
}

let destination: Send | null = null;

export function bindPhonePlayback(send: Send) {
  destination = send;
  return () => {
    if (destination === send) destination = null;
  };
}

// The host resolves its own streams. Device files and stream credentials stay local.
export function sendPhonePlayback(
  meta: Meta,
  episode?: PlayEpisode,
  resume = true,
  ref?: PlayerStreamRef,
  startMs?: number,
) {
  if (
    !destination ||
    !meta.id ||
    !["movie", "series", "anime"].includes(meta.type) ||
    /^(?:local|magnet|file|content|https?|iptv|download|torrent):/i.test(meta.id)
  )
    return false;
  const stream = ref && remoteStream(ref);
  const positionMs = resume && startMs && startMs > 0 ? Math.round(startMs) : undefined;
  if (stream || positionMs) destination(meta, episode, resume, stream, positionMs);
  else destination(meta, episode, resume);
  return true;
}
