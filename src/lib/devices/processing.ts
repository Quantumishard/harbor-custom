import { isWebOsTv } from "@/lib/platform";
import { SHADER_CATALOG } from "@/lib/player/shader-catalog";
import { bufferSizeFor } from "@/lib/player/buffer-profile";
import { supportsProcessedVideo } from "@/lib/player/html5/processor-media-source";
import { classifySource, processorEligible } from "@/lib/player/html5/source";
import { WEB_PORT } from "@/lib/remote/protocol";
import type { Settings } from "@/lib/settings/types";
import type { TrackInfo } from "@/lib/player/bridge";
import type { SubTrack } from "@/lib/player/html5/types";
import { anime4kChain, type Anime4kMode } from "@/lib/player/anime4k-modes";
import { splitShaderChainAroundUpscaler } from "@/lib/player/shader-chain";
import {
  canProcessSource,
  supportsProcessorAudio,
  supportsProcessorBuffer,
  supportsProcessorMse,
  currentSettings,
  deviceOptions,
  processors,
  trackPlayback,
  type Options,
} from "./network";
import type { DeviceLink } from "./channel";

type DisplaySize = { width: number; height: number };
export function receiverDisplay(): DisplaySize | undefined {
  if (typeof window === "undefined") return;
  if (isWebOsTv()) {
    // LG's video plane can be 4K even when the app viewport is 1080p.
    try {
      const system = (window as Window & { PalmSystem?: { deviceInfo: string } }).PalmSystem;
      const info = JSON.parse(system?.deviceInfo ?? "{}");
      const width = Number(info.screenWidth),
        height = Number(info.screenHeight);
      if (width > 0 && height > 0) return { width, height };
    } catch {
      /* Older runtimes only expose the screen API. */
    }
  }
  const ratio = window.devicePixelRatio || 1;
  const width = Math.round(window.screen?.width * ratio),
    height = Math.round(window.screen?.height * ratio);
  if (width > 0 && height > 0) return { width, height };
}
export function receiverPicture(
  s: Settings,
  o: Options,
  hevc: boolean,
  display = receiverDisplay(),
) {
  const t = s.mpvTweaks ?? {};
  const dial = (key: string) => Math.round(Math.max(-100, Math.min(100, Number(t[key]) || 0)));
  const mode = (
    ["A", "B", "C", "AA", "BB", "CA"].includes(s.playerAnime4kMode) ? s.playerAnime4kMode : "A"
  ) as Anime4kMode;
  const anime = s.playerAnime4k
    ? anime4kChain("anime4k", mode, s.playerAnime4kTier === "hq" ? "hq" : "fast")
    : [];
  const playerShaders = Object.fromEntries(
    Object.entries(s.playerShaders ?? {}).map(([id, value]) => [id, { ...value, dir: id }]),
  );
  const { before, after } = splitShaderChainAroundUpscaler({ ...s, playerShaders });
  const custom = (s.customGlslShaders ?? [])
    .filter((f) => f.enabled)
    .map((f) => "custom/" + f.path.split(/[\\/]/).pop());
  const upscale =
    s.playerRtxVsr ||
    anime.length > 0 ||
    SHADER_CATALOG.some(
      (entry) =>
        entry.stage === "prescale" && before.some((path) => path.startsWith(entry.id + "/")),
    );
  return {
    ...(upscale && display ? { width: display.width, height: display.height } : {}),
    hdr: o.hdr && hevc,
    forceSdr: !!s.playerHdrToSdr,
    ...(s.playerRtxHdr && o.hdr && hevc && !s.playerHdrToSdr ? { rtxHdr: true } : {}),
    ...(s.playerRtxVsr ? { rtxVsr: true } : {}),
    boost: o.hdr && hevc && !s.playerHdrToSdr && t["inverse-tone-mapping"] === "yes",
    allowDolbyConversion: false,
    contrast: dial("contrast"),
    saturation: dial("saturation"),
    brightness: dial("brightness"),
    gamma: dial("gamma"),
    hue: dial("hue"),
    tone: t["tone-mapping"] || "auto",
    shaders: [...before, ...anime, ...after, ...custom],
  };
}
type Reply = {
  id: string;
  info: {
    duration: number;
    hdr: boolean;
    encoder: string;
    renderer?: "libmpv" | "ffmpeg";
    direct?: boolean;
    mse?: string;
    liveControls?: boolean;
    audioRenderer?: "libmpv";
    audioIndex?: number | null;
    audio?: {
      index: number;
      title?: string | null;
      language?: string | null;
      codec: string;
      channels: number;
    }[];
    bitmapSubtitleIndices?: number[];
    subtitles: { index: number; codec: string; language?: string }[];
  };
};
type Caption = ({ ass: string } | { embeddedIndex: number }) & { offset: number; ratio: number };
export type Processed = Reply & {
  link: DeviceLink;
  url: string;
  start: number;
  burned?: string;
  converted: boolean;
  bufferSize?: ReturnType<typeof bufferSizeFor>;
};
const bitmapNames: Record<string, string> = {
  hdmv_pgs_subtitle: "PGS",
  dvd_subtitle: "VobSub",
  dvb_subtitle: "DVB",
  xsub: "XSUB",
};
export function processorSubtitleTracks(stream?: Processed): SubTrack[] {
  const tracks: SubTrack[] = [];
  for (const sub of stream?.info.subtitles ?? []) {
    const bitmap = stream?.info.bitmapSubtitleIndices?.includes(sub.index) === true;
    if (!bitmap && !/^(ass|ssa)$/i.test(sub.codec)) continue;
    const codec = bitmap
      ? (bitmapNames[sub.codec] ?? sub.codec.toUpperCase())
      : sub.codec.toUpperCase();
    tracks.push({
      id: "processor-" + sub.index,
      embeddedIndex: sub.index,
      bitmap,
      codec: sub.codec,
      url: "",
      lang: sub.language,
      title: [sub.language, codec].filter(Boolean).join(" · "),
      external: false,
      cues: null,
      loading: false,
      metadata: bitmap ? { autoSelectionEligible: false } : { format: "ass" },
    });
  }
  return tracks;
}
export function processorAudioTracks(stream?: Processed): TrackInfo[] | undefined {
  return stream?.info.audio?.map((track, i) => ({
    id: "processor-audio-" + track.index,
    label: track.title || track.language || `Audio ${i + 1}`,
    title: track.title ?? undefined,
    lang: track.language ?? undefined,
    kind: "audio",
    codec: track.codec,
    channelCount: track.channels,
    selected: track.index === stream.info.audioIndex,
  }));
}

