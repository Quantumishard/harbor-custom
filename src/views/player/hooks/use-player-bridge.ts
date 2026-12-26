import { AUTOMATIC_SUBTITLE_BUFFER_SEC } from "@/lib/subtitles/autoload";
import { androidPlaybackEngine } from "@/lib/devices/processing";
import { useEffect, useMemo, useRef, useState, type RefObject } from "react";
import {
  emptySnapshot,
  initialPlayerSnapshot,
  type PlayerBridge,
  type PlayerSnapshot,
} from "@/lib/player/bridge";
import { probeMpv } from "@/lib/player/mpv";
import { externalMpvEnabled } from "@/lib/player/external-mpv";
import { mergeMpvOptions } from "@/lib/player/mpv-tuning";
import { anime4kPackComplete, repairAnime4kPack } from "@/lib/anime4k";
import { anime4kWantedFor, fullShaderChain, type Anime4kChoice } from "./use-anime4k";
import { generalShaderKey, shaderCompanionOptions } from "@/lib/player/shader-chain";
import type { PlayerSrc } from "@/lib/view";
import type { Settings } from "@/lib/settings";
import { setPlaybackClock, setPlaybackStatus } from "@/lib/player/playback-clock";
import { isLinuxDesktop, isMacDesktop, usesAndroidMpv, isWeb } from "@/lib/platform";
import { mpvWindowPolicy } from "@/lib/player/mpv-window-policy";
import { isLivePlaybackSrc } from "@/lib/player/live-src";
import { readEmbedRect } from "@/lib/player/embed-rect";
import { svpEnsureRunning, svpStatus } from "@/lib/svp";
import { isSvpActiveForMedia } from "@/lib/player/svp-policy";
import { ensureNativeMemory } from "@/lib/native-memory";
import { isLocalEngineUrl } from "@/lib/stremio-server";
import { withoutInitialBufferGate } from "@/lib/player/buffer-profile";
import { mpvDiskCache } from "@/lib/player/disk-cache";
import { pickBridge } from "../player-utils";

function snapChangedIgnoringClock(a: PlayerSnapshot, b: PlayerSnapshot): boolean {
  return (
    a.status !== b.status ||
    a.processor !== b.processor ||
    a.buffering !== b.buffering ||
    a.firstFrameReady !== b.firstFrameReady ||
    (b.firstFrameReady &&
      a.bufferedSec >= AUTOMATIC_SUBTITLE_BUFFER_SEC !==
        b.bufferedSec >= AUTOMATIC_SUBTITLE_BUFFER_SEC) ||
    a.durationSec !== b.durationSec ||
    a.volume !== b.volume ||
    a.muted !== b.muted ||
    a.rate !== b.rate ||
    a.audioTracks !== b.audioTracks ||
    a.subtitleTracks !== b.subtitleTracks ||
    a.discoveringCaptions !== b.discoveringCaptions ||
    a.pictureSubtitlesOnly !== b.pictureSubtitlesOnly ||
    a.chapters !== b.chapters ||
    a.subDelaySec !== b.subDelaySec ||
    a.audioDelaySec !== b.audioDelaySec ||
    a.subtitleFps !== b.subtitleFps ||
    a.subText !== b.subText ||
    a.subStartSec !== b.subStartSec ||
    a.secondarySubText !== b.secondarySubText ||
    a.noAudio !== b.noAudio ||
    a.audioNormalize !== b.audioNormalize ||
    a.videoWidth !== b.videoWidth ||
    a.videoHeight !== b.videoHeight ||
    a.videoSourceWidth !== b.videoSourceWidth ||
    a.videoSourceHeight !== b.videoSourceHeight ||
    a.hdrGamma !== b.hdrGamma ||
    a.errorMessage !== b.errorMessage ||
    a.errorCode !== b.errorCode
  );
}

