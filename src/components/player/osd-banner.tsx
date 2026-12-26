import { useEffect, useState, memo } from "react";
import {
  Captions,
  Gauge,
  SlidersHorizontal,
  Terminal,
  Volume2,
  type LucideIcon,
} from "lucide-react";
import { ThreeLiquidGlassSurface } from "@/components/ThreeLiquidGlassSurface";
import { JAKARTA, type VolumeHudPosition } from "./volume-indicator";

const POSITION_CLASS: Record<VolumeHudPosition, string> = {
  center: "left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2",
  top: "left-1/2 top-9 -translate-x-1/2",
  "top-left": "left-6 top-9",
  "top-right": "right-6 top-9",
};

function pickOsdIcon(text: string): LucideIcon {
  const lower = text.toLowerCase();
  if (/\b(volume|mute|audio)\b/.test(lower)) return Volume2;
  if (/\b(speed|rate)\b/.test(lower)) return Gauge;
  if (/\b(sub|subtitle|subtitles|sid)\b/.test(lower)) return Captions;
  if (/\b(shader|tone|gamma|contrast|brightness|saturation|aspect|panscan|hdr)\b/.test(lower)) {
    return SlidersHorizontal;
  }
  return Terminal;
}

function splitOsdMessage(text: string): { title: string; value: string } {
  const idx = text.indexOf(":");
  if (idx > 0 && idx < 28) {
    const label = text.slice(0, idx).trim();
    const val = text.slice(idx + 1).trim();
    if (label && val) {
      return { title: label, value: val };
    }
  }
  return { title: "MPV", value: text };
}

