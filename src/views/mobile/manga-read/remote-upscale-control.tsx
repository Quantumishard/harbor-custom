import { Sparkles } from "lucide-react";
import { useT } from "@/lib/i18n";
import type { RemoteMangaUpscaleMode } from "@/lib/remote/protocol";
import { useMobileRemote } from "../mobile-remote";

const OPTIONS: { value: RemoteMangaUpscaleMode; label: string }[] = [
  { value: "off", label: "Off" },
  { value: "fast", label: "Fast" },
  { value: "best", label: "MangaJaNai" },
];

/** The host snapshot is authoritative; a phone never enables a separate local upscaler. */
export function RemoteUpscaleControl({ compact = false }: { compact?: boolean }) {
  const { snapshot, connected, sendCommand } = useMobileRemote();
  const t = useT();
  const mode = snapshot.manga?.upscaleMode;
  const models = snapshot.manga?.upscaleModels;
  if (!mode) return null;
  return (
    <section
      className={
        compact
          ? "flex min-w-0 flex-col gap-1.5 rounded-2xl bg-elevated/85 px-3 py-2"
          : "flex flex-col gap-2"
      }
    >
      <span
        className={
          compact
            ? "flex items-center gap-1.5 text-xs font-semibold text-ink-muted"
            : "flex items-center gap-1.5 px-1 text-xs font-semibold uppercase tracking-[0.1em] text-ink-subtle"
        }
      >
        <Sparkles size={14} /> {t("Upscaling")}
      </span>
      <div role="group" aria-label={t("Upscaling")} className="flex min-w-0 gap-1">
        {OPTIONS.map(({ value, label }) => (
          <button
            key={value}
            type="button"
            disabled={!connected || (value !== "off" && models !== undefined && !models[value])}
            aria-label={t(label)}
            aria-pressed={mode === value}
            onClick={() => sendCommand({ action: "mangaSetUpscale", mode: value })}
            className={`${compact ? "h-8 px-2.5 text-xs" : "h-11 flex-1 px-3 text-sm"} rounded-xl font-semibold disabled:opacity-50 ${mode === value ? "bg-accent text-canvas" : "bg-surface text-ink-muted"}`}
          >
            {t(label)}
          </button>
        ))}
      </div>
    </section>
  );
}
