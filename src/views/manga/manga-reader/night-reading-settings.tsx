import { useT } from "@/lib/i18n";
import { DEFAULT_NIGHT_READING, type NightReadingMode } from "@/lib/manga/night-reading";
import type { NightReadingState } from "@/lib/manga/use-night-reading";
import { Moon, RotateCcw } from "lucide-react";

export function NightReadingSettings({ night }: { night: NightReadingState }) {
  const t = useT();
  const { prefs, active, update } = night;
  const modes: Array<{ mode: NightReadingMode; label: string }> = [
    { mode: "off", label: t("Off") },
    { mode: "on", label: t("On") },
    { mode: "scheduled", label: t("Scheduled") },
  ];
  return (
    <div className="flex w-full min-w-0 flex-col gap-3">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-[14px] font-semibold text-ink">
          <Moon size={17} />
          {t("Night reading")}
        </div>
        <button
          type="button"
          className="flex items-center gap-1 text-xs font-semibold text-ink-subtle hover:text-ink"
          onClick={() => update(DEFAULT_NIGHT_READING)}
        >
          <RotateCcw size={13} />
          {t("Reset")}
        </button>
      </div>
      <div
        role="group"
        aria-label={t("Night reading")}
        className="grid grid-cols-3 gap-1 rounded-xl bg-elevated/60 p-1"
      >
        {modes.map(({ mode, label }) => (
          <button
            key={mode}
            type="button"
            aria-pressed={prefs.mode === mode}
            onClick={() => update({ mode })}
            className={`rounded-lg px-2 py-2 text-xs font-semibold transition-colors ${prefs.mode === mode ? "bg-accent/15 text-accent" : "text-ink-muted hover:text-ink"}`}
          >
            {label}
          </button>
        ))}
      </div>
      <div className="flex flex-col gap-2">
        <label className="flex items-center justify-between gap-2 text-[13px] font-medium text-ink">
          {t("Page brightness")}
          <span className="tabular-nums text-ink-muted">{prefs.brightness}%</span>
        </label>
        <input
          type="range"
          min={20}
          max={100}
          step={5}
          value={prefs.brightness}
          aria-label={t("Page brightness")}
          className="reader-slider w-full"
          onChange={(e) => update({ brightness: Number(e.target.value) })}
        />
      </div>
      <div className="flex flex-col gap-2">
        <label className="flex items-center justify-between gap-2 text-[13px] font-medium text-ink">
          {t("Color warmth")}
          <span className="tabular-nums text-ink-muted">{prefs.warmth}%</span>
        </label>
        <input
          type="range"
          min={0}
          max={100}
          step={5}
          value={prefs.warmth}
          aria-label={t("Color warmth")}
          className="reader-slider w-full"
          onChange={(e) => update({ warmth: Number(e.target.value) })}
        />
      </div>
      <div className="flex items-center justify-between gap-2">
        <span className="text-[13px] font-medium text-ink">{t("Invert colors")}</span>
        <button
          type="button"
          role="switch"
          aria-label={t("Invert colors")}
          aria-checked={prefs.inverted}
          onClick={() => update({ inverted: !prefs.inverted })}
          className={`flex h-6 w-11 shrink-0 items-center rounded-full px-0.5 transition-colors ${prefs.inverted ? "bg-accent" : "bg-raised"}`}
        >
          <span
            className={`h-5 w-5 rounded-full bg-canvas shadow-sm transition-transform ${prefs.inverted ? "translate-x-5 rtl:-translate-x-5" : "translate-x-0"}`}
          />
        </button>
      </div>
      {prefs.mode === "scheduled" && (
        <div className="grid grid-cols-2 gap-3 border-t border-edge-soft pt-3">
          <label className="flex min-w-0 flex-col gap-1 text-xs text-ink-muted">
            {t("Start time")}
            <input
              type="time"
              value={prefs.start}
              required
              className="min-w-0 rounded-lg border border-edge-soft bg-elevated px-2 py-1.5 text-ink"
              onChange={(e) => {
                if (e.target.value) update({ start: e.target.value });
              }}
            />
          </label>
          <label className="flex min-w-0 flex-col gap-1 text-xs text-ink-muted">
            {t("End time")}
            <input
              type="time"
              value={prefs.end}
              required
              className="min-w-0 rounded-lg border border-edge-soft bg-elevated px-2 py-1.5 text-ink"
              onChange={(e) => {
                if (e.target.value) update({ end: e.target.value });
              }}
            />
          </label>
          <span className="col-span-2 text-xs text-ink-subtle">
            {active ? t("Active") : t("Inactive")}
          </span>
        </div>
      )}
      {night.hdr && night.hdr.whiteNits !== null && (
        <label className="flex flex-col gap-2 text-[13px] font-medium text-ink">
          <span className="flex items-center justify-between gap-2">
            {t("HDR white limit for upscaled pages (nits)")}
            <span className="tabular-nums text-ink-muted">{prefs.hdrWhiteNits}</span>
          </span>
          <input
            type="range"
            min={80}
            max={480}
            step={1}
            value={prefs.hdrWhiteNits}
            className="reader-slider w-full"
            onChange={(e) => update({ hdrWhiteNits: Number(e.target.value) })}
          />
          <span className="text-[11.5px] leading-snug text-ink-subtle">
            {t("Applies even when night reading is off.")}
          </span>
        </label>
      )}
      <p className="text-[11.5px] leading-snug text-ink-subtle">
        {t("Only the displayed pages change. Downloads and cached images stay original.")}
      </p>
    </div>
  );
}
