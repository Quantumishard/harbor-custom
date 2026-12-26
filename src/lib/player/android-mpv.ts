import { audioFilters } from "./mpv-tuning";
import type { MpvDiskCache } from "./disk-cache";
import { SubtitleSelectionCoordinator } from "./subtitle-selection";
import { invoke } from "@tauri-apps/api/core";
import {
  initialPlayerSnapshot,
  type PlayerBridge,
  type PlayerSnapshot,
  type PlayerSource,
} from "./bridge";

export const ANDROID_MPV_STATE = "harbor:mpv-state";
export type AndroidState = Partial<PlayerSnapshot> & { session: string };
export function androidCommand(
  session: string,
  action: string,
  value?: string | number | boolean,
  params?: Record<string, unknown>,
) {
  return invoke("play", {
    request: {
      session,
      action,
      value: typeof value === "boolean" ? (value ? "yes" : "no") : value,
      ...params,
    },
  });
}

export function createAndroidMpvBridge(
  options: {
    renderer?: "gpu-next" | "gpu";
    hdrToSdr?: boolean;
    volumeBoostMax?: number;
    forceYuv420p?: boolean;
    extraOptions?: string;
    diskCache?: MpvDiskCache | null;
  } = {},
): PlayerBridge {
  let snap = initialPlayerSnapshot();
  let audioProfile = "";
  let audioDevice = "auto";
  let normalize = false;
  let chain: string[] = [];
  let shaderProps: Record<string, string> = {};
  function applyShaders() {
    if (!session) return;
    void androidCommand(session, "shaders", undefined, { files: chain }).catch(() => {});
    for (const [name, value] of Object.entries(shaderProps)) send(name, value);
  }
  let current: PlayerSource | null = null;
  let session = "";
  let selected = false;
  let revision = 0;
  const subtitles = new SubtitleSelectionCoordinator();
  let destroyed = false;
  const listeners = new Set<(state: PlayerSnapshot) => void>();
  const publish = (patch: Partial<PlayerSnapshot>) => {
    snap = { ...snap, ...patch };
    for (const listener of listeners) listener(snap);
  };
  const send = (action: string, value?: string | number | boolean) => {
    if (session) void androidCommand(session, action, value).catch(() => {});
  };
  const receive = (e: Event) => {
    const { session: id, ...state } = (e as CustomEvent<AndroidState>).detail;
    if (!id || id !== session || destroyed) return;
    if (state.status === "error")
      return publish({
        status: "error",
        errorMessage: "Playback failed",
        errorCode: "source",
        buffering: false,
      });
    const first = state.firstFrameReady && !snap.firstFrameReady;
    publish(state);
    if (first) applyShaders();
    if (!selected && state.audioTracks && state.subtitleTracks) {
      selected = true;
      const selection = current?.selectInitialTracks?.(state.audioTracks, state.subtitleTracks);
      if (selection?.audioId) send("aid", selection.audioId);
      if (selection?.subtitleId !== undefined && subtitles.canAutoSelect(revision))
        send("sid", selection.subtitleId ?? "no");
    }
  };
  const detach = () => {
    window.removeEventListener(ANDROID_MPV_STATE, receive);
    delete document.documentElement.dataset.mpvEmbed;
    send("stop");
    session = "";
  };
  return {
    attach() {
      document.documentElement.dataset.mpvEmbed = "1";
      window.addEventListener(ANDROID_MPV_STATE, receive);
    },
    detach,
    destroy() {
      destroyed = true;
      detach();
      listeners.clear();
    },
    subscribe(listener) {
      listeners.add(listener);
      listener(snap);
      return () => listeners.delete(listener);
    },
    async load(src) {
      if (destroyed) return;
      // A recovery reloads the same address without the choice of tracks.
      current =
        src.url === current?.url
          ? { ...src, selectInitialTracks: src.selectInitialTracks ?? current.selectInitialTracks }
          : src;
      revision++;
      selected = false;
      const id = (session = crypto.randomUUID());
      publish({
        ...initialPlayerSnapshot(),
        audioNormalize: normalize,
        status: "loading",
        buffering: true,
      });
      try {
        await invoke("play", {
          request: {
            session: id,
            url: src.url,
            title: src.title,
            volumeMax: Math.round((options.volumeBoostMax || 2) * 100),
            renderer: options.renderer ?? "gpu-next",
            forceSdr: options.hdrToSdr,
            forceYuv420p: options.forceYuv420p,
            tuning: options.extraOptions,
            live: src.isLive,
            diskCacheBytes: src.isLive ? undefined : options.diskCache?.maxBytes,
            audioFilters: audioFilters(audioProfile, normalize),
            audioDevice,
            headers: src.headers,
            start: src.startAtSec,
            paused: src.startPaused,
          },
        });
        if (id !== session) {
          void androidCommand(id, "stop");
          return;
        }
        send("volume", snap.volume * 100);
        send("mute", snap.muted);
      } catch {
        if (id === session)
          publish({
            status: "error",
            errorMessage: "Playback failed",
            errorCode: "source",
            buffering: false,
          });
      }
    },
    play: async () => {
      send("pause", false);
    },
    pause: () => send("pause", true),
    seek: (v) => send("seek", v),
    setVolume: (v) => send("volume", v * 100),
    setMuted: (v) => send("mute", v),
    setRate: (v) => send("speed", v),
    setAudioTrack: (id) => send("aid", id),
    canAutoSelectSubtitle: () => subtitles.canAutoSelect(revision),
    setSubtitleTrack(id, origin = "manual") {
      if (!subtitles.claim(revision, origin)) return;
      send("sid", id ?? "no");
    },
    setSecondarySubtitleTrack: (id) => send("secondary-sid", id ?? "no"),
    setSubVisible: (v) => send("sub-visibility", v),
    setSubDelay: (v) => send("sub-delay", v),
    setAudioDelay: (v) => send("audio-delay", v),
    setPanscan: (v) => send("panscan", v),
    setVideoZoom: (v) => send("video-zoom", v),
    setAspectOverride: (v) => send("video-aspect-override", v),
    setStretch: (v) => send("keepaspect", !v),
    setVideoEq: (name, value) => send(name, value),
    setAnime4kShaders(files) {
      chain = files;
      applyShaders();
    },
    setShaderProps(props) {
      shaderProps = props;
      applyShaders();
    },
    async addSubtitle(url, lang, title, select = true, _metadata, origin = "manual") {
      if (!session || !/^(https?|content):\/\//.test(url)) return false;
      if (select && !subtitles.claim(revision, origin)) return false;
      const active = session;
      try {
        await androidCommand(active, "sub-add", url, { lang, title, select });
        return session === active;
      } catch {
        return false;
      }
    },
    getSelectedTrackCues: () => null,
    getSelectedTrackUrl: () => null,
    getLoadedMediaSource: () => current,
    setAudioNormalize(value) {
      normalize = value;
      send("audio-filters", audioFilters(audioProfile, normalize));
      publish({ audioNormalize: value });
    },
    setAudioProfile(value) {
      audioProfile = value;
      send("audio-filters", audioFilters(audioProfile, normalize));
    },
    setAudioDevice(value) {
      audioDevice = value || "auto";
      send("audio-device", audioDevice);
    },
    async screenshot(name) {
      try {
        return (await androidCommand(session, "screenshot", undefined, { name })) as {
          ok: boolean;
          path: string;
        };
      } catch {
        return { ok: false };
      }
    },
    setAbLoop(a, b) {
      send("ab-loop-a", a ?? "no");
      send("ab-loop-b", b ?? "no");
    },
    async requestPiP() {
      await androidCommand(session, "pip");
    },
    async exitPiP() {},
    async requestFullscreen() {
      await document.documentElement.requestFullscreen();
    },
    async exitFullscreen() {
      if (document.fullscreenElement) await document.exitFullscreen();
    },
    capabilities: () => ({
      engine: "mpv",
      pictureInPicture: true,
      airplay: false,
      chromecast: false,
      hdrPassthrough: false,
      hardwareDecode: true,
    }),
  };
}
