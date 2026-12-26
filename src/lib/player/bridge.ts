import { readPlayerVolume } from "@/lib/player-volume";
import type { SubCue } from "@/lib/subtitles/parser";
import type { SubtitleLoadMetadata } from "@/lib/subtitles/types";
import type { SubtitleMatchConfidence } from "@/lib/subtitles/release-match";
import type { SubtitleSelectionOrigin } from "./subtitle-selection";

export type TrackInfo = {
  id: string;
  label: string;
  lang?: string;
  kind: "audio" | "subtitle";
  selected: boolean;
  codec?: string;
  channels?: string;
  channelCount?: number;
  title?: string;
  external?: boolean;
  imported?: boolean;
  prepared?: boolean;
  autoSelectionEligible?: boolean;
  externalFilename?: string;
  forced?: boolean;
  default?: boolean;
  hearingImpaired?: boolean;
  secondary?: boolean;
  url?: string;
  originalUrl?: string;
  downloadAuth?: SubtitleLoadMetadata["downloadAuth"];
  format?: SubtitleLoadMetadata["format"];
  release?: string;
  provider?: string;
  providerDerived?: boolean;
  localTrusted?: boolean;
  fps?: number;
  downloads?: number;
  author?: string;
  uploadedAt?: string;
  rating?: SubtitleLoadMetadata["rating"];
  productionType?: string;
  releaseType?: string;
  foreignOnly?: boolean;
  machineTranslated?: boolean;
  fromTrusted?: boolean;
  providerMatch?: SubtitleLoadMetadata["providerMatch"];
  timingStatus?: SubtitleLoadMetadata["timingStatus"];
  timingMeasurementStatus?: SubtitleLoadMetadata["timingMeasurementStatus"];
  matchExplanation?: SubtitleLoadMetadata["matchExplanation"];
  matchScore?: number;
  matchConfidence?: SubtitleMatchConfidence;
  matchReasons?: string[];
  subId?: string;
};

export type Chapter = {
  title: string;
  startSec: number;
};

export type PlayerStatus = "idle" | "loading" | "ready" | "playing" | "paused" | "ended" | "error";

export type PlayerSeekPrecision = "exact" | "keyframes";

export type PlayerSnapshot = {
  /** Present only for sources the HTML5 bridge can send to a processor. */
  processor?: { hostId?: string; hevc: boolean; rtx: boolean };
  status: PlayerStatus;
  positionSec: number;
  durationSec: number;
  bufferedSec: number;
  buffering: boolean;
  firstFrameReady: boolean;
  volume: number;
  muted: boolean;
  rate: number;
  audioTracks: TrackInfo[];
  subtitleTracks: TrackInfo[];
  discoveringCaptions?: boolean;
  pictureSubtitlesOnly?: boolean;
  chapters: Chapter[];
  subDelaySec: number;
  audioDelaySec: number;
  /** Observed native correction; undefined when the engine does not expose it. Zero means no correction. */
  subtitleFps?: number;
  subText: string;
  subStartSec: number;
  secondarySubText: string;
  audioNormalize: boolean;
  videoWidth: number;
  videoHeight: number;
  /** Native decoded video size, before mpv scales it to the window. */
  videoSourceWidth: number;
  videoSourceHeight: number;
  hdrGamma: string;
  errorMessage: string | null;
  errorCode: "decode" | "codec" | "network" | "source" | "unknown" | null;
  /** What the server answered when the link failed; absent when it said nothing. */
  errorHttpStatus?: number | null;
  /** The link opened, but what came was no video: a web page, a text, an empty file. */
  errorNoVideo?: boolean;
  noAudio?: boolean;
};

export type PlayerSource = {
  reconnect?: boolean;
  selectInitialTracks?: (
    audio: TrackInfo[],
    subtitles: TrackInfo[],
  ) => {
    audioId?: string;
    subtitleId?: string | null;
  };
  url: string;
  traceId?: string;
  startupProfile?: "standard" | "high-bitrate";
  subtitles?: {
    id?: string;
    url: string;
    lang?: string;
    m?: string;
    /** The path came from the user's local library or a configured home server, not an addon. */
    trustedSource?: boolean;
  }[];
  notWebReady?: boolean;
  startAtSec?: number;
  startPaused?: boolean;
  title?: string;
  isLive?: boolean;
  headers?: Record<string, string>;
};

export type PlayerEmbedRect = {
  cssLeft: number;
  cssTop: number;
  cssWidth: number;
  cssHeight: number;
  cssViewW: number;
  cssViewH: number;
};

