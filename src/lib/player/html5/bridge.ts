import { CaptionWindow, discoverCaptions } from "./embedded-captions";
import { isWeb, isWebOsTv } from "@/lib/platform";
import { deviceOptions, processors, subscribeDevices } from "@/lib/devices/network";
import {
  startStream,
  processorAudioTracks,
  processorSubtitleTracks,
  processorBuffer,
  receiverSupportsHdr,
  updateStream,
  releaseStream,
  alignCaption,
  showDevices,
  picture,
  type Processed,
} from "@/lib/devices/processing";
import {
  attachProcessorMedia,
  processorSeekMode,
  supportsProcessedVideo,
} from "./processor-media-source";
import { trackSnapshot } from "./track-snapshot";
import { classifySource, processorEligible } from "./source";
import { attachWebOsMp4 } from "./webos-mp4";
import Hls from "hls.js";
import mpegts from "mpegts.js";
import {
  initialPlayerSnapshot,
  type PlayerBridge,
  type PlayerCapabilities,
  type PlayerSnapshot,
  type PlayerSource,
  type TrackInfo,
} from "../bridge";
import { findActiveCue, parseSubtitle } from "@/lib/subtitles/parser";
import { decodeSubtitleBytes } from "@/lib/subtitles/encoding";
import {
  SubtitlePreparationError,
  SUBTITLE_PREPARATION_LIMITS,
  prepareSubtitle,
} from "@/lib/subtitles/prepare";
import { readNonNetworkSubtitleBytes } from "@/lib/subtitles/save-to-disk";
import { stripSdhText } from "@/lib/subtitles/sdh-filter";
import { subtitleTrackDownloadHeaders } from "@/lib/subtitles/provider-auth";
import { takePreparedSubtitle } from "@/lib/subtitles/prepared-registry";
import { clearPendingSub, markPendingSub } from "@/lib/subtitles/pending-subs";
import {
  clearTranslationJobs,
  createSubtitleTranslationQueue,
  isTranslationPendingError,
  registerTranslationJob,
  type PendingSubtitleTranslation,
} from "@/lib/subtitles/translation-jobs";
import { markAddedSub } from "@/lib/subtitles/added-subs";
import { generatedOfferLanguageCode, normalizeLang } from "@/lib/subtitles/language";
import type { SubTrack } from "./types";
import type { SubtitleLoadMetadata } from "@/lib/subtitles/types";
import { bufferedAhead, readAudioTracks, videoAudio } from "./audio-tracks";
import { mapErrorCode } from "./error-map";
import { noteSubtitleOrigin } from "@/lib/subtitles/subtitle-memory";
import { mountCustomPip } from "./pip";
import { finishPlaybackTrace, markPlaybackTrace } from "@/lib/perf/playback-trace";
import { isPlayerInteractionLocked } from "@/lib/player/interaction-lock";
import {
  SubtitleSelectionCoordinator,
  type SubtitleSelectionOrigin,
} from "@/lib/player/subtitle-selection";
import { PreparedSubtitleSeedBatch } from "@/lib/subtitles/seed-batch";
import { isSafeProviderSubtitleUrl } from "@/lib/subtitles/provider-url";

let DOCUMENT_PIP_KNOWN_BROKEN = false;

