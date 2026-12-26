import { invoke, type InvokeArgs } from "@tauri-apps/api/core";
import { activeProfileId } from "@/lib/active-profile-id";
import { ANDROID_MPV_STATE, androidCommand, type AndroidState } from "@/lib/player/android-mpv";
import type { MusicTrack } from "./types";

/** Previous and next from the notification, lock screen, headset or car. */
export const ANDROID_MUSIC_CONTROL = "harbor:music-control";

let session = "";
let loaded = false;
export function listenAndroidMusic(
  emit: (payload: { event: string; [key: string]: unknown }) => void,
) {
  window.addEventListener(ANDROID_MPV_STATE, (event) => {
    const state = (event as CustomEvent<AndroidState>).detail;
    if (!session || state.session !== session) return;
    if (state.status === "ended" || state.status === "error") {
      session = "";
      emit({ event: "end-file", reason: state.status === "ended" ? "eof" : "error" });
      return;
    }
    if (!state.firstFrameReady) return;
    const property = (name: string, data: unknown) =>
      emit({ event: "property-change", name, data });
    property("pause", state.status === "paused");
    if (!loaded) {
      loaded = true;
      emit({ event: "file-loaded" });
    }
    property("duration", state.durationSec);
    property("time-pos", state.positionSec);
    if (state.volume !== undefined) property("volume", state.volume * 100);
  });
}

type SavedLibrary = { likedTracks?: MusicTrack[]; recents?: MusicTrack[]; queue?: MusicTrack[] };
type Migration = {
  likedIds: string[] | null;
  recents: MusicTrack[] | null;
  queue: MusicTrack[] | null;
};

/** Earlier phone versions kept the library in the page. Hand it to the database once. */
async function openLibrary<T>(args: Record<string, unknown>): Promise<T> {
  const key = "harbor.android.music." + activeProfileId();
  let saved: SavedLibrary | null = null;
  try {
    saved = JSON.parse(localStorage.getItem(key) ?? "null");
  } catch {
    /* An unreadable old library must not block the new one. */
  }
  if (!saved) return invoke<T>("music_db_init", args);
  const migration: Migration = {
    likedIds: null,
    recents: saved.recents ?? null,
    queue: saved.queue ?? null,
  };
  await invoke("music_db_init", { ...args, migration });
  // Likes are stamped as they are saved, so the newest goes last.
  for (const track of [...(saved.likedTracks ?? [])].reverse())
    await invoke("music_set_liked", { track, liked: true });
  localStorage.removeItem(key);
  return invoke<T>("music_db_init", { ...args, migration: null });
}

export async function androidMusicCommand<T>(cmd: string, args: InvokeArgs = {}): Promise<T> {
  const values = args as Record<string, unknown>;
  switch (cmd) {
    case "music_db_init":
      return openLibrary<T>(values);
    case "music_play_track": {
      const id = crypto.randomUUID();
      session = id;
      loaded = false;
      const result = await invoke<T>(cmd, { ...values, session: id });
      // Stop was pressed while the song was still being found.
      if (!session) await androidCommand(id, "stop").catch(() => {});
      return result;
    }
    case "music_engine_pause":
      return androidCommand(session, "pause", !!values.paused) as Promise<T>;
    case "music_engine_stop": {
      const id = session;
      session = "";
      return androidCommand(id, "stop") as Promise<T>;
    }
    case "music_engine_seek":
      return androidCommand(session, "seek", Number(values.position)) as Promise<T>;
    case "music_engine_set_volume":
      return androidCommand(session, "volume", Number(values.volume) * 100) as Promise<T>;
    default:
      return invoke(cmd, args);
  }
}
