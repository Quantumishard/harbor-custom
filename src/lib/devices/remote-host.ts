import { getPlaybackPosition } from "@/lib/player/playback-clock";
import {
  buildRemoteSnapshotInner,
  dispatchRemoteCommand,
  setRemoteCastDevices,
  setRemoteCastDiscovering,
} from "../remote/session";
import {
  buildRemoteMangaState,
  dispatchMangaCommand,
  isMangaCommand,
  releaseMangaDevice,
} from "../remote/manga-session";
import { buildRemoteMusicState, dispatchMusicCommand } from "../remote/music-session";
import { isChapterScopedCommand } from "../remote/manga-devices";
import { validRemotePlayback } from "../remote/phone-playback";
import type { RemoteCommand } from "../remote/protocol";
import { discoverCastDevices } from "@/lib/cast";

export const releaseRemote = releaseMangaDevice;
export async function controlRemote(client: number, body: unknown) {
  if (body === "release") {
    releaseRemote(client);
    return true;
  }
  if (body === null) {
    // Paired apps browse their own library. Do not send the legacy web
    // shell's provider credentials, profiles or library on each clock tick.
    const snapshot = buildRemoteSnapshotInner(getPlaybackPosition());
    snapshot.profiles = [];
    snapshot.profile = null;
    snapshot.manga = buildRemoteMangaState();
    snapshot.music = snapshot.manga ? buildRemoteMusicState() : null;
    return snapshot;
  }
  const cmd = body as RemoteCommand;
  if (!cmd || typeof cmd.action !== "string") throw Error("command");
  if (cmd.action === "castDiscover") {
    setRemoteCastDiscovering(true);
    try {
      setRemoteCastDevices(await discoverCastDevices());
    } finally {
      setRemoteCastDiscovering(false);
    }
  } else if (isMangaCommand(cmd.action)) {
    if (isChapterScopedCommand(cmd) && typeof cmd.scope !== "string") throw Error("scope");
    await dispatchMangaCommand(cmd, client);
  } else if (cmd.action.startsWith("music")) {
    if (buildRemoteMangaState()) await dispatchMusicCommand(cmd);
  } else {
    if (cmd.action === "libraryAction" || cmd.action === "setProfile") throw Error("denied");
    if (
      (cmd.action === "openMeta" || cmd.action === "playMeta") &&
      (typeof cmd.metaId !== "string" ||
        !cmd.metaId.trim() ||
        typeof cmd.metaType !== "string" ||
        (cmd.name != null && typeof cmd.name !== "string") ||
        (cmd.poster != null && typeof cmd.poster !== "string") ||
        !/^(movie|series|anime)$/.test(cmd.metaType) ||
        /^(?:local|magnet|file|content|https?|iptv|download|torrent):/i.test(cmd.metaId))
    )
      throw Error("media");
    if (cmd.action === "playMeta" && !validRemotePlayback(cmd)) throw Error("playback");
    // A recipient must play locally even when both apps selected each other.
    if (cmd.action === "playMeta")
      window.dispatchEvent(new CustomEvent("harbor:paired-remote", { detail: "" }));
    await dispatchRemoteCommand(cmd);
  }
  return true;
}