export function usePlayerBridge(params: {
  bridgeRef: RefObject<PlayerBridge | null>;
  videoMountRef: RefObject<HTMLDivElement | null>;
  src: PlayerSrc;
  settings: Settings;
}) {
  const { bridgeRef, videoMountRef, src, settings } = params;

  const [snap, setSnap] = useState<PlayerSnapshot>(initialPlayerSnapshot);
  const prevSnapRef = useRef<PlayerSnapshot>(emptySnapshot);
  const [engine, setEngine] = useState<"html5" | "mpv">("html5");
  const [autoFallbackTried, setAutoFallbackTried] = useState(false);

  const linuxHdrRequested =
    isLinuxDesktop() && !settings.playerHdrToSdr && settings.playerLinuxEmbeddedHdr;
  const [linuxHdrAvailable, setLinuxHdrAvailable] = useState<boolean | null>(null);
  useEffect(() => {
    if (!linuxHdrRequested || linuxHdrAvailable !== null) return;
    let active = true;
    void probeMpv().then((p) => {
      if (active) setLinuxHdrAvailable(p.linux_embedded_hdr_experimental === true);
    });
    return () => {
      active = false;
    };
  }, [linuxHdrRequested, linuxHdrAvailable]);
  const linuxHdrPending = linuxHdrRequested && linuxHdrAvailable === null;
  const {
    embed: embedActive,
    linuxHdrWindow,
    linuxHdrEmbedded,
  } = mpvWindowPolicy(settings, isLinuxDesktop(), linuxHdrAvailable === true);
  const isLiveLike = isLivePlaybackSrc(src);
  // A running HTML5 bridge owns processor changes, including a return to direct playback.
  const preferred = useMemo(
    () =>
      usesAndroidMpv()
        ? androidPlaybackEngine(settings.playerEngine, { url: src.url, isLive: isLiveLike })
        : settings.playerEngine,
    [settings.playerEngine, src.url, isLiveLike],
  );
  const fallback = autoFallbackTried && settings.playerEngine === "auto";
  const html5 = isWeb() || (preferred === "html5" && !fallback);
  const anime4kWanted = !html5 && anime4kWantedFor(settings, src);
  // mpv only compiles a shader chain whose files it can open, and it drops the
  // rest without a word. Presets that name a kernel the installed pack predates
  // would silently run short, so the gap is filled before the chain is built
  // rather than only when the settings panel happens to be open.
  const anime4kNeeded = anime4kWanted && !!settings.playerAnime4kFolder;
  const [anime4kPack, setAnime4kPack] = useState<boolean | null>(anime4kNeeded ? null : true);
  // Enabling Anime4K after the player mounted still gets the pack checked; the
  // initial state only probes when it was already wanted at mount.
  const anime4kChecked = useRef(anime4kNeeded ? "initial" : "");
  useEffect(() => {
    if (anime4kNeeded && !anime4kChecked.current) {
      anime4kChecked.current = "late";
      setAnime4kPack(null);
    }
  }, [anime4kNeeded]);
  useEffect(() => {
    if (anime4kPack !== null) return;
    let active = true;
    anime4kPackComplete()
      .then((complete) => {
        if (!active) return;
        if (complete) {
          setAnime4kPack(true);
          return;
        }
        // Stay pending while the pack is topped up: starting the bridge first
        // and flipping the flag when the repair lands would restart mpv
        // mid-playback.
        void repairAnime4kPack().then(() => {
          if (active) setAnime4kPack(true);
        });
      })
      .catch(() => {
        if (active) setAnime4kPack(true);
      });
    return () => {
      active = false;
    };
  }, [anime4kPack]);
  const anime4kOn = anime4kWanted && anime4kPack === true;
  // Android applies shader files live through useAnime4k, including late installs.
  const anime4kPending =
    anime4kPack === null && (anime4kChecked.current === "initial" || !usesAndroidMpv());
  const svpRequested = isSvpActiveForMedia(settings, src.meta);
  const [svpRuntimeReady, setSvpRuntimeReady] = useState<boolean | null>(
    isLinuxDesktop() && svpRequested ? null : true,
  );
  useEffect(() => {
    if (!svpRequested || !isLinuxDesktop()) {
      setSvpRuntimeReady(true);
      return;
    }
    let active = true;
    setSvpRuntimeReady(null);
    void svpStatus()
      .then((status) => {
        if (active)
          setSvpRuntimeReady(status.supported && status.ready && status.loadable !== false);
      })
      .catch(() => {
        if (active) setSvpRuntimeReady(false);
      });
    return () => {
      active = false;
    };
  }, [svpRequested, settings.svpVpyPath]);
  const svpPending = svpRequested && svpRuntimeReady === null;
  const svpOn = svpRequested && svpRuntimeReady === true;
  useEffect(() => {
    if (svpOn) void svpEnsureRunning().catch(() => {});
  }, [svpOn]);
  const externalMpv = externalMpvEnabled(settings);
  const chosenEngine =
    isLiveLike && !src.notWebReady && !usesAndroidMpv() ? "html5" : fallback ? "mpv" : preferred;
  const hdrKey = [
    usesAndroidMpv() && settings.playerHdrToSdr,
    settings.mpvTweaks?.["inverse-tone-mapping"],
  ].join(",");
  // Updates for an HTML5 processor switch its HLS stream in place. Rebuilding
  // the bridge would discard the active subtitle selection and playback clock.
  const bridgeKey =
    html5 && !externalMpv
      ? "html5"
      : usesAndroidMpv()
        ? `android|${hdrKey}`
        : `${chosenEngine}|${hdrKey}|${anime4kOn}|${embedActive}|${linuxHdrWindow}|${linuxHdrEmbedded}|${anime4kOn ? settings.playerAnime4kShaders.join(",") : ""}|${generalShaderKey(settings)}|${svpOn}|${svpOn ? settings.svpVpyPath : ""}|${externalMpv ? `ext:${settings.playerExternalMpvPath}:${settings.playerExternalMpvArgs}` : ""}`;
  const [bridgeReady, setBridgeReady] = useState(false);
  useEffect(() => {
    if (svpPending || anime4kPending || linuxHdrPending) return;
    const host = videoMountRef.current;
    if (!host) return;
    let cancelled = false;
    let off: (() => void) | null = null;
    let bridge: PlayerBridge | null = null;
    setBridgeReady(false);
    (async () => {
      const want = chosenEngine;
      const getEmbedRect = () => readEmbedRect(videoMountRef.current);
      // Size manual buffer modes from the real machine, not the fallback.
      await ensureNativeMemory();
      let inputConfLine = "";
      if (
        !usesAndroidMpv() &&
        settings.mpvInputConf?.trim() &&
        typeof window !== "undefined" &&
        "__TAURI_INTERNALS__" in window
      ) {
        try {
          const { invoke } = await import("@tauri-apps/api/core");
          const confPath = await invoke<string>("mpv_write_input_conf", {
            content: settings.mpvInputConf,
          });
          inputConfLine = `input-conf=${confPath}`;
        } catch (e) {
          console.warn("[mpv] write input.conf failed", e);
        }
      }
      const mergedExtraOptions = [
        mergeMpvOptions(settings, svpOn, { anime4k: anime4kOn }),
        shaderCompanionOptions(settings),
        inputConfLine,
      ]
        .filter(Boolean)
        .join("\n");
      const playerExtraOptions = isLocalEngineUrl(src.url)
        ? withoutInitialBufferGate(mergedExtraOptions)
        : mergedExtraOptions;
      const { bridge: choose, engine: chosen } = await pickBridge(want, src.notWebReady === true, {
        anime4k: anime4kOn,
        hdrToSdr: settings.playerHdrToSdr,
        linuxEmbeddedHdr: linuxHdrEmbedded,
        rtxHdr: settings.playerRtxHdr && !settings.playerHdrToSdr && !svpOn,
        rtxVsr: settings.playerRtxVsr && !svpOn,
        embed: embedActive,
        d3d11Flip: settings.playerD3d11Flip,
        renderer: settings.mpvRenderer,
        volumeBoostMax: settings.volumeBoostMax,
        forceYuv420p: settings.mpvForceYuv420p && !linuxHdrWindow && !linuxHdrEmbedded,
        anime4kShaders: fullShaderChain(
          settings,
          src,
          (settings.playerAnime4kOverride as Anime4kChoice) || "auto",
        ),
        macEdr: isMacDesktop() && embedActive && settings.playerMacEdr && !settings.playerHdrToSdr,
        separateDisplay:
          settings.playerSeparateDisplay.mode === "explicit"
            ? settings.playerSeparateDisplay.monitor
            : null,
        separateCoverTaskbar: settings.playerSeparateCoverTaskbar,
        extraOptions: playerExtraOptions,
        advancedOptions: settings.mpvExtraOptions,
        diskCache: mpvDiskCache(settings),
        getEmbedRect,
        external: externalMpv
          ? {
              binary: settings.playerExternalMpvPath,
              args: settings.playerExternalMpvArgs,
              title: [src.title, src.subtitle].filter(Boolean).join(" - "),
            }
          : null,
      });
      if (cancelled) return;
      bridge = choose;
      bridge.attach(host);
      bridgeRef.current = bridge;
      setEngine(chosen);
      off = bridge.subscribe((s) => {
        setPlaybackClock(s.positionSec, s.bufferedSec);
        setPlaybackStatus(s.status);
        if (snapChangedIgnoringClock(prevSnapRef.current, s)) {
          prevSnapRef.current = s;
          setSnap(s);
        }
      });
      setBridgeReady(true);
    })();
    return () => {
      cancelled = true;
      setBridgeReady(false);
      off?.();
      bridge?.destroy();
      bridgeRef.current = null;
      setPlaybackClock(0, 0);
      setPlaybackStatus("idle");
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bridgeKey, svpPending, anime4kPending, linuxHdrPending]);

  useEffect(() => {
    if (engine !== "html5") return;
    if (autoFallbackTried) return;
    if (settings.playerEngine !== "auto") return;
    if (snap.errorCode !== "decode" && snap.errorCode !== "codec" && !snap.noAudio) return;
    // Android's mpv is part of the app and has no desktop probe to answer.
    if (usesAndroidMpv()) {
      setAutoFallbackTried(true);
      return;
    }
    (async () => {
      const probe = await probeMpv();
      if (probe.available) setAutoFallbackTried(true);
    })();
  }, [engine, autoFallbackTried, snap.errorCode, snap.noAudio, settings.playerEngine]);

  useEffect(() => {
    if (!bridgeReady || engine !== "mpv") return;
    bridgeRef.current?.setHdrToSdr?.(
      settings.playerHdrToSdr,
      settings.playerDisplayPanel === "oled",
    );
  }, [bridgeReady, engine, settings.playerHdrToSdr, settings.playerDisplayPanel, bridgeRef]);

  return { snap, engine, bridgeReady, bridgeKey, embedActive, svpActive: svpOn };
}
