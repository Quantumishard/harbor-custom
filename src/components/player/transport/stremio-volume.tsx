import { Minus, Plus, Volume2, VolumeX, X } from "lucide-react";
import { isAndroid, isMobilePhoneLayout } from "@/lib/platform";
import { useEffect, useRef, useState } from "react";
import type { PlayerCapabilities, PlayerSnapshot } from "@/lib/player/bridge";
import type { VolumeStyle } from "@/lib/player-chrome";
import { useT } from "@/lib/i18n";
import { useSettings } from "@/lib/settings";
import { Tooltip } from "./tooltip";
import { withHotkey } from "./hotkey-label";
import {
  fractionFromValue,
  NORMAL_FRACTION,
  valueFromFraction,
  VOL_MAX,
  boostColor,
} from "./transport-utils";

export function StremioVolume({
  snap,
  onMute,
  onVolume,
  capabilities,
  style = "slider",
  compact = false,
  active = true,
  onOpenChange,
}: {
  snap: PlayerSnapshot;
  onMute: () => void;
  onVolume: (v: number) => void;
  capabilities: PlayerCapabilities;
  style?: VolumeStyle;
  compact?: boolean;
  active?: boolean;
  onOpenChange?: (open: boolean) => void;
}) {
  const tr = useT();
  const { settings } = useSettings();
  const boostMax = Math.max(1, Math.min(VOL_MAX, settings.volumeBoostMax || 2));
  const phone = isAndroid() && isMobilePhoneLayout();
  const root = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [hover, setHover] = useState(false);
  const [pinned, setPinned] = useState(false);
  // Keep the transport visible while a finger is on the slider.
  useEffect(() => {
    if (!open) return;
    onOpenChange?.(true);
    return () => onOpenChange?.(false);
  }, [open, onOpenChange]);
  useEffect(() => {
    if (!open) return;
    if (!active && !pinned) {
      setOpen(false);
      return;
    }
    const dismiss = (event: Event) => {
      if (event.target instanceof Node && !root.current?.contains(event.target)) setOpen(false);
    };
    const timer = pinned ? undefined : window.setTimeout(() => setOpen(false), 2500);
    document.addEventListener("pointerdown", dismiss, true);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("pointerdown", dismiss, true);
    };
  }, [open, active, pinned]);
  const [barNear, setBarNear] = useState(false);
  const allowBoost = capabilities.engine === "mpv" && boostMax > 1;
  const max = allowBoost ? boostMax : 1;
  const v = snap.muted ? 0 : Math.max(0, Math.min(max, snap.volume));
  const muted = snap.muted || v === 0;
  const trackRef = useRef<HTMLDivElement>(null);
  const fill = allowBoost ? fractionFromValue(v, boostMax) : v;
  const fillPct = fill * 100;
  const boosting = allowBoost && v > 1.001;
  const pct = Math.round(v * 100);

  const setFromClientY = (clientY: number) => {
    const t = trackRef.current;
    if (!t) return;
    const r = t.getBoundingClientRect();
    const f = Math.max(0, Math.min(1, 1 - (clientY - r.top) / r.height));
    const next = allowBoost ? valueFromFraction(f, boostMax) : f;
    onVolume(phone && Math.abs(next - 1) < 0.04 ? 1 : Math.round(Math.min(max, next) * 100) / 100);
  };

  const onPointerDown = (e: React.PointerEvent) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    setPinned(true);
    setFromClientY(e.clientY);
  };
  const onPointerMove = (e: React.PointerEvent) => {
    if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
    setFromClientY(e.clientY);
  };
  const onPointerUp = (e: React.PointerEvent) => {
    e.currentTarget.releasePointerCapture(e.pointerId);
    setPinned(false);
  };

  const onWheel = (e: React.WheelEvent) => {
    e.preventDefault();
    const step = e.shiftKey ? 0.5 : 0.05;
    const next = Math.max(0, Math.min(max, v + (e.deltaY < 0 ? step : -step)));
    onVolume(Math.round(next * 100) / 100);
  };

  const showPopup = (phone ? open : hover || pinned) && style === "slider";
  const barWide = phone || barNear || pinned;
  const breakPct = NORMAL_FRACTION * 100;
  const trackGradient = allowBoost
    ? `linear-gradient(to top, #ffffff 0%, #fde68a ${breakPct * 0.5}%, #f59e0b ${breakPct}%, #dc2626 100%)`
    : "#ffffff";

  if (style === "icon-only") {
    return (
      <Tooltip label={withHotkey(muted ? tr("Unmute") : tr("Mute"), "playerMute")}>
        <button
          type="button"
          onClick={onMute}
          aria-label={muted ? tr("Unmute") : tr("Mute")}
          onWheel={onWheel}
          className="pointer-events-auto flex h-16 w-16 items-center justify-center rounded-xl text-white/90 transition-colors duration-150 hover:bg-white/[0.05]"
        >
          {muted ? (
            <VolumeX size={28} strokeWidth={1.9} />
          ) : (
            <Volume2 size={28} strokeWidth={1.9} />
          )}
        </button>
      </Tooltip>
    );
  }

  if (style === "stepper") {
    const step = (delta: number) => {
      const next = Math.max(0, Math.min(max, v + delta));
      onVolume(Math.round(next * 100) / 100);
    };
    return (
      <div className="pointer-events-auto flex items-center gap-1" onWheel={onWheel}>
        <Tooltip label={withHotkey(muted ? tr("Unmute") : tr("Mute"), "playerMute")}>
          <button
            type="button"
            onClick={onMute}
            aria-label={muted ? tr("Unmute") : tr("Mute")}
            className="flex h-12 w-12 items-center justify-center rounded-xl text-white/90 transition-colors hover:bg-white/[0.05]"
          >
            {muted ? (
              <VolumeX size={26} strokeWidth={1.9} />
            ) : (
              <Volume2 size={26} strokeWidth={1.9} />
            )}
          </button>
        </Tooltip>
        <button
          type="button"
          onClick={() => step(-0.05)}
          aria-label={tr("Volume down")}
          className="flex h-10 w-10 items-center justify-center rounded-xl text-white/85 transition-colors hover:bg-white/[0.05]"
        >
          <Minus size={18} strokeWidth={2.3} />
        </button>
        <span className="min-w-[2.5rem] text-center font-mono text-[13px] tabular-nums text-white/85">
          {pct}%
        </span>
        <button
          type="button"
          onClick={() => step(0.05)}
          aria-label={tr("Volume up")}
          className="flex h-10 w-10 items-center justify-center rounded-xl text-white/85 transition-colors hover:bg-white/[0.05]"
        >
          <Plus size={18} strokeWidth={2.3} />
        </button>
      </div>
    );
  }

  return (
    <div
      ref={root}
      className="pointer-events-auto relative"
      onMouseEnter={() => !phone && setHover(true)}
      onMouseLeave={(e) => {
        if (e.relatedTarget instanceof Node && e.currentTarget.contains(e.relatedTarget)) return;
        setHover(false);
      }}
      onWheel={onWheel}
    >
      {phone ? (
        <button
          type="button"
          aria-label={tr("Volume")}
          aria-expanded={showPopup}
          onClick={() => setOpen((value) => !value)}
          className="flex h-14 w-14 items-center justify-center rounded-full text-white/90 aria-expanded:bg-white/15"
        >
          {showPopup ? <X size={24} /> : muted ? <VolumeX size={26} /> : <Volume2 size={26} />}
        </button>
      ) : showPopup ? (
        <button
          type="button"
          onClick={onMute}
          aria-label={muted ? tr("Unmute") : tr("Mute")}
          className="pointer-events-auto flex h-16 w-16 items-center justify-center rounded-xl text-white/90 transition-colors duration-150 hover:bg-white/[0.05]"
        >
          {muted ? (
            <VolumeX size={28} strokeWidth={1.9} />
          ) : (
            <Volume2 size={28} strokeWidth={1.9} />
          )}
        </button>
      ) : (
        <Tooltip label={withHotkey(muted ? tr("Unmute") : tr("Mute"), "playerMute")}>
          <button
            type="button"
            onClick={onMute}
            aria-label={muted ? tr("Unmute") : tr("Mute")}
            className="pointer-events-auto flex h-16 w-16 items-center justify-center rounded-xl text-white/90 transition-colors duration-150 hover:bg-white/[0.05]"
          >
            {muted ? (
              <VolumeX size={28} strokeWidth={1.9} />
            ) : (
              <Volume2 size={28} strokeWidth={1.9} />
            )}
          </button>
        </Tooltip>
      )}
      <div
        aria-hidden={!showPopup}
        className={`absolute bottom-full left-1/2 z-10 flex origin-bottom -translate-x-1/2 flex-col items-center border border-white/12 bg-black/85 ${phone ? "rounded-[24px] px-1 pt-3 pb-1" : "rounded-xl px-3 py-4"} shadow-[0_18px_50px_rgba(0,0,0,0.7)] backdrop-blur-md transition-[opacity,transform] duration-200 ease-out ${
          showPopup ? "scale-100 opacity-100" : "pointer-events-none scale-90 opacity-0"
        }`}
      >
        {phone && (
          <span
            className="mb-4 text-sm font-semibold tabular-nums"
            style={{ color: boostColor(v, boostMax) }}
          >
            {pct}%
          </span>
        )}
        <div
          ref={trackRef}
          role={phone ? "slider" : undefined}
          tabIndex={phone && showPopup ? 0 : undefined}
          aria-label={phone ? tr("Volume") : undefined}
          aria-orientation={phone ? "vertical" : undefined}
          aria-valuemin={phone ? 0 : undefined}
          aria-valuemax={phone ? Math.round(max * 100) : undefined}
          aria-valuenow={phone ? pct : undefined}
          onKeyDown={
            phone
              ? (e) => {
                  if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
                  e.preventDefault();
                  e.stopPropagation();
                  onVolume(
                    Math.max(0, Math.min(max, (pct + (e.key === "ArrowUp" ? 5 : -5)) / 100)),
                  );
                }
              : undefined
          }
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
          onLostPointerCapture={() => setPinned(false)}
          onMouseEnter={() => setBarNear(true)}
          onMouseLeave={() => setBarNear(false)}
          className={`relative flex ${phone ? "h-[clamp(100px,32dvh,200px)] w-12" : compact ? "h-32 w-7" : "h-44 w-9"} cursor-pointer touch-none items-stretch justify-center`}
        >
          <div
            className="relative self-stretch rounded-full bg-white/25 transition-[width] duration-150 ease-out"
            style={{ width: barWide ? "13px" : "6px" }}
          >
            <div
              className="pointer-events-none absolute inset-x-0 bottom-0 rounded-full"
              style={{
                height: `${fillPct}%`,
                background: phone ? boostColor(v, boostMax) : trackGradient,
              }}
            />
            {phone && allowBoost && (
              <div
                className="absolute inset-x-0 h-0.5 bg-black/40"
                style={{ bottom: `${breakPct}%` }}
              />
            )}
            <div
              className="pointer-events-none absolute left-1/2 -translate-x-1/2 translate-y-1/2 rounded-full border-[2px] border-white bg-white shadow-[0_2px_8px_rgba(0,0,0,0.65)] transition-[width,height] duration-150 ease-out"
              style={{
                width: barWide ? "21px" : "15px",
                height: barWide ? "21px" : "15px",
                bottom: `${fillPct}%`,
                backgroundColor: boosting ? boostColor(v, boostMax) : "#ffffff",
              }}
            />
          </div>
        </div>
        {phone ? (
          <button
            type="button"
            tabIndex={showPopup ? 0 : -1}
            aria-label={muted ? tr("Unmute") : tr("Mute")}
            className="mt-3 flex size-12 items-center justify-center rounded-full text-white/90 active:bg-white/10"
            onClick={() => {
              if (snap.volume === 0) onVolume(1);
              else onMute();
              setOpen(false);
            }}
          >
            {muted ? <VolumeX size={22} /> : <Volume2 size={22} />}
          </button>
        ) : (
          <div
            className="mt-2 text-[11.5px] font-semibold leading-none tabular-nums transition-colors"
            style={{ color: boosting ? boostColor(v, boostMax) : "rgba(255,255,255,0.92)" }}
          >
            {pct}%
          </div>
        )}
      </div>
    </div>
  );
}
