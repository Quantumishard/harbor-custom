import { Eye } from "lucide-react";
import { HoverTooltip } from "@/components/hover-tooltip";
import { useT } from "@/lib/i18n";

export function EpisodeDetailsButton({
  onClick,
  mobileOnly = false,
}: {
  onClick: () => void;
  mobileOnly?: boolean;
}) {
  const t = useT();
  return (
    <HoverTooltip
      label={t("Episode details")}
      align="center"
      className={`shrink-0 self-center${mobileOnly ? " episode-list-mobile-details hidden" : ""}`}
    >
      <button
        type="button"
        onClick={onClick}
        aria-label={t("Episode details")}
        className="episode-list-details-button flex h-10 w-10 items-center justify-center rounded-full text-ink-subtle transition-colors hover:bg-elevated hover:text-ink"
      >
        <Eye size={18} strokeWidth={2} />
        <span className="episode-list-details-label hidden">{t("Details")}</span>
      </button>
    </HoverTooltip>
  );
}