export function createHtml5Bridge(): PlayerBridge {
  let video: HTMLVideoElement | null = null;
  // Watch-party drift correction on top of the user's speed; never shown in snap.rate.
  let syncRateFactor = 1;
  let host: HTMLElement | null = null;
  let snap: PlayerSnapshot = initialPlayerSnapshot();
  const listeners = new Set<(s: PlayerSnapshot) => void>();
  let pendingStart: number | null = null;
  let directRestore: { audio?: TrackInfo; index: number } | undefined;
  let releaseMp4: (() => void) | undefined;
  let pipWindow: Window | null = null;
  let pipCleanup: (() => void) | null = null;
  let abLoopA: number | null = null;
  let abLoopB: number | null = null;
  let mediaSessionBound = false;
  let pendingVolume = 1;
  let hls: Hls | null = null;
  let tsPlayer: ReturnType<typeof mpegts.createPlayer> | null = null;
  let isLiveSrc = false;
  let audioProbeDone = false;
  let audioProbeFrom: number | null = null;
  const subTracks: SubTrack[] = [];
  let captionProbe: AbortController | undefined;
  let activeSubId: string | null = null;
  let secondarySubId: string | null = null;
  let subDelaySec = 0;
  let hideSdh = false;
  let cueTickerRaf: number | null = null;
  let lastCueId: string | null = null;
  let lastSecondRaw: string | null = null;
  let lastSecondText = "";
  let activeTraceId: string | null = null;
  let mediaRevision = 0;
  let loadedUrl = "";
  let autoplayUnmuteTimer: ReturnType<typeof setTimeout> | null = null;
  const mainSubtitleSelection = new SubtitleSelectionCoordinator();
  const secondarySubtitleSelection = new SubtitleSelectionCoordinator();

  const emit = () => {
    const next: PlayerSnapshot = { ...snap };
    listeners.forEach((l) => l(next));
  };

  const probeAudio = () => {
    if (audioProbeDone || !video) return;
    if (video.paused || video.muted || pendingVolume <= 0) return;
    if (!Number.isFinite(video.currentTime)) return;
    // Measure from where this file started playing. A resumed one is past 2.5 s before any sound is decoded.
    if (audioProbeFrom == null || video.currentTime < audioProbeFrom)
      audioProbeFrom = video.currentTime;
    if (video.currentTime < audioProbeFrom + 2.5) return;
    if (hls && Array.isArray(hls.audioTracks) && hls.audioTracks.length > 0) {
      audioProbeDone = true;
      return;
    }
    const c = video as HTMLVideoElement & {
      webkitAudioDecodedByteCount?: number;
      webkitVideoDecodedByteCount?: number;
    };
    if (typeof c.webkitAudioDecodedByteCount !== "number") {
      audioProbeDone = true;
      return;
    }
    audioProbeDone = true;
    if (c.webkitAudioDecodedByteCount === 0 && (c.webkitVideoDecodedByteCount ?? 1) > 0) {
      snap.noAudio = true;
    }
  };

  const refreshSnapshot = () => {
    if (!video) return;
    const hadFirstFrame = snap.firstFrameReady;
    probeAudio();
    snap.positionSec =
      processorSeek?.target ??
      (directRestore ? pendingStart : null) ??
      (stream?.start ?? 0) + (Number.isFinite(video.currentTime) ? video.currentTime : 0);
    snap.durationSec =
      stream?.info.duration || (Number.isFinite(video.duration) ? video.duration : 0);
    snap.bufferedSec = processorSeek ? 0 : bufferedAhead(video);
    // A paused stream can still be waiting for data after a stall or seek.
    snap.buffering =
      !!processorSeek || (!video.ended && video.readyState < HTMLMediaElement.HAVE_FUTURE_DATA);
    snap.volume = pendingVolume;
    snap.muted = video.muted;
    snap.rate =
      syncRateFactor === 1
        ? video.playbackRate
        : Math.round((video.playbackRate / syncRateFactor) * 1000) / 1000;
    snap.audioTracks = trackSnapshot(
      snap.audioTracks,
      processorAudioTracks(stream) ?? readHlsAudioTracks() ?? readAudioTracks(video),
    );
    snap.subtitleTracks = trackSnapshot(snap.subtitleTracks, readCustomSubtitleTracks());
    snap.subDelaySec = subDelaySec;
    snap.videoWidth = video.videoWidth || 0;
    snap.videoHeight = video.videoHeight || 0;
    snap.videoSourceWidth = snap.videoWidth;
    snap.videoSourceHeight = snap.videoHeight;
    if (video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA && snap.videoWidth > 0) {
      snap.firstFrameReady = true;
    }
    if (!hadFirstFrame && snap.firstFrameReady) {
      if (snap.discoveringCaptions) void probeCaptions();
      markPlaybackTrace(activeTraceId, "first-frame");
      finishPlaybackTrace(activeTraceId, "ready");
      activeTraceId = null;
    }
    if (processorSeek) {
      snap.status = processorSeek.playing ? "playing" : "paused";
    } else if (video.error) {
      snap.status = "error";
      snap.errorCode = mapErrorCode(video.error.code);
      snap.errorMessage = video.error.message || null;
    } else if (video.ended) {
      snap.status = "ended";
    } else if (!video.paused) {
      snap.status = "playing";
    } else if (video.readyState >= 3 || snap.firstFrameReady) {
      // If paused mid-playback, report "paused" so the BufferingIndicator stays visible.
      // Without this check, hitting pause could fall through to "loading", causing the
      // BufferingIndicator to hide since it does not render when snap.status is "loading".
      snap.status = "paused";
    } else {
      snap.status = "loading";
    }
    emit();
  };

  const readHlsAudioTracks = (): TrackInfo[] | null => {
    if (!hls || !Array.isArray(hls.audioTracks) || hls.audioTracks.length === 0) return null;
    const cur = hls.audioTrack;
    return hls.audioTracks.map((t, i) => ({
      id: `hls-${i}`,
      label: t.name || (t.lang ? t.lang.toUpperCase() : `Audio ${i + 1}`),
      lang: t.lang || undefined,
      title: t.name || undefined,
      kind: "audio" as const,
      selected: i === cur,
      default: t.default === true,
    }));
  };

  async function probeCaptions() {
    const controller = new AbortController();
    captionProbe = controller;
    const timeout = setTimeout(() => controller.abort(), 12000);
    try {
      const { tracks, pictures } = await discoverCaptions(sourceUrl, controller.signal);
      if (controller.signal.aborted) return;
      snap.pictureSubtitlesOnly = pictures && !tracks.length && !stream;
      const processorAss = subTracks.filter((t) => t.embeddedIndex != null && !t.bitmap);
      for (const { samples, forced, ...info } of tracks) {
        // Keep the processor's styled ASS and burn-in option when already available.
        const match = processorAss.findIndex(
          (t) =>
            t.codec?.toLowerCase() === info.codec &&
            normalizeLang(t.lang) === normalizeLang(info.lang),
        );
        const existing = match < 0 ? undefined : processorAss.splice(match, 1)[0];
        const track: SubTrack = existing ?? {
          ...info,
          external: false,
          url: "",
          cues: null,
          loading: false,
        };
        track.default = info.default;
        track.metadata = { ...track.metadata, forced };
        if (existing) {
          if (info.title) track.title = info.title;
          if (track.ass || track.loading || deviceOptions().burn || deviceOptions().sync) continue;
        } else subTracks.push(track);
        track.range = new CaptionWindow(samples, (cues) => {
          track.cues = cues;
        });
      }
    } catch {
      // Playback can work even when the origin refuses cross-origin byte ranges.
    } finally {
      clearTimeout(timeout);
      if (captionProbe === controller) {
        captionProbe = undefined;
        snap.discoveringCaptions = false;
        refreshSnapshot();
      }
    }
  }

  function stopCaptionReads(all = false) {
    for (const track of subTracks) {
      if (track.range && (all || (track.id !== activeSubId && track.id !== secondarySubId))) {
        track.range.stop();
        track.cues = null;
      }
    }
  }

  const onSeeking = () => stopCaptionReads(true);

  const readCustomSubtitleTracks = (): TrackInfo[] => {
    return subTracks.map((t) => ({
      id: t.id,
      label: t.title || (t.lang ? t.lang.toUpperCase() : "Subtitle"),
      lang: t.lang,
      title: t.title,
      codec: t.codec,
      default: t.default,
      kind: "subtitle" as const,
      selected: t.id === activeSubId,
      secondary: t.id === secondarySubId,
      external: t.external,
      imported: t.metadata?.imported,
      prepared: t.range != null || t.metadata?.prepared === true || !!t.cues?.length,
      autoSelectionEligible: t.metadata?.autoSelectionEligible,
      url: t.originalUrl ?? t.url,
      originalUrl: t.metadata?.originalUrl ?? t.originalUrl,
      downloadAuth: t.metadata?.downloadAuth,
      format: t.metadata?.format,
      release: t.metadata?.release,
      provider: t.metadata?.provider,
      providerDerived: t.metadata?.providerDerived,
      localTrusted: t.metadata?.localTrusted,
      fps: t.metadata?.fps,
      downloads: t.metadata?.downloads,
      author: t.metadata?.author,
      uploadedAt: t.metadata?.uploadedAt,
      rating: t.metadata?.rating,
      productionType: t.metadata?.productionType,
      releaseType: t.metadata?.releaseType,
      hearingImpaired: t.metadata?.hearingImpaired,
      forced: t.metadata?.forced,
      foreignOnly: t.metadata?.foreignOnly,
      machineTranslated: t.metadata?.machineTranslated,
      fromTrusted: t.metadata?.fromTrusted,
      providerMatch: t.metadata?.providerMatch,
      timingStatus: t.metadata?.timingStatus,
      timingMeasurementStatus: t.metadata?.timingMeasurementStatus,
      matchExplanation: t.metadata?.matchExplanation,
      matchScore: t.metadata?.matchScore,
      matchConfidence: t.metadata?.matchConfidence,
      matchReasons: t.metadata?.matchReasons,
      subId: t.metadata?.subId,
    }));
  };

  function captionTime() {
    const local = video && Number.isFinite(video.currentTime) ? video.currentTime : 0;
    return (processorSeek?.target ?? (stream?.start ?? 0) + local) - subDelaySec;
  }

  const tickCues = () => {
    if (!video) return;
    const t = captionTime();
    let changed = false;
    const track = subTracks.find((s) => s.id === activeSubId);
    void track?.range?.update(t);
    if (!track || !track.cues || stream?.burned === track.id) {
      lastCueId = null;
      if (snap.subText !== "") {
        snap.subText = "";
        snap.subStartSec = 0;
        changed = true;
      }
    } else {
      const sync =
        deviceOptions().sync &&
        track.alignment?.audioIndex === stream?.info.audioIndex &&
        track.alignment;
      const cue = findActiveCue(track.cues, sync ? (t - sync.offset) / sync.ratio : t);
      const cueId = cue ? `${cue.start}|${cue.text}` : "";
      if (cueId !== lastCueId) {
        lastCueId = cueId;
        const raw = cue?.text ?? "";
        snap.subText = hideSdh ? stripSdhText(raw) : raw;
        snap.subStartSec = cue?.start ?? 0;
        changed = true;
      }
    }
    const second = secondarySubId ? subTracks.find((s) => s.id === secondarySubId) : null;
    void second?.range?.update(t);
    const secondCue = second?.cues ? findActiveCue(second.cues, t) : null;
    const secondRaw = secondCue?.text ?? "";
    if (secondRaw !== lastSecondRaw) {
      lastSecondRaw = secondRaw;
      lastSecondText = hideSdh ? stripSdhText(secondRaw) : secondRaw;
    }
    if (lastSecondText !== snap.secondarySubText) {
      snap.secondarySubText = lastSecondText;
      changed = true;
    }
    if (changed) emit();
  };

  const cueTickLoop = () => {
    cueTickerRaf = null;
    tickCues();
    cueTickerRaf = window.requestAnimationFrame(cueTickLoop);
  };

  const startCueTicker = () => {
    if (cueTickerRaf != null) return;
    cueTickerRaf = window.requestAnimationFrame(cueTickLoop);
  };

  const stopCueTicker = () => {
    if (cueTickerRaf == null) return;
    window.cancelAnimationFrame(cueTickerRaf);
    cueTickerRaf = null;
  };

  const applyVolume = (v: number) => {
    pendingVolume = v;
    if (!video) return;
    video.volume = Math.min(1, Math.max(0, v));
  };

  const teardownTs = () => {
    if (!tsPlayer) return;
    try {
      tsPlayer.pause();
      tsPlayer.unload();
      tsPlayer.detachMediaElement();
      tsPlayer.destroy();
    } catch {}
    tsPlayer = null;
  };

  const disposeSubtitleTracks = (keep: SubTrack[] = []) => {
    for (const track of subTracks) if (!keep.includes(track)) track.cleanup?.();
    subTracks.length = 0;
  };

  const ensureLoaded = (
    track: SubTrack,
    options: { deferred?: PendingSubtitleTranslation; explicitSelection?: boolean } = {},
  ): Promise<boolean> => {
    if (track.bitmap) return Promise.resolve(false);
    if (track.range) return track.range.update(captionTime());
    if (track.cues?.length) return Promise.resolve(true);
    if (track.loadingPromise) return track.loadingPromise;
    const requestMediaRevision = mediaRevision;
    track.loading = true;
    let loadingPromise: Promise<boolean>;
    loadingPromise = (async () => {
      try {
        if (track.embeddedIndex !== undefined && stream) {
          const ass = (await stream.link.request(
            "caption",
            { id: stream.id, index: track.embeddedIndex },
            40000,
          )) as string;
          if (requestMediaRevision !== mediaRevision || !subTracks.includes(track)) return false;
          track.ass = ass;
          track.cues = parseSubtitle(ass, "ass");
        } else if (/^https?:/i.test(track.url)) {
          const prepared = await prepareSubtitle({
            url: track.url,
            explicitSelection: options.explicitSelection,
            format: track.metadata?.format,
            encoding: track.metadata?.encoding,
            language: track.lang,
            release: track.metadata?.release,
            filename: track.metadata?.rawFilename,
            allowLocalNetwork: track.metadata?.localTrusted === true,
            translation: track.metadata?.translation === true,
            requestHeaders: subtitleTrackDownloadHeaders(
              track.metadata?.downloadAuth,
              track.url,
              track.metadata?.providerDerived ?? Boolean(track.metadata?.provider),
            ),
          });
          if (requestMediaRevision !== mediaRevision || !subTracks.includes(track)) {
            prepared.cleanup();
            return false;
          }
          if (
            options.deferred &&
            (!options.deferred.active || options.deferred.mediaRevision !== mediaRevision)
          ) {
            // The viewer picked something else or the media changed while the addon
            // was still translating.
            prepared.cleanup();
            return false;
          }
          track.cleanup?.();
          track.cleanup = prepared.cleanup;
          track.url = prepared.playableUrl;
          track.cues = prepared.cues;
          if (prepared.format === "ass" || prepared.format === "ssa") track.ass = prepared.text;
          track.metadata = {
            ...track.metadata,
            format: prepared.format,
            encoding: prepared.encoding,
            rawFilename: prepared.rawFilename,
            archive: prepared.archive,
            prepared: true,
          };
          clearPendingSub(track.originalUrl ?? track.url);
        } else {
          const options = { ...track.metadata, lang: track.lang };
          const bytes = await readNonNetworkSubtitleBytes(
            track.url,
            SUBTITLE_PREPARATION_LIMITS.subtitleFileBytes,
          );
          const raw = decodeSubtitleBytes(bytes, options);
          if (raw.includes("[Events]")) track.ass = raw;
          const cues = parseSubtitle(raw, options.format);
          if (requestMediaRevision !== mediaRevision || !subTracks.includes(track)) return false;
          track.cues = cues;
        }
        if (!track.cues.length) track.cues = null;
        return track.cues !== null;
      } catch (e) {
        console.warn("[subtitles] failed to load track", {
          provider: track.metadata?.provider,
          release: track.metadata?.release,
          error: e instanceof Error ? e.name : "unknown",
        });
        const pendingFailure =
          e instanceof SubtitlePreparationError &&
          (e.reason === "translation-pending" ||
            (!track.metadata?.translation &&
              track.metadata?.refreshable === true &&
              (e.reason === "invalid-cues" || e.reason === "unsupported-format")));
        if (pendingFailure) {
          if (options.deferred) {
            // The queue owns the retry and failure bookkeeping for deferred work.
            throw e;
          }
          // The addon answered before the subtitle was ready: a pending job, not a failure.
          const pendingUrl = track.originalUrl ?? track.url;
          markPendingSub(pendingUrl);
          startPendingTranslation({
            url: pendingUrl,
            lang: track.lang,
            title: track.title,
            metadata: track.metadata,
          });
        }
        return false;
      } finally {
        delete track.loadingPromise;
        track.loading = false;
        if (requestMediaRevision === mediaRevision && subTracks.includes(track)) {
          refreshSnapshot();
          tickCues();
        }
      }
    })();
    track.loadingPromise = loadingPromise;
    return loadingPromise;
  };

  const onAny = () => {
    if (
      video &&
      abLoopA != null &&
      abLoopB != null &&
      abLoopB > abLoopA &&
      video.currentTime >= abLoopB - 0.05
    ) {
      video.currentTime = abLoopA;
    }
    refreshSnapshot();
    updateMediaSessionPosition();
  };
  const onError = () => {
    // A converted stream can break while its source is fine, so convert it once more before giving up.
    if (stream && !mediaSource && !processorSeek && !retriedStream && video?.error) {
      retriedStream = true;
      processorSeek = { target: snap.positionSec, playing: wantsPlaying };
      queueChange(snap.positionSec);
    }
    refreshSnapshot();
  };
  function restoreStart(v: HTMLVideoElement) {
    if (pendingStart == null || !Number.isFinite(v.duration)) return;
    // A handoff resumes even inside the opening and closing resume guards.
    if (directRestore || (pendingStart > 5 && pendingStart < v.duration - 5)) {
      v.currentTime = Math.min(pendingStart, v.duration);
    }
    pendingStart = null;
    const tracks = videoAudio(v);
    if (tracks && directRestore?.audio) {
      const { audio, index } = directRestore;
      const available = readAudioTracks(v);
      const matches = available.filter((track) =>
        audio.lang ? normalizeLang(track.lang) === normalizeLang(audio.lang) : true,
      );
      const selected =
        matches.find((track) => track.label === audio.title) ??
        (matches.includes(available[index]) ? available[index] : matches[0]);
      if (selected) {
        for (let i = 0; i < tracks.length; i++) tracks[i].enabled = available[i] === selected;
      }
    }
    directRestore = undefined;
  }
  const onLoaded = () => {
    if (!video) return;
    restoreStart(video);
    refreshSnapshot();
  };

  const bind = () => {
    if (!video) return;
    video.addEventListener("seeking", onSeeking);
    video.addEventListener("loadedmetadata", onLoaded);
    video.addEventListener("loadeddata", onAny);
    video.addEventListener("durationchange", onAny);
    video.addEventListener("play", onAny);
    video.addEventListener("playing", onAny);
    video.addEventListener("pause", onAny);
    video.addEventListener("ended", onAny);
    video.addEventListener("seeked", onAny);
    video.addEventListener("timeupdate", onAny);
    video.addEventListener("progress", onAny);
    video.addEventListener("ratechange", onAny);
    video.addEventListener("volumechange", onAny);
    video.addEventListener("error", onError);
    video.addEventListener("waiting", onAny);
    video.addEventListener("canplay", onAny);
    videoAudio(video)?.addEventListener?.("change", onAny);
    video.textTracks?.addEventListener?.("change", onAny);
  };

  function setProcessorPlayIntent(playing: boolean) {
    if (!processorSeek) return false;
    processorSeek.playing = playing;
    refreshSnapshot();
    return true;
  }

  const bindMediaSession = () => {
    if (mediaSessionBound) return;
    if (!video) return;
    if (!("mediaSession" in navigator)) return;
    const ms = navigator.mediaSession;
    try {
      ms.setActionHandler("play", () => {
        if (isPlayerInteractionLocked()) return;
        if (setProcessorPlayIntent(true)) return;
        video?.play().catch(() => {});
      });
      ms.setActionHandler("pause", () => {
        if (isPlayerInteractionLocked()) return;
        if (setProcessorPlayIntent(false)) return;
        video?.pause();
      });
      ms.setActionHandler("seekbackward", (details) => {
        if (isPlayerInteractionLocked()) return;
        if (!video) return;
        const offset = details && details.seekOffset != null ? details.seekOffset : 30;
        if (stream) return seekProcessor(snap.positionSec - offset);
        video.currentTime = Math.max(0, video.currentTime - offset);
      });
      ms.setActionHandler("seekforward", (details) => {
        if (isPlayerInteractionLocked()) return;
        if (!video) return;
        const offset = details && details.seekOffset != null ? details.seekOffset : 30;
        if (stream) return seekProcessor(snap.positionSec + offset);
        const max = Number.isFinite(video.duration)
          ? video.duration - 0.25
          : video.currentTime + offset;
        video.currentTime = Math.min(max, video.currentTime + offset);
      });
      ms.setActionHandler("seekto", (details) => {
        if (isPlayerInteractionLocked()) return;
        if (!video || details.seekTime == null) return;
        if (stream) return seekProcessor(details.seekTime);
        video.currentTime = details.seekTime;
      });
      mediaSessionBound = true;
    } catch (e) {
      console.warn("[html5] media session setup failed", e);
    }
  };

  const updateMediaSessionPosition = () => {
    if (!mediaSessionBound || !video) return;
    if (!("mediaSession" in navigator)) return;
    const ms = navigator.mediaSession as MediaSession & {
      setPositionState?: (state: {
        duration: number;
        position: number;
        playbackRate: number;
      }) => void;
    };
    if (!ms.setPositionState) return;
    const duration = stream?.info.duration || video.duration;
    if (!Number.isFinite(duration) || duration <= 0) return;
    try {
      ms.setPositionState({
        duration,
        position: Math.max(0, Math.min(duration, snap.positionSec)),
        playbackRate: video.playbackRate || 1,
      });
    } catch {}
  };

  const unbind = () => {
    if (!video) return;
    video.removeEventListener("seeking", onSeeking);
    video.removeEventListener("loadedmetadata", onLoaded);
    video.removeEventListener("loadeddata", onAny);
    video.removeEventListener("durationchange", onAny);
    video.removeEventListener("play", onAny);
    video.removeEventListener("playing", onAny);
    video.removeEventListener("pause", onAny);
    video.removeEventListener("ended", onAny);
    video.removeEventListener("seeked", onAny);
    video.removeEventListener("timeupdate", onAny);
    video.removeEventListener("progress", onAny);
    video.removeEventListener("ratechange", onAny);
    video.removeEventListener("volumechange", onAny);
    video.removeEventListener("error", onError);
    video.removeEventListener("waiting", onAny);
    video.removeEventListener("canplay", onAny);
    videoAudio(video)?.removeEventListener?.("change", onAny);
    video.textTracks?.removeEventListener?.("change", onAny);
  };

  // A translating addon accepts a subtitle URL before the finished file exists. The
  // queue re-checks that exact URL until the addon serves the finished subtitle; a
  // viewer pick or a media change drops anything still waiting.
  const translationQueue = createSubtitleTranslationQueue();
  let pendingTranslations: PendingSubtitleTranslation[] = [];

  const dropPendingTranslation = (job: PendingSubtitleTranslation) => {
    job.active = false;
    pendingTranslations = pendingTranslations.filter((entry) => entry !== job);
  };

  const cancelPendingTranslations = () => {
    translationQueue.clear();
    if (pendingTranslations.length === 0) return;
    for (const job of pendingTranslations) job.active = false;
    pendingTranslations = [];
    clearTranslationJobs();
  };

  const addSubtitleInternal = async (
    url: string,
    lang: string | undefined,
    title: string | undefined,
    select: boolean | undefined,
    metadata: SubtitleLoadMetadata | undefined,
    origin: SubtitleSelectionOrigin,
    pending: PendingSubtitleTranslation | null = null,
  ): Promise<boolean> => {
    const requestMediaRevision = mediaRevision;
    const translation = metadata?.translation === true;
    // Asking a translating addon to produce a file is the viewer's decision:
    // automatic discovery and preloads only ever see translations that are ready.
    if (
      pending === null &&
      translation &&
      /^https?:/i.test(url) &&
      (select !== true || origin !== "manual")
    ) {
      return false;
    }
    const addLang = translation ? generatedOfferLanguageCode(lang) || lang : lang;
    const id = `ext-${subTracks.length}-${Date.now()}`;
    // A finished translation is deferred automatic work. The viewer asked for it,
    // so it selects unless a later pick or a media change dropped the request.
    const wantsSelection =
      pending !== null && translation
        ? true
        : select === true && mainSubtitleSelection.claim(mediaRevision, origin);
    const selectionRequest = wantsSelection
      ? mainSubtitleSelection.begin(mediaRevision, id, activeSubId)
      : null;
    const prepared = takePreparedSubtitle(url);
    const providerDerived = metadata?.providerDerived ?? Boolean(metadata?.provider);
    if (!prepared && providerDerived && !isSafeProviderSubtitleUrl(url)) return false;
    // Replace a previous track for the same source so a re-fetched provider subtitle
    // (translating addon) does not stack a duplicate.
    const sourceUrl = metadata?.originalUrl ?? url;
    if (!prepared) {
      const priorIdx = subTracks.findIndex(
        (track) => track.originalUrl === sourceUrl || track.url === sourceUrl,
      );
      if (priorIdx >= 0) {
        const [oldTrack] = subTracks.splice(priorIdx, 1);
        oldTrack.cleanup?.();
        if (activeSubId === oldTrack.id) activeSubId = null;
      }
    }
    if (requestMediaRevision !== mediaRevision) {
      prepared?.cleanup();
      return false;
    }
    if (pending !== null && (!pending.active || pending.mediaRevision !== mediaRevision)) {
      // The viewer picked something else, turned subtitles off, or the media changed.
      prepared?.cleanup();
      return false;
    }
    const track: SubTrack = {
      id,
      url,
      originalUrl: metadata?.originalUrl ?? url,
      lang: addLang,
      title,
      external: true,
      cues: prepared?.cues ?? null,
      loading: false,
      metadata: prepared
        ? {
            ...metadata,
            format: prepared.format,
            encoding: prepared.encoding,
            rawFilename: prepared.rawFilename,
            archive: prepared.archive,
            prepared: true,
          }
        : metadata,
      cleanup: prepared?.cleanup,
      ass: prepared?.format === "ass" || prepared?.format === "ssa" ? prepared.text : undefined,
    };
    subTracks.push(track);
    noteSubtitleOrigin(url, sourceUrl);
    if (selectionRequest) {
      let loaded: boolean;
      try {
        loaded = await ensureLoaded(track, {
          deferred: pending ?? undefined,
          explicitSelection: origin !== "automatic",
        });
      } catch (error) {
        // A deferred translation keeps retrying: drop this attempt's placeholder so
        // the track list does not stack one per attempt.
        const index = subTracks.indexOf(track);
        if (index >= 0) subTracks.splice(index, 1);
        track.cleanup?.();
        track.cleanup = undefined;
        throw error;
      }
      if (requestMediaRevision !== mediaRevision || !subTracks.includes(track)) {
        const index = subTracks.indexOf(track);
        if (index >= 0) {
          subTracks.splice(index, 1);
          track.cleanup?.();
          track.cleanup = undefined;
        }
        return false;
      }
      if (!loaded) {
        const index = subTracks.indexOf(track);
        if (index >= 0) subTracks.splice(index, 1);
        track.cleanup?.();
        track.cleanup = undefined;
      }
      const settlement = mainSubtitleSelection.settle(
        selectionRequest,
        mediaRevision,
        loaded,
        (candidateId) => subTracks.some((candidate) => candidate.id === candidateId),
      );
      if (settlement.current) {
        activeSubId = settlement.selectedId;
        selectedCaption();
        lastCueId = null;
      }
      refreshSnapshot();
      tickCues();
      return loaded && settlement.current && settlement.selectedId === id;
    }
    refreshSnapshot();
    return true;
  };

  const attemptPendingTranslation = async (job: PendingSubtitleTranslation): Promise<boolean> => {
    const added = await addSubtitleInternal(
      job.url,
      job.lang,
      job.title,
      true,
      job.metadata,
      "automatic",
      job,
    ).catch((error: unknown) => {
      if (!isTranslationPendingError(error)) dropPendingTranslation(job);
      throw error;
    });
    if (added) markAddedSub(job.url);
    dropPendingTranslation(job);
    return added;
  };

  const startPendingTranslation = (
    job: Omit<PendingSubtitleTranslation, "mediaRevision" | "active">,
  ) => {
    // One job per URL: concurrent failures for the same addon offer join the first.
    if (pendingTranslations.some((entry) => entry.url === job.url)) return;
    const pending: PendingSubtitleTranslation = { ...job, mediaRevision, active: true };
    pendingTranslations = [...pendingTranslations, pending];
    registerTranslationJob({
      url: pending.url,
      lang: pending.lang,
      title: pending.title,
      metadata: pending.metadata,
    });
    void translationQueue.run(
      pending.url,
      () => pending.active && pending.mediaRevision === mediaRevision,
      () => attemptPendingTranslation(pending),
    );
  };

  let stream: Processed | undefined;
  let retriedStream = false;
  // A breaking stream pauses itself, so the element cannot say what the viewer wanted.
  let wantsPlaying = false;
  let processorSeek: { target: number; playing: boolean; advanceUntil?: number } | undefined;
  let requestedAudio: number | undefined;
  let sourceUrl = "";
  let revision = 0;
  let switching = Promise.resolve();
  let applied = "";
  function requested(track?: SubTrack) {
    const { burn, sync } = deviceOptions();
    return JSON.stringify([
      picture(video),
      requestedAudio,
      sync && !track?.bitmap,
      (burn || track?.bitmap) && track && (track.ass || track.embeddedIndex !== undefined)
        ? [track.id, subDelaySec]
        : null,
    ]);
  }
  let timer: ReturnType<typeof setTimeout> | undefined;
  let unwatch: (() => void) | undefined;
  let allowMse = true;
  let mediaSource: ReturnType<typeof attachProcessorMedia> | undefined;
  let progress: ReturnType<typeof setInterval> | undefined;
  function finishProcessorSeek(local?: number) {
    const seek = processorSeek;
    processorSeek = undefined;
    mediaSource?.setAdvancing(false);
    if (!video || !seek) return;
    if (local != null) video.currentTime = local;
    if (seek.playing) void video.play().catch(() => {});
    refreshSnapshot();
  }

  function seekProcessor(sec: number) {
    if (!video || !stream || !Number.isFinite(sec)) return;
    const end = stream.info.duration > 0 ? stream.info.duration - 0.25 : Infinity;
    const target = Math.max(0, Math.min(sec, end));
    if (processorSeek?.target === target) return;
    const local = target - stream.start;
    // The resume seek repeats the position the stream was opened at. Obeying it converts twice.
    if (!processorSeek && Math.abs(local - video.currentTime) < 0.25) {
      refreshSnapshot();
      return;
    }
    const mode = processorSeekMode(
      video.buffered,
      local,
      !!(mediaSource || hls) && !!stream.info.liveControls,
    );
    const playing = processorSeek?.playing ?? !video.paused;
    // Supersede an in-flight replacement even when the latest seek is local.
    if (processorSeek) {
      ++revision;
      clearTimeout(timer);
    }
    onSeeking();
    processorSeek = { target, playing };
    if (mode === "local") {
      finishProcessorSeek(local);
    } else {
      video.pause();
      mediaSource?.setAdvancing(mode === "advance");
      if (mode === "advance") {
        processorSeek.advanceUntil = performance.now() + 4000;
      } else {
        queueChange(target);
      }
      refreshSnapshot();
    }
  }

  function followProcessor() {
    clearInterval(progress);
    if (!stream?.info.liveControls) return;
    const current = stream;
    let pending = false;
    let nextPausedReport = 0;
    const report = () => {
      if (pending || !video || stream !== current) return;
      if (processorSeek?.advanceUntil != null) {
        const local = processorSeek.target - current.start;
        if (processorSeekMode(video.buffered, local, false) === "local") {
          finishProcessorSeek(local);
        } else if (performance.now() >= processorSeek.advanceUntil) {
          processorSeek.advanceUntil = undefined;
          mediaSource?.setAdvancing(false);
          queueChange(processorSeek.target);
        }
      }
      const advancing =
        processorSeek?.advanceUntil != null ? processorSeek.target - current.start : undefined;
      if (
        advancing == null &&
        video.paused &&
        video.readyState >= 3 &&
        performance.now() < nextPausedReport
      )
        return;
      nextPausedReport = performance.now() + 2000;
      pending = true;
      void current.link
        .request(
          "progress",
          {
            id: current.id,
            seconds: advancing ?? (video.currentTime || 0),
            lead: mediaSource?.lead(deviceOptions().burn && current.info.subtitles.length > 0),
            buffering: !video.paused && video.readyState < 3,
          },
          3000,
        )
        .catch(() => {})
        .finally(() => {
          pending = false;
        });
    };
    report();
    progress = setInterval(report, mediaSource ? 150 : 500);
  }
  function releaseDirectSource() {
    directRestore = undefined;
    releaseMp4?.();
    releaseMp4 = undefined;
  }
  function attachDirectSource(element: HTMLVideoElement, url: string) {
    if (import.meta.env.MODE === "webos" && isWebOsTv() && !isLiveSrc) {
      try {
        releaseMp4 = attachWebOsMp4(element, url, pendingStart ?? 0, (at, playing) => {
          releaseMp4 = undefined;
          pendingStart = at;
          element.src = url;
          if (playing) void element.play().catch(() => {});
        });
        if (releaseMp4) return;
      } catch {
        // The TV may be out of worker or decoder resources.
      }
    }
    element.src = url;
  }
  function stopProcessor() {
    captionProbe?.abort();
    captionProbe = undefined;
    snap.discoveringCaptions = false;
    stopCaptionReads(true);
    releaseDirectSource();
    ++revision;
    allowMse = true;
    retriedStream = false;
    processorSeek = undefined;
    clearTimeout(timer);
    clearInterval(progress);
    mediaSource?.release();
    mediaSource = undefined;
    unwatch?.();
    unwatch = undefined;
    void releaseStream(stream);
    stream = undefined;
    requestedAudio = undefined;
    sourceUrl = "";
    applied = "";
  }
  function attachHls(url: string) {
    if (!video) return;
    hls?.destroy();
    hls = null;
    const codecs = stream?.info.mse;
    if (allowMse && codecs && supportsProcessedVideo(codecs)) {
      const current = stream;
      try {
        mediaSource = attachProcessorMedia(video, url, codecs, () => {
          if (stream !== current || !video) return;
          mediaSource = undefined;
          allowMse = false;
          // The host prunes old fragments. A new native playlist must
          // start at the current position once playback is underway.
          if (video.currentTime > 0 || processorSeek) {
            queueChange(snap.positionSec);
            return;
          }
          const playing = !video.paused || snap.status === "playing";
          attachHls(url);
          followProcessor();
          if (playing) void video.play().catch(() => {});
        });
        return;
      } catch {
        // A device may advertise HEVC but fail to allocate another decoder.
      }
    }
    if (isWebOsTv() || !Hls.isSupported()) {
      video.src = url;
      return;
    }
    hls = new Hls({ enableWorker: true, startPosition: 0 });
    hls.loadSource(url);
    hls.attachMedia(video);
    hls.on(Hls.Events.AUDIO_TRACKS_UPDATED, refreshSnapshot);
    hls.on(Hls.Events.AUDIO_TRACK_SWITCHED, refreshSnapshot);
  }
  function processorState() {
    return {
      hostId: stream?.link.id,
      hevc: receiverSupportsHdr(video),
      rtx: stream?.info.renderer === "libmpv" && stream.info.encoder.endsWith("_nvenc"),
    };
  }
  function watchProcessor() {
    const state = () =>
      JSON.stringify([
        picture(video),
        processorBuffer(),
        deviceOptions().sync,
        deviceOptions().burn,
        deviceOptions().process && processors().length > 0,
      ]);
    let old = state();
    unwatch = subscribeDevices(() => {
      const next = state();
      if (next !== old || (stream && !processors().includes(stream.link))) {
        old = next;
        queueChange();
      }
    });
  }
  function queueChange(position?: number) {
    if (!sourceUrl || (!stream && !deviceOptions().process)) return;
    if (processorSeek && (position != null || !processorSeek.advanceUntil)) {
      position = processorSeek.target;
      processorSeek.advanceUntil = undefined;
      mediaSource?.setAdvancing(false);
    }
    const expected = ++revision;
    clearTimeout(timer);
    timer = setTimeout(
      () =>
        (switching = switching
          .then(() => changeStream(expected, position))
          .catch(() => {
            if (expected === revision) {
              requestedAudio = stream?.info.audioIndex ?? undefined;
              finishProcessorSeek();
              showDevices("failed");
            }
          })),
      position == null ? 120 : 180,
    );
  }
  async function changeStream(expected: number, position?: number) {
    if (!video || expected !== revision) return;
    const current = stream;
    const options = deviceOptions();
    const track = subTracks.find((s) => s.id === activeSubId);
    const desired = requested(track);
    const audioIndex = requestedAudio;
    const reachable = current && processors().includes(current.link);
    const embedded =
      track?.bitmap || current?.info.renderer === "libmpv" ? track?.embeddedIndex : undefined;
    if (
      reachable &&
      track &&
      !track.bitmap &&
      track.embeddedIndex !== undefined &&
      !track.cues &&
      (!options.burn || options.sync || embedded === undefined)
    ) {
      await ensureLoaded(track);
      if (expected !== revision) return;
    }
    if (
      reachable &&
      track &&
      !track.bitmap &&
      !track.range &&
      options.sync &&
      (!track.alignment || track.alignment.audioIndex !== audioIndex)
    ) {
      track.alignment = undefined;
      await alignCaption(current, track, snap.positionSec, audioIndex);
      if (expected !== revision) return;
      if (!track.alignment) showDevices("sync");
    }
    // The buffer is allocated at session start. Picture and caption edits can still run in place.
    const resizeBuffer =
      current?.bufferSize !== undefined && current.bufferSize !== processorBuffer();
    if (position === undefined && reachable && !resizeBuffer && applied === desired) return;
    const alignment = (options.sync && track?.alignment) || { offset: 0, ratio: 1 };
    const caption =
      (options.burn || track?.bitmap) && (embedded !== undefined || track?.ass)
        ? {
            ...(embedded !== undefined ? { embeddedIndex: embedded } : { ass: track!.ass! }),
            ratio: alignment.ratio,
            offset: alignment.offset + subDelaySec,
          }
        : undefined;
    if (position === undefined && current && reachable && !resizeBuffer) {
      const updated = await updateStream(current, picture(video), caption, audioIndex);
      if (current !== stream || !video) return;
      if (updated) {
        // Remember the actual command even if a newer slider value is queued.
        // Otherwise a rapid A → B → A could leave the renderer at B.
        applied = desired;
        current.burned = caption ? track?.id : undefined;
        refreshSnapshot();
        lastCueId = null;
        tickCues();
        return;
      }
      if (expected !== revision) return;
    }
    const start = position ?? snap.positionSec;
    const original = video;
    const keepPlaying = processorSeek?.playing ?? !video.paused;
    if (current) video.pause();
    const next =
      current && !processors().length
        ? undefined
        : await startStream(
            video,
            sourceUrl,
            start,
            caption,
            caption ? track?.id : undefined,
            current?.converted,
            allowMse,
            audioIndex,
          );
    if (expected !== revision || !video) {
      await releaseStream(next);
      if (
        position == null &&
        !processorSeek &&
        current === stream &&
        original === video &&
        keepPlaying
      )
        void original.play().catch(() => {});
      return;
    }
    // A rejected edit can keep its session. A disconnected host cannot.
    if (!next && options.process && (!current || processors().includes(current.link))) {
      requestedAudio = current?.info.audioIndex ?? undefined;
      if (processorSeek) finishProcessorSeek();
      else if (keepPlaying) void original.play().catch(() => {});
      return;
    }
    requestedAudio = next?.info.audioIndex ?? undefined;
    applied = requested(track);
    const playing = processorSeek?.playing ?? keepPlaying;
    processorSeek = undefined;
    video.pause();
    releaseDirectSource();
    mediaSource?.release();
    mediaSource = undefined;
    stream = next;
    snap.processor = processorState();
    emit();
    if (!current && next) {
      for (const sub of processorSubtitleTracks(next)) {
        if (!subTracks.some((track) => track.id === sub.id)) subTracks.push(sub);
      }
      refreshSnapshot();
    }
    audioProbeDone = false;
    audioProbeFrom = null;
    snap.noAudio = false;
    if (next) {
      pendingStart = null;
      attachHls(next.url);
    } else {
      hls?.destroy();
      hls = null;
      pendingStart = start;
      const audio = processorAudioTracks(current) ?? [];
      const index = audio.findIndex((track) => track.selected);
      directRestore = { audio: audio[index], index };
      attachDirectSource(video, sourceUrl);
    }
    lastCueId = null;
    followProcessor();
    if (playing) void video.play().catch(() => {});
    await releaseStream(current);
  }
  function selectedCaption() {
    stopCaptionReads();
    if (stream) queueChange();
  }
  return {
    attach(h) {
      host = h;
      const v = document.createElement("video");
      v.playsInline = true;
      v.preload = "auto";
      v.style.width = "100%";
      v.style.height = "100%";
      v.style.objectFit = "contain";
      v.style.background = "black";
      h.appendChild(v);
      video = v;
      bind();
    },
    detach() {
      stopProcessor();
      mediaRevision += 1;
      mainSubtitleSelection.invalidate();
      secondarySubtitleSelection.invalidate();
      cancelPendingTranslations();
      unbind();
      stopCueTicker();
      if (hls) {
        try {
          hls.destroy();
        } catch {}
        hls = null;
      }
      teardownTs();
      if (video) {
        try {
          video.pause();
          while (video.firstChild) video.removeChild(video.firstChild);
          video.removeAttribute("src");
          video.load();
        } catch {}
      }
      if (video && host?.contains(video)) host.removeChild(video);
      video = null;
      host = null;
    },
    async load(src: PlayerSource) {
      if (!video) return;
      // A wake reconnect reopens the video while the same provider search stays mounted.
      const reconnect = src.reconnect && src.url === loadedUrl;
      const retained = reconnect ? subTracks.filter((t) => t.external && t.cues?.length) : [];
      const manual = reconnect && !mainSubtitleSelection.canAutoSelect(mediaRevision);
      loadedUrl = src.url;
      stopCueTicker();
      stopProcessor();
      mediaRevision += 1;
      mainSubtitleSelection.invalidate();
      secondarySubtitleSelection.invalidate();
      cancelPendingTranslations();
      if (activeTraceId && activeTraceId !== src.traceId) {
        finishPlaybackTrace(activeTraceId, "replaced");
      }
      activeTraceId = src.traceId ?? null;
      markPlaybackTrace(activeTraceId, "bridge-load");
      const classification = classifySource(src);
      isLiveSrc = classification.isLiveSrc;
      const { isTs, isHls } = classification;
      pendingStart = src.startAtSec ?? null;
      if (hls) {
        try {
          hls.destroy();
        } catch {}
        hls = null;
      }
      teardownTs();
      try {
        if (video.src) {
          video.pause();
          video.removeAttribute("src");
          video.load();
        }
      } catch {}
      while (video.firstChild) video.removeChild(video.firstChild);
      video.muted = false;
      if (video.volume === 0) video.volume = 1;

      if (processorEligible(src.url, classification)) {
        sourceUrl = src.url;
        if (deviceOptions().process) {
          const rev = mediaRevision;
          const result = await startStream(video, src.url, src.startAtSec ?? 0);
          if (rev !== mediaRevision || !video) {
            void releaseStream(result);
            return;
          }
          stream = result;
          requestedAudio = result?.info.audioIndex ?? undefined;
          if (result) applied = requested();
        }
        watchProcessor();
      }
      if (stream) {
        pendingStart = null;
        attachHls(stream.url);
        followProcessor();
      } else if (isHls && Hls.isSupported()) {
        hls = new Hls(
          isLiveSrc
            ? {
                enableWorker: true,
                lowLatencyMode: false,
                liveDurationInfinity: true,
                backBufferLength: 30,
              }
            : { enableWorker: true },
        );
        hls.loadSource(src.url);
        hls.attachMedia(video);
        hls.on(Hls.Events.AUDIO_TRACKS_UPDATED, refreshSnapshot);
        hls.on(Hls.Events.AUDIO_TRACK_SWITCHED, refreshSnapshot);
      } else if (isTs && mpegts.isSupported()) {
        tsPlayer = mpegts.createPlayer(
          { type: "mpegts", url: src.url, isLive: isLiveSrc, cors: true },
          { enableWorker: true, liveBufferLatencyChasing: isLiveSrc, lazyLoadMaxDuration: 4 },
        );
        tsPlayer.attachMediaElement(video);
        tsPlayer.on(mpegts.Events.ERROR, refreshSnapshot);
        tsPlayer.load();
      } else {
        attachDirectSource(video, src.url);
      }
      markPlaybackTrace(activeTraceId, "loadfile-accepted");
      disposeSubtitleTracks(retained);
      if (!retained.some((t) => t.id === activeSubId)) activeSubId = null;
      if (!retained.some((t) => t.id === secondarySubId)) secondarySubId = null;
      if (manual && (activeSubId || !snap.subtitleTracks.some((t) => t.selected)))
        mainSubtitleSelection.claim(mediaRevision, "manual");
      if (!reconnect) subDelaySec = 0;
      lastCueId = null;
      snap.subText = "";
      snap.subStartSec = 0;
      snap.secondarySubText = "";
      snap.subDelaySec = subDelaySec;
      subTracks.push(...processorSubtitleTracks(stream), ...retained);
      if (src.subtitles?.length) {
        const seedRevision = mediaRevision;
        const seedTracks: SubTrack[] = [];
        for (let i = 0; i < src.subtitles.length; i++) {
          const s = src.subtitles[i];
          if (retained.some((t) => t.originalUrl === s.url)) continue;
          if (s.trustedSource !== true && !isSafeProviderSubtitleUrl(s.url)) continue;
          const track: SubTrack = {
            id: s.id ?? `seed-${i}`,
            url: s.url,
            originalUrl: s.url,
            lang: s.lang,
            title: undefined,
            external: true,
            cues: null,
            loading: false,
            metadata: {
              originalUrl: s.url,
              providerDerived: s.trustedSource !== true,
              localTrusted: s.trustedSource === true,
              autoSelectionEligible: false,
            },
          };
          subTracks.push(track);
          seedTracks.push(track);
        }
        const seedBatch = new PreparedSubtitleSeedBatch(seedTracks);
        void Promise.all(
          seedTracks.map(async (track) => {
            if (await ensureLoaded(track)) seedBatch.markReady(track);
          }),
        ).then(() => {
          seedBatch.commit(
            () => seedRevision === mediaRevision,
            (readyTracks) => {
              for (const track of readyTracks) {
                if (!subTracks.includes(track)) continue;
                track.metadata = {
                  ...track.metadata,
                  prepared: true,
                  autoSelectionEligible: true,
                };
              }
              refreshSnapshot();
              tickCues();
            },
          );
        });
      }
      snap.subtitleTracks = readCustomSubtitleTracks();
      snap.processor = sourceUrl ? processorState() : undefined;
      snap.status = "loading";
      snap.errorCode = null;
      snap.errorMessage = null;
      snap.noAudio = false;
      audioProbeDone = false;
      audioProbeFrom = null;
      snap.positionSec = stream?.start ?? 0;
      snap.durationSec = stream?.info.duration ?? 0;
      snap.bufferedSec = 0;
      snap.buffering = false;
      snap.firstFrameReady = false;
      snap.discoveringCaptions = isWeb() && !!sourceUrl;
      snap.pictureSubtitlesOnly = false;
      startCueTicker();
      emit();
    },
    async play(options) {
      if (!video) return;
      wantsPlaying = true;
      if (setProcessorPlayIntent(true)) return;
      const v = video;
      if (pendingStart != null && v.readyState < 1) {
        await new Promise<void>((resolve) => {
          let done = false;
          const finish = () => {
            if (done) return;
            done = true;
            v.removeEventListener("loadedmetadata", finish);
            resolve();
          };
          v.addEventListener("loadedmetadata", finish, { once: true });
          setTimeout(finish, 4000);
        });
      }
      restoreStart(v);
      // A video using a network speaker must never enter the autoplay unmute fallback.
      if (options?.preserveMuted) {
        if (autoplayUnmuteTimer != null) clearTimeout(autoplayUnmuteTimer);
        autoplayUnmuteTimer = null;
        await v.play();
        return;
      }
      v.muted = false;
      const playUrl = v.src;
      try {
        await v.play();
      } catch {
        // Replacing the MediaSource aborts its pending play promise. The
        // fallback already restored playback and owns the new source.
        if (v !== video || playUrl !== v.src) return;
        v.muted = true;
        try {
          await v.play();
          if (autoplayUnmuteTimer != null) clearTimeout(autoplayUnmuteTimer);
          autoplayUnmuteTimer = setTimeout(() => {
            autoplayUnmuteTimer = null;
            if (v && !v.paused) v.muted = false;
          }, 200);
        } catch {}
      }
    },
    pause() {
      wantsPlaying = false;
      if (setProcessorPlayIntent(false)) return;
      video?.pause();
    },
    frameStep(dir) {
      if (!video) return;
      video.pause();
      const fd = 1 / 24;
      const hi = Number.isFinite(video.duration) ? video.duration - 0.05 : video.currentTime + fd;
      video.currentTime = Math.max(0, Math.min(hi, video.currentTime + dir * fd));
    },
    seek(sec) {
      if (!video) return;
      if (stream) {
        seekProcessor(sec);
        return;
      }
      onSeeking();
      if (isLiveSrc && video.seekable.length > 0) {
        const lo = video.seekable.start(0);
        const hi = video.seekable.end(0) - 0.5;
        video.currentTime = Math.max(lo, Math.min(sec, hi));
        return;
      }
      if (!Number.isFinite(video.duration)) {
        pendingStart = sec;
        return;
      }
      const max = video.duration - 0.25;
      video.currentTime = Math.max(0, Math.min(sec, max));
    },
    setVolume(v) {
      if (!video) return;
      const clamped = Math.max(0, Math.min(6, v));
      applyVolume(clamped);
      if (clamped > 0) video.muted = false;
      snap.volume = clamped;
      emit();
    },
    setMuted(m) {
      if (m && autoplayUnmuteTimer != null) {
        clearTimeout(autoplayUnmuteTimer);
        autoplayUnmuteTimer = null;
      }
      if (video) video.muted = m;
    },
    setRate(r) {
      if (video) video.playbackRate = r * syncRateFactor;
    },
    setSyncRateFactor(factor) {
      const next = Number.isFinite(factor) && factor > 0 ? factor : 1;
      if (next === syncRateFactor) return;
      const userRate = video ? Math.round((video.playbackRate / syncRateFactor) * 1000) / 1000 : 1;
      syncRateFactor = next;
      if (video) video.playbackRate = userRate * next;
    },
    setAudioTrack(id) {
      if (stream?.info.audio) {
        const track = stream.info.audio.find((t) => "processor-audio-" + t.index === id);
        if (track && track.index !== requestedAudio) {
          requestedAudio = track.index;
          queueChange();
        }
        return;
      }
      if (hls && Array.isArray(hls.audioTracks) && hls.audioTracks.length > 0) {
        const idx = hls.audioTracks.findIndex(
          (t, i) => String(i) === id || String(t.id) === id || `hls-${i}` === id,
        );
        if (idx >= 0) {
          hls.audioTrack = idx;
          refreshSnapshot();
        }
        return;
      }
      const tracks = video ? videoAudio(video) : null;
      if (!tracks) return;
      for (let i = 0; i < tracks.length; i++) {
        const t = tracks[i];
        t.enabled = String(i) === id || (t as { id?: string }).id === id;
      }
      refreshSnapshot();
    },
    canAutoSelectSubtitle: () => mainSubtitleSelection.canAutoSelect(mediaRevision),
    setSubtitleTrack(id, origin = "manual") {
      if (!mainSubtitleSelection.claim(mediaRevision, origin)) return Promise.resolve(false);
      // The viewer picked (or turned subtitles off) themselves: a translation
      // still being fetched is no longer wanted.
      if (origin === "manual") cancelPendingTranslations();
      stopCaptionReads();
      if (id == null) {
        mainSubtitleSelection.invalidate();
        activeSubId = null;
        selectedCaption();
        lastCueId = null;
        snap.subText = "";
        snap.subStartSec = 0;
        refreshSnapshot();
        tickCues();
        return;
      }
      const track = subTracks.find((candidate) => candidate.id === id);
      if (!track) return Promise.resolve(false);
      const request = mainSubtitleSelection.begin(mediaRevision, id, activeSubId);
      // Native burn-in selects the demuxed track, keeping its embedded fonts
      // and avoiding a download of the entire movie just to extract ASS.
      const nativeBurn =
        track.bitmap ||
        (stream?.info.renderer === "libmpv" &&
          track.embeddedIndex !== undefined &&
          deviceOptions().burn &&
          !deviceOptions().sync);
      const ready = nativeBurn
        ? Promise.resolve(true)
        : ensureLoaded(track, { explicitSelection: origin !== "automatic" });
      return ready.then((loaded) => {
        const settlement = mainSubtitleSelection.settle(
          request,
          mediaRevision,
          loaded,
          (candidateId) => subTracks.some((candidate) => candidate.id === candidateId),
        );
        if (!settlement.current) return false;
        activeSubId = settlement.selectedId;
        selectedCaption();
        lastCueId = null;
        refreshSnapshot();
        tickCues();
        return loaded && activeSubId === id;
      });
    },
    setSecondarySubtitleTrack(id) {
      if (id == null) {
        secondarySubtitleSelection.invalidate();
        secondarySubId = null;
        stopCaptionReads();
        snap.secondarySubText = "";
      } else {
        const track = subTracks.find((t) => t.id === id);
        if (!track) return;
        const request = secondarySubtitleSelection.begin(mediaRevision, id, secondarySubId);
        void ensureLoaded(track, { explicitSelection: true }).then((loaded) => {
          const settlement = secondarySubtitleSelection.settle(
            request,
            mediaRevision,
            loaded,
            (candidateId) => subTracks.some((candidate) => candidate.id === candidateId),
          );
          if (!settlement.current) return;
          secondarySubId = settlement.selectedId;
          stopCaptionReads();
          if (secondarySubId == null) snap.secondarySubText = "";
          refreshSnapshot();
          tickCues();
        });
        return;
      }
      refreshSnapshot();
      tickCues();
    },
    setSubVisible() {},
    setSubHideSdh(on) {
      if (hideSdh === on) return;
      hideSdh = on;
      lastCueId = null;
      lastSecondRaw = null;
      tickCues();
    },
    setSubDelay(sec) {
      subDelaySec = sec;
      selectedCaption();
      lastCueId = null;
      snap.subDelaySec = sec;
      tickCues();
      emit();
    },
    setAudioDelay() {},
    setPanscan(value) {
      if (video) video.style.objectFit = value > 0 ? "cover" : "contain";
    },
    setVideoZoom() {},
    setAspectOverride() {},
    setStretch(on) {
      if (video && on) video.style.objectFit = "fill";
    },
    setVideoEq() {},
    setAnime4kShaders() {},
    async addSubtitle(url, lang, title, select, metadata, origin = "manual"): Promise<boolean> {
      return await addSubtitleInternal(url, lang, title, select, metadata, origin);
    },
    getSelectedTrackCues() {
      const track = subTracks.find((t) => t.id === activeSubId);
      return track?.cues ?? null;
    },
    getSelectedTrackUrl() {
      const track = subTracks.find((t) => t.id === activeSubId);
      return track?.url ?? null;
    },
    setAudioNormalize() {},
    setMediaInfo(info) {
      if (!("mediaSession" in navigator)) return;
      try {
        navigator.mediaSession.metadata = new MediaMetadata({
          title: info.title,
          artist: info.artist ?? "Harbor",
          artwork: info.artwork ? [{ src: info.artwork, sizes: "512x512" }] : [],
        });
      } catch {}
    },
    async screenshot(path) {
      try {
        if (!video || !video.videoWidth) return { ok: false, error: "video not ready" };
        const canvas = document.createElement("canvas");
        canvas.width = video.videoWidth;
        canvas.height = video.videoHeight;
        const ctx = canvas.getContext("2d");
        if (!ctx) return { ok: false, error: "no 2d context" };
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        const blob: Blob | null = await new Promise((res) =>
          canvas.toBlob((b) => res(b), "image/png"),
        );
        if (!blob) return { ok: false, error: "encode failed" };
        if (typeof window !== "undefined" && "__TAURI_INTERNALS__" in window) {
          const fs = await import("@tauri-apps/plugin-fs");
          const bytes = new Uint8Array(await blob.arrayBuffer());
          const dir = path.replace(/[\\/][^\\/]+$/, "");
          if (dir && dir !== path) await fs.mkdir(dir, { recursive: true }).catch(() => {});
          await fs.writeFile(path, bytes);
          return { ok: true, path };
        }
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = path.split(/[\\/]/).pop() || "harbor-frame.png";
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        return { ok: true, path };
      } catch (e) {
        return { ok: false, error: e instanceof Error ? e.message : String(e) };
      }
    },
    setAbLoop(a, b) {
      abLoopA = a;
      abLoopB = b;
    },
    async requestPiP() {
      if (!video || !host) return;
      if (pipWindow) return;
      bindMediaSession();
      const dpip = (
        window as Window & {
          documentPictureInPicture?: {
            requestWindow: (o: { width: number; height: number }) => Promise<Window>;
          };
        }
      ).documentPictureInPicture;
      const tryDocumentPip = async (): Promise<boolean> => {
        if (DOCUMENT_PIP_KNOWN_BROKEN) return false;
        if (!dpip || typeof dpip.requestWindow !== "function") return false;
        try {
          const aspectW = Math.max(
            360,
            Math.min(
              560,
              video!.videoWidth ? Math.round((video!.videoWidth / video!.videoHeight) * 280) : 480,
            ),
          );
          const w = await dpip.requestWindow({ width: aspectW, height: 280 });
          mountCustomPip(
            w,
            video!,
            host!,
            () => emit(),
            () => snap,
          );
          pipWindow = w;
          pipCleanup = () => {
            if (!host || !video) {
              pipWindow = null;
              pipCleanup = null;
              return;
            }
            const wasPlaying = !video.paused && !video.ended;
            const time = Number.isFinite(video.currentTime) ? video.currentTime : 0;
            const wasMuted = video.muted;
            const vol = video.volume;
            if (!host.contains(video)) host.appendChild(video);
            video.muted = wasMuted;
            video.volume = vol;
            if (Math.abs(video.currentTime - time) > 0.5) {
              try {
                video.currentTime = time;
              } catch {}
            }
            if (wasPlaying) {
              const tryPlay = () => video!.play().catch(() => {});
              tryPlay();
              setTimeout(() => {
                if (video && video.paused && !video.ended) tryPlay();
              }, 60);
            }
            pipWindow = null;
            pipCleanup = null;
          };
          w.addEventListener("pagehide", pipCleanup, { once: true });
          return true;
        } catch (e) {
          DOCUMENT_PIP_KNOWN_BROKEN = true;
          console.warn("[html5] document PiP unsupported in this host, using native PiP", e);
          return false;
        }
      };

      const useDocPip = await tryDocumentPip();
      if (useDocPip) return;

      const v = video as HTMLVideoElement & {
        requestPictureInPicture?: () => Promise<PictureInPictureWindow>;
        disablePictureInPicture?: boolean;
      };
      if (v.disablePictureInPicture) v.disablePictureInPicture = false;
      if (typeof v.requestPictureInPicture === "function") {
        try {
          await v.requestPictureInPicture();
        } catch (e) {
          console.warn("[html5] native PiP failed", e);
        }
      }
    },
    async exitPiP() {
      if (pipWindow) {
        try {
          pipWindow.close();
        } catch {}
        if (pipCleanup) pipCleanup();
      }
      const d = document as Document & { exitPictureInPicture?: () => Promise<void> };
      if (typeof d.exitPictureInPicture === "function") {
        await d.exitPictureInPicture().catch(() => {});
      }
    },
    async requestFullscreen() {
      if (!host) return;
      if (typeof host.requestFullscreen === "function") {
        await host.requestFullscreen().catch(() => {});
      }
    },
    async exitFullscreen() {
      if (typeof document.exitFullscreen === "function") {
        await document.exitFullscreen().catch(() => {});
      }
    },
    capabilities(): PlayerCapabilities {
      const nativePiP =
        "pictureInPictureEnabled" in document ? document.pictureInPictureEnabled : false;
      const docPiP = "documentPictureInPicture" in window;
      return {
        engine: "html5",
        pictureInPicture: !!nativePiP || docPiP,
        airplay:
          typeof (window as { WebKitPlaybackTargetAvailabilityEvent?: unknown })
            .WebKitPlaybackTargetAvailabilityEvent !== "undefined",
        chromecast: false,
        hdrPassthrough: false,
        hardwareDecode: true,
      };
    },
    subscribe(l) {
      listeners.add(l);
      l({ ...snap });
      return () => {
        listeners.delete(l);
      };
    },
    destroy() {
      stopProcessor();
      mediaRevision += 1;
      mainSubtitleSelection.invalidate();
      secondarySubtitleSelection.invalidate();
      cancelPendingTranslations();
      finishPlaybackTrace(activeTraceId, "aborted");
      activeTraceId = null;
      stopCueTicker();
      disposeSubtitleTracks();
      activeSubId = null;
      if (hls) {
        try {
          hls.destroy();
        } catch {}
        hls = null;
      }
      teardownTs();
      if (pipWindow) {
        try {
          pipWindow.close();
        } catch {}
        pipWindow = null;
        pipCleanup = null;
      }
      if (mediaSessionBound && "mediaSession" in navigator) {
        try {
          const ms = navigator.mediaSession;
          ms.setActionHandler("play", null);
          ms.setActionHandler("pause", null);
          ms.setActionHandler("seekbackward", null);
          ms.setActionHandler("seekforward", null);
          ms.setActionHandler("seekto", null);
          ms.metadata = null;
        } catch {}
        mediaSessionBound = false;
      }
      unbind();
      if (video) {
        try {
          video.pause();
          while (video.firstChild) video.removeChild(video.firstChild);
          video.removeAttribute("src");
          video.load();
        } catch {}
      }
      if (video && video.parentElement) {
        video.parentElement.removeChild(video);
      }
      video = null;
      host = null;
      listeners.clear();
    },
  };
}
