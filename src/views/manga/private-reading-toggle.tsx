import { ShieldCheck } from "lucide-react";
import { useT } from "@/lib/i18n";
import { setPrivateReading, usePrivateReading } from "@/lib/manga/private-reading";

export function PrivateReadingToggle({ activeOnly = false }: { activeOnly?: boolean }) {
  const t = useT();
  const active = usePrivateReading();
  if (activeOnly && !active) return null;
  return (
    <button
      type="button"
      aria-pressed={active}
      aria-label={t("Private reading")}
      title={t(
        "Reading history, trackers and manga Discord presence are paused. Existing history and cached images are not removed.",
      )}
      onClick={() => setPrivateReading(!active)}
      className={`inline-flex h-10 shrink-0 items-center gap-2 rounded-lg border px-3 text-[13px] font-medium transition-colors active:scale-[0.98] ${active ? "border-accent/40 bg-accent/15 text-accent hover:bg-accent/20" : "border-edge-soft bg-elevated/40 text-ink hover:bg-elevated/70"}`}
    >
      <ShieldCheck size={17} strokeWidth={2} />
      {t("Private reading")}
    </button>
  );
}

export function PrivateReadingIndicator() {
  const active = usePrivateReading();
  if (!active) return null;
  return (
    <div className="mb-4 flex justify-end">
      <PrivateReadingToggle activeOnly />
    </div>
  );
}