export function showDevices(problem = "") {
  window.dispatchEvent(new CustomEvent("harbor:devices", { detail: problem }));
}
export function receiverSupportsHdr(player: HTMLVideoElement | null) {
  return !!player?.canPlayType('video/mp4; codecs="hvc1.2.4.L153.B0"');
}
export function picture(player: HTMLVideoElement | null) {
  const s = currentSettings();
  if (!s || !deviceOptions().process) return;
  return receiverPicture(s, deviceOptions(), receiverSupportsHdr(player));
}
// Only a negotiated format change or an older processor requires a new
// stream. A failed edit leaves the working session playing.
export async function updateStream(
  stream: Processed,
  config: ReturnType<typeof picture>,
  caption?: Caption,
  audioIndex = stream.info.audioIndex,
) {
  if (!stream.info.liveControls || !config) return false;
  if (audioIndex != null && !stream.info.audio?.some((t) => t.index === audioIndex))
    throw Error("audio-track");
  const applied = await stream.link.request(
    "update",
    {
      id: stream.id,
      ...(audioIndex != null ? { audioIndex } : {}),
      picture: { ...config, allowDolbyConversion: stream.converted },
      caption,
    },
    30000,
  );
  if (typeof applied !== "boolean") throw Error("update");
  if (applied && audioIndex != null) stream.info.audioIndex = audioIndex;
  return applied;
}

export function releaseStream(stream?: Processed) {
  if (stream) trackPlayback(stream.link, stream.id, false);
  if (stream) return stream.link.request("stop", { id: stream.id }).catch(() => {});
}
export function processorBuffer() {
  return bufferSizeFor(currentSettings() ?? {});
}
export function androidPlaybackEngine(
  wanted: Settings["playerEngine"],
  source: { url: string; isLive?: boolean },
) {
  if (wanted !== "auto") return wanted;
  return deviceOptions().process &&
    processorEligible(source.url, classifySource(source)) &&
    processors().some((link) => canProcessSource(link, source.url))
    ? "html5"
    : "mpv";
}

export async function startStream(
  player: HTMLVideoElement,
  url: string,
  start: number,
  caption?: Caption,
  burned?: string,
  converted = false,
  allowMse = true,
  audioIndex?: number,
): Promise<Processed | undefined> {
  const config = picture(player);
  if (!config || !/^https?:\/\//i.test(url)) return;
  const bufferSize = processorBuffer();
  const candidates = processors().filter((link) => canProcessSource(link, url));
  let failure = "offline";
  for (const link of candidates) {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const reply = (await link.request(
          "start",
          {
            url,
            position: start,
            ...(supportsProcessorBuffer(link) ? { bufferSize } : {}),
            ...(audioIndex != null && supportsProcessorAudio(link) ? { audioIndex } : {}),
            ...(allowMse &&
            config.hdr &&
            supportsProcessorMse(link) &&
            supportsProcessedVideo("hvc1.2.4.L153.B0,mp4a.40.2")
              ? { mse: true }
              : {}),
            picture: { ...config, allowDolbyConversion: converted },
            caption,
          },
          65000,
        )) as Reply;
        if (!/^[0-9a-f-]{16,64}$/.test(reply.id)) throw Error("session");
        trackPlayback(link, reply.id, true);
        return {
          ...reply,
          bufferSize: supportsProcessorBuffer(link) ? bufferSize : undefined,
          start,
          link,
          converted,
          burned,
          url: `http://${link.host}:${WEB_PORT}/cast/hls/${reply.id}/variant.m3u8`,
        };
      } catch (e) {
        failure = e instanceof Error ? e.message : "failed";
        if (failure !== "dolby-vision") break;
        if (converted || !config.hdr || config.forceSdr) return;
        converted = await new Promise<boolean>((resolve) =>
          window.dispatchEvent(new CustomEvent("harbor:dolby", { detail: resolve })),
        );
        if (!converted) return;
      }
    }
  }
  showDevices(failure);
  return;
}
export async function alignCaption(
  stream: Processed,
  track: SubTrack,
  position: number,
  audioIndex = stream.info.audioIndex,
) {
  if (!track.cues?.length || !stream.info.duration) return;
  const result = (await stream.link.request(
    "sync",
    {
      id: stream.id,
      ...(audioIndex != null ? { audioIndex } : {}),
      cues: track.cues.slice(0, 12000).map((c) => [c.start, c.end]),
      duration: stream.info.duration,
      position,
    },
    60000,
  )) as { ratio: number; offsetSec: number } | null;
  if (result && Number.isFinite(result.offsetSec) && result.ratio >= 0.9 && result.ratio <= 1.1) {
    track.alignment = { offset: result.offsetSec, ratio: result.ratio, audioIndex };
  }
}