export type PlayerBridge = {
  /** Commit the matching DOM position only after the native viewport has moved. */
  moveEmbeddedSurface?: (rect: PlayerEmbedRect, commit: () => void) => boolean;
  attach: (host: HTMLElement) => void;
  detach: () => void;
  load: (src: PlayerSource) => Promise<void>;
  // `reason` only names the caller in mpv's log (see pause-trace.ts); playback
  // behaviour never depends on it.
  play: (options?: { preserveMuted?: boolean; reason?: string }) => Promise<void>;
  pause: (reason?: string) => void;
  seek: (sec: number, precision?: PlayerSeekPrecision) => void;
  frameStep?: (dir: 1 | -1) => void;
  setVolume: (v: number) => void;
  setMuted: (m: boolean) => void;
  setRate: (r: number) => void;
  /**
   * Watch-party drift correction: multiplies the real playback speed without
   * changing the user's speed in `snap.rate`. Players that cannot change speed
   * smoothly leave it out, and the room falls back to seeking.
   */
  setSyncRateFactor?: (factor: number) => void;
  setAudioTrack: (id: string) => void;
  setSubtitleTrack: (
    id: string | null,
    origin?: SubtitleSelectionOrigin,
  ) => void | Promise<boolean>;
  canAutoSelectSubtitle?: () => boolean;
  setSecondarySubtitleTrack: (id: string | null) => void;
  setSubVisible: (on: boolean) => void;
  setSubHideSdh?: (on: boolean) => void;
  setSubDelay: (sec: number) => void;
  setAudioDelay: (sec: number) => void;
  setPanscan: (value: number) => void;
  setVideoZoom: (log2: number) => void;
  setAspectOverride: (ratio: string) => void;
  setStretch: (on: boolean) => void;
  setVideoEq: (name: string, value: number) => void;
  setAnime4kShaders: (shaders: string[]) => void;
  setShaderProps?: (props: Record<string, string>) => void;
  /** An mpv property as mpv holds it now; null when it cannot be read. Other engines leave this out. */
  readProp?: (name: string) => Promise<string | null>;
  addSubtitle: (
    url: string,
    lang?: string,
    title?: string,
    select?: boolean,
    metadata?: SubtitleLoadMetadata,
    origin?: SubtitleSelectionOrigin,
  ) => Promise<boolean>;
  getSelectedTrackCues: () => SubCue[] | null;
  getSelectedTrackUrl: () => string | null;
  getLoadedMediaSource?: () => Pick<PlayerSource, "url" | "headers"> | null;
  setAudioNormalize: (on: boolean) => void;
  setAudioProfile?: (profile: string) => void;
  setHdrToSdr?: (on: boolean, oled: boolean) => void;
  setAudioDevice?: (name: string) => void;
  setMediaInfo?: (info: { title: string; artist?: string; artwork?: string }) => void;
  screenshot: (path: string) => Promise<{ ok: boolean; path?: string; error?: string }>;
  setAbLoop: (a: number | null, b: number | null) => void;
  requestPiP: () => Promise<void>;
  exitPiP: () => Promise<void>;
  requestFullscreen: () => Promise<void>;
  exitFullscreen: () => Promise<void>;
  capabilities: () => PlayerCapabilities;
  subscribe: (listener: (snap: PlayerSnapshot) => void) => () => void;
  destroy: () => void;
};

export type PlayerCapabilities = {
  engine: "html5" | "mpv";
  /** Playback runs in the user's own external player window, outside Harbor. */
  external?: boolean;
  pictureInPicture: boolean;
  airplay: boolean;
  chromecast: boolean;
  hdrPassthrough: boolean;
  hardwareDecode: boolean;
};

export const emptySnapshot: PlayerSnapshot = {
  status: "idle",
  positionSec: 0,
  durationSec: 0,
  bufferedSec: 0,
  buffering: false,
  firstFrameReady: false,
  volume: 1,
  muted: false,
  rate: 1,
  audioTracks: [],
  subtitleTracks: [],
  chapters: [],
  subDelaySec: 0,
  audioDelaySec: 0,
  subText: "",
  subStartSec: 0,
  secondarySubText: "",
  audioNormalize: false,
  videoWidth: 0,
  videoHeight: 0,
  videoSourceWidth: 0,
  videoSourceHeight: 0,
  hdrGamma: "",
  errorMessage: null,
  errorCode: null,
};

/** Snapshot seeded with the persisted volume/mute preference instead of the 1.0/100% default. */
export function initialPlayerSnapshot(): PlayerSnapshot {
  const saved = readPlayerVolume();
  return { ...emptySnapshot, volume: saved.volume, muted: saved.muted };
}
