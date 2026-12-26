import { X } from "lucide-react";
import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import type { PlayerSnapshot } from "@/lib/player/bridge";
import { useT } from "@/lib/i18n";
import { smartShaderNames, smartUpscalerName } from "@/lib/player/smart-picture";
import { useSmartPictureStatus } from "@/lib/player/smart-picture-status";
import { useSmartPictureSummary } from "./transport/smart-picture-menu";

const isTauri = typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

type MpvStats = {
  vo?: string;
  interop?: string;
  pixelFormat?: string;
  sourceGamma?: string;
  targetGamma?: string;
  hdrOutput?: string;
  videoBitrate: number | null;
  audioBitrate: number | null;
  frameDropDecoder: number | null;
  frameDropOutput: number | null;
  estimatedFps: number | null;
  videoCodec: string | null;
  audioCodec: string | null;
  hwdec: string | null;
  containerFps: number | null;
  cacheBufferingState: number | null;
};

const EMPTY_STATS: MpvStats = {
  videoBitrate: null,
  audioBitrate: null,
  frameDropDecoder: null,
  frameDropOutput: null,
  estimatedFps: null,
  videoCodec: null,
  audioCodec: null,
  hwdec: null,
  containerFps: null,
  cacheBufferingState: null,
};

async function getProp<T = unknown>(name: string): Promise<T | null> {
  if (!isTauri) return null;
  try {
    const v = await invoke<T>("mpv_get_property", { name });
    return v ?? null;
  } catch {
    return null;
  }
}