function isRawCommand(s: string): boolean {
  // Only filter out unparsed command templates
  return /^\s*(cycle-values|show-text|set|add|cycle)\s+["']/i.test(s);
}

function isStatsPage(s: string): boolean {
  if (!s || s.length < 30) return false;
  return /Selected Tracks Info|Tracks Info|Extended Frame Timings|Frame Timings|Cache Info|Cache Statistics|Packet-Queue|Active Key Bindings|Internal stuff|Demuxer ID|Program ID|Hardware Decode/i.test(
    s,
  );
}

export const OsdBanner = memo(function OsdBanner({
  text,
  seq,
  position = "top",
}: {
  text?: string | null;
  seq?: number;
  position?: VolumeHudPosition;
}) {
  const [visibleText, setVisibleText] = useState<string | null>(null);
  const [eventSeq, setEventSeq] = useState(0);

  useEffect(() => {
    const handleStatsOpen = () => setVisibleText(null);
    window.addEventListener("harbor:toggle-stats-page", handleStatsOpen);
    return () => window.removeEventListener("harbor:toggle-stats-page", handleStatsOpen);
  }, []);

  useEffect(() => {
    const handleOsd = (e: Event) => {
      const customEvent = e as CustomEvent<string>;
      if (customEvent.detail) {
        const clean = customEvent.detail.replace(/\{[^}]+\}/g, "").trim();
        if (clean && !isRawCommand(clean)) {
          setVisibleText(clean);
          setEventSeq((n) => n + 1);
        }
      }
    };
    window.addEventListener("harbor:osd", handleOsd);
    return () => window.removeEventListener("harbor:osd", handleOsd);
  }, []);

  useEffect(() => {
    if (!text) {
      setVisibleText(null);
      return;
    }
    // Strip ASS formatting tags if present, e.g. {\an7}, {\b1}, etc.
    const clean = text.replace(/\{[^}]+\}/g, "").trim();
    if (!clean || isRawCommand(clean)) {
      setVisibleText(null);
      return;
    }

    setVisibleText(clean);
  }, [text, seq]);

  useEffect(() => {
    if (!visibleText) return;

    // Dynamically adjust auto-fade duration based on output size/lines
    const normalized = visibleText.replace(/\\n/g, "\n").replace(/\\N/g, "\n");
    const lineCount = normalized.split(/\r?\n/).filter((l) => l.trim().length > 0).length;
    const duration = Math.min(8000, Math.max(2600, lineCount * 700));

    const timer = window.setTimeout(() => {
      setVisibleText(null);
    }, duration);

    return () => {
      window.clearTimeout(timer);
    };
  }, [visibleText, seq, eventSeq]);

  const activeText = visibleText && !isStatsPage(visibleText) ? visibleText : "";
  const isVisible = activeText.length > 0;
  const normalized = activeText.replace(/\\n/g, "\n").replace(/\\N/g, "\n").replace(/\\t/g, "  ");
  const rawLines = normalized.split(/\r?\n/);
  const isMultiLine = rawLines.length > 1 || normalized.length > 65;

  const Icon = pickOsdIcon(normalized);

  if (isMultiLine) {
    return (
      <div
        role="status"
        aria-live="polite"
        className={`pointer-events-none absolute z-40 w-max min-w-64 max-w-[min(36rem,calc(100%-3rem))] select-none ${POSITION_CLASS[position]}`}
      >
        <ThreeLiquidGlassSurface
          radius="20px"
          shaderRadius={0.22}
          intensity={0.1}
          causticsStrength={0.8}
          refractionStrength={1.42}
          lensStrength={1.05}
          motionSpeed={0.5}
          interactive={false}
          alwaysActive
          backdropBlur
          defaultStyle={{ backgroundColor: "rgba(8,12,18,0.45)" }}
          style={{
            overflow: "hidden",
            transition: "opacity 200ms ease-out",
            boxShadow:
              "inset 0 1px 0 rgba(255,255,255,0.18), inset 0 -1px 0 rgba(80,150,225,0.07), 0 22px 58px -22px rgba(0,0,0,0.90)",
          }}
          className={`harbor-together-surface relative w-full rounded-xl border border-white/[0.15] transition-opacity duration-200 ease-out ${
            isVisible ? "opacity-100" : "opacity-0"
          }`}
          contentClassName="flex max-h-[65vh] flex-col gap-2 overflow-y-auto px-4 py-3 text-white [text-shadow:0_1px_2px_rgba(0,0,0,0.68)]"
        >
          <div className="flex items-center gap-2.5 border-b border-white/[0.12] pb-2">
            <Icon size={18} strokeWidth={2.1} className="shrink-0 text-white/95" />
            <span
              className="text-[12px] font-semibold uppercase tracking-[0.18em] text-white/90"
              style={{ fontFamily: JAKARTA }}
            >
              MPV
            </span>
          </div>
          <div className="flex flex-col gap-0.5 font-mono text-[12px] leading-relaxed text-white/92 tabular-nums">
            {rawLines.map((line, idx) => (
              <div key={idx} className="whitespace-pre-wrap">
                {line || "\u00A0"}
              </div>
            ))}
          </div>
        </ThreeLiquidGlassSurface>
      </div>
    );
  }

  const { title, value } = splitOsdMessage(normalized);

  return (
    <div
      role="status"
      aria-live="polite"
      className={`pointer-events-none absolute z-40 w-max max-w-[min(30rem,calc(100%-3rem))] select-none ${POSITION_CLASS[position]}`}
    >
      <ThreeLiquidGlassSurface
        radius="20px"
        shaderRadius={0.28}
        intensity={0.1}
        causticsStrength={0.8}
        refractionStrength={1.42}
        lensStrength={1.05}
        motionSpeed={0.5}
        interactive={false}
        alwaysActive
        backdropBlur
        defaultStyle={{ backgroundColor: "rgba(8,12,18,0.35)" }}
        style={{
          overflow: "hidden",
          transition: "opacity 200ms ease-out",
          boxShadow:
            "inset 0 1px 0 rgba(255,255,255,0.18), inset 0 -1px 0 rgba(80,150,225,0.07), 0 22px 58px -22px rgba(0,0,0,0.90)",
        }}
        className={`harbor-together-surface relative w-full rounded-xl border border-white/[0.15] transition-opacity duration-200 ease-out ${
          isVisible ? "opacity-100" : "opacity-0"
        }`}
        contentClassName="flex w-full items-center gap-3 py-2.5 ps-3.5 pe-4 text-white [text-shadow:0_1px_2px_rgba(0,0,0,0.68)]"
      >
        <span className="flex shrink-0 items-center justify-center text-white/95">
          <Icon size={22} strokeWidth={2.1} />
        </span>
        <span className="flex min-w-0 flex-1 items-baseline gap-3">
          <span
            className="shrink-0 text-[13px] font-semibold uppercase leading-snug tracking-[0.16em] text-white/80"
            style={{ fontFamily: JAKARTA }}
          >
            {isVisible ? title : ""}
          </span>
          <span
            className="min-w-0 break-words text-[15px] font-semibold tabular-nums leading-snug text-white"
            style={{ fontFamily: JAKARTA }}
          >
            {isVisible ? value : ""}
          </span>
        </span>
      </ThreeLiquidGlassSurface>
    </div>
  );
});
