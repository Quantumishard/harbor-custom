import { Check } from "lucide-react";
import { useT } from "@/lib/i18n";
import type { SmartPlan } from "@/lib/player/smart-picture";
import { useSmartPictureStatus } from "@/lib/player/smart-picture-status";
import type { Anime4kChoice } from "@/views/player/hooks/use-anime4k";
import { KeyChips } from "./hotkey-label";

const SIZE: Record<NonNullable<SmartPlan["tier"]>, string> = {
  SD: "SD",
  HD: "720p",
  FHD: "1080p",
  "2K": "1440p",
  "4K": "4K",
  "8K": "8K",
};

/** Smart picture has a chain on the video right now. */
export function useSmartPictureRunning(): boolean {
  const plan = useSmartPictureStatus();
  return !!plan && (plan.chain.length > 0 || plan.anime4k !== null);
}

/** One line on what Smart picture picked, in the viewer's words. */
export function useSmartPictureSummary(plan: SmartPlan | null): string {
  const t = useT();
  if (!plan || plan.tier === null) return t("Waiting for the video's size");
  if (plan.tier === "8K") return t("8K video: nothing to add");
  if (plan.missing.length > 0) return t("Shader files are missing. Open Settings, Shaders.");
  const what = plan.content === "anime" ? t("Anime") : t("Film or series");
  // Named from the chain: two strengths can run the same one.
  const runs: Record<SmartPlan["what"], string> = {
    full: t("Full chain"),
    lighter: t("Lighter upscaler"),
    "no-upscaler": t("No upscaler"),
    sharpen: t("Sharpen only"),
    anime4k: t("Anime4K"),
    "anime4k-fast": t("Anime4K, fast"),
    none: t("Off"),
  };
  return [what, SIZE[plan.tier], runs[plan.what]].join(" · ");
}

/**
 * What both shader menus show while Smart picture is in charge: what it picked
 * for this video, and Auto or Off for this title.
 */
export function SmartPictureMenu({
  mode,
  onMode,
}: {
  mode: Anime4kChoice;
  onMode: (m: Anime4kChoice) => void;
}) {
  const t = useT();
  const summary = useSmartPictureSummary(useSmartPictureStatus());
  const options: Array<{ id: Anime4kChoice; label: string }> = [
    { id: "auto", label: t("Auto") },
    { id: "off", label: t("Off") },
  ];
  const current = mode === "off" ? "off" : "auto";
  return (
    <>
      <div className="flex items-center justify-between gap-2 px-3 pt-1 text-[10.5px] font-semibold uppercase tracking-[0.18em] text-ink-subtle">
        <span>{t("Smart picture")}</span>
        <KeyChips ids={["playerAnime4kToggle"]} />
      </div>
      <div className="px-3 pb-1.5 pt-0.5 text-[11.5px] leading-snug text-ink-subtle">{summary}</div>
      <div className="mb-1 flex flex-col gap-0.5">
        {options.map((o) => {
          const sel = o.id === current;
          return (
            <button
              key={o.id}
              onClick={() => onMode(o.id)}
              className={`flex h-9 w-full items-center justify-between rounded-lg px-3 text-start text-[13.5px] transition-colors ${
                sel
                  ? "bg-elevated text-ink ring-1 ring-edge"
                  : "text-ink-muted hover:bg-canvas/55 hover:text-ink"
              }`}
            >
              <span className={sel ? "font-medium" : ""}>{o.label}</span>
              <span className="flex items-center gap-2">
                <KeyChips ids={[o.id === "auto" ? "playerAnime4kOn" : "playerAnime4kOff"]} />
                {sel && <Check size={15} strokeWidth={2.6} className="text-accent" />}
              </span>
            </button>
          );
        })}
      </div>
      <div className="px-3 py-2 text-[11.5px] leading-snug text-ink-subtle">
        {t("Switch Smart picture off in Settings, Shaders to choose shaders yourself.")}
      </div>
    </>
  );
}