export function StatsOverlay({
  snap,
  engine,
  phone = false,
  onClose,
}: {
  snap: PlayerSnapshot;
  engine: "html5" | "mpv";
  phone?: boolean;
  onClose?: () => void;
}) {
  const tr = useT();
  const [stats, setStats] = useState<MpvStats>(EMPTY_STATS);
  const smart = useSmartPictureStatus();
  const smartSummary = useSmartPictureSummary(smart);

  useEffect(() => {
    if (engine !== "mpv") return;
    let cancelled = false;
    let pending = false;
    const tick = async () => {
      if (phone) {
        if (pending || document.hidden) return;
        pending = true;
        try {
          const current = await invoke<Partial<MpvStats>>("play", { request: { action: "stats" } });
          if (!cancelled) setStats({ ...EMPTY_STATS, ...current });
        } catch {
          if (!cancelled) setStats(EMPTY_STATS);
        } finally {
          pending = false;
        }
        return;
      }
      const [vb, ab, fdd, fdo, fps, vc, ac, hw, cfps, cb] = await Promise.all([
        getProp<number>("video-bitrate"),
        getProp<number>("audio-bitrate"),
        getProp<number>("decoder-frame-drop-count"),
        getProp<number>("frame-drop-count"),
        getProp<number>("estimated-vf-fps"),
        getProp<string>("video-codec"),
        getProp<string>("audio-codec"),
        getProp<string>("hwdec-current"),
        getProp<number>("container-fps"),
        getProp<number>("cache-buffering-state"),
      ]);
      if (cancelled) return;
      setStats({
        videoBitrate: vb,
        audioBitrate: ab,
        frameDropDecoder: fdd,
        frameDropOutput: fdo,
        estimatedFps: fps,
        videoCodec: vc,
        audioCodec: ac,
        hwdec: hw,
        containerFps: cfps,
        cacheBufferingState: cb,
      });
    };
    void tick();
    const id = window.setInterval(() => void tick(), 1000);
    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, [engine, phone]);

  const audioTrack = snap.audioTracks.find((t) => t.selected) ?? null;
  const subTrack = snap.subtitleTracks.find((t) => t.selected) ?? null;
  const fps = stats.estimatedFps ?? stats.containerFps;

  // The third entry marks a value that has to be read whole: it wraps instead of being cut.
  const rows: Array<[string, string, boolean?]> = [];
  rows.push([tr("Engine"), engine === "mpv" ? "libmpv" : "HTML5"]);
  rows.push([
    tr("Resolution"),
    snap.videoWidth && snap.videoHeight ? `${snap.videoWidth}×${snap.videoHeight}` : "—",
  ]);
  if (phone) {
    const decode = stats.hwdec === "no" ? tr("Software") : stats.hwdec;
    rows.push([tr("HW decode"), decode || "—", true]);
    if (stats.vo) rows.push([tr("Video output"), stats.vo]);
    if (stats.interop) rows.push([tr("Interop"), stats.interop, true]);
    if (stats.pixelFormat) rows.push([tr("Pixel format"), stats.pixelFormat]);
    rows.push([tr("HDR output"), stats.hdrOutput || "—"]);
    if (stats.sourceGamma) rows.push([tr("Source transfer"), stats.sourceGamma]);
    if (stats.targetGamma) rows.push([tr("Output transfer"), stats.targetGamma]);
  }
  if (fps != null) rows.push([tr("Frame rate"), `${fps.toFixed(2)} fps`]);
  if (stats.videoCodec) rows.push([tr("Video codec"), stats.videoCodec]);
  if (stats.audioCodec) rows.push([tr("Audio codec"), stats.audioCodec]);
  if (!phone && stats.hwdec) rows.push([tr("HW decode"), stats.hwdec]);
  if (stats.videoBitrate != null)
    rows.push([tr("Video bitrate"), formatBitrate(stats.videoBitrate)]);
  if (stats.audioBitrate != null)
    rows.push([tr("Audio bitrate"), formatBitrate(stats.audioBitrate)]);
  if (stats.frameDropDecoder != null || stats.frameDropOutput != null)
    rows.push([
      tr("Dropped (decode / vo)"),
      `${stats.frameDropDecoder ?? "—"} / ${stats.frameDropOutput ?? "—"}`,
    ]);
  if (stats.cacheBufferingState != null)
    rows.push([tr("Cache buffering"), `${stats.cacheBufferingState.toFixed(0)}%`]);
  rows.push([
    tr("Audio track"),
    audioTrack ? audioTrack.title || audioTrack.lang || audioTrack.id : "—",
  ]);
  rows.push([
    tr("Subtitle track"),
    subTrack ? subTrack.title || subTrack.lang || subTrack.id : tr("Off"),
  ]);
  if (smart) {
    rows.push([tr("Smart picture"), smartSummary, true]);
    const shaders = smartShaderNames(smart);
    if (shaders.length > 0 || smart.anime4k)
      rows.push([tr("Upscaler"), smartUpscalerName(smart) ?? tr("None")]);
    if (shaders.length > 0) rows.push([tr("Shaders"), shaders.join(", "), true]);
  }
  rows.push([tr("Speed"), `${snap.rate.toFixed(2)}×`]);
  rows.push([tr("Volume"), `${Math.round(snap.volume * 100)}%${snap.muted ? tr(" · muted") : ""}`]);

  return (
    <div
      data-phone-stats={phone || undefined}
      onClick={phone ? (event) => event.stopPropagation() : undefined}
      className="pointer-events-none absolute start-6 top-20 z-20 max-w-[320px] animate-fade-in rounded-2xl border border-edge-soft bg-canvas/85 p-4 font-mono text-[11.5px] leading-relaxed text-ink shadow-[0_18px_50px_-15px_rgba(0,0,0,0.7)] backdrop-blur-md"
    >
      {phone ? (
        <div className="mb-1 flex items-center justify-between font-sans text-sm font-semibold">
          {tr("Playback stats")}
          <button
            type="button"
            onClick={onClose}
            aria-label={tr("Hide stats")}
            className="flex h-10 w-10 items-center justify-center rounded-full bg-raised"
          >
            <X size={18} />
          </button>
        </div>
      ) : (
        <p className="mb-2 text-[10px] font-bold uppercase tracking-[0.2em] text-ink-subtle">
          {tr("Playback stats · press I to hide")}
        </p>
      )}
      <dl className="flex flex-col gap-0.5">
        {rows.map(([k, v, whole]) => (
          <div key={k} className="flex items-baseline justify-between gap-4">
            <dt className="shrink-0 text-ink-muted">{k}</dt>
            <dd className={whole || phone ? "break-words text-end" : "truncate text-end"}>{v}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

function formatBitrate(bps: number): string {
  if (bps >= 1_000_000) return `${(bps / 1_000_000).toFixed(2)} Mbps`;
  if (bps >= 1_000) return `${(bps / 1_000).toFixed(0)} kbps`;
  return `${bps.toFixed(0)} bps`;
}
