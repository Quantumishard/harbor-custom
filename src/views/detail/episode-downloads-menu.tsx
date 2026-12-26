import { TvMenuKeys } from "@/components/tv-modal-close";
import { ArrowDownToLine, CalendarClock, Check, Download, SlidersHorizontal } from "lucide-react";
import { useRef, useState } from "react";
import type { Meta } from "@/lib/cinemeta";
import type { PlayEpisode } from "@/lib/view";
import { toggleAutoDownload, useIsAutoDownloaded } from "@/lib/auto-download";
import { pendingSeasonEpisodes } from "@/lib/download/season-download";
import { useDownloads } from "@/lib/download/downloads-store";
import { useView } from "@/lib/view";
import { AnchoredMenu } from "@/components/anchored-menu";
import { HoverTooltip } from "@/components/hover-tooltip";
import { useT } from "@/lib/i18n";
import { saveAutoDownloadChange } from "@/views/downloads/auto-download-feedback";

export function EpisodeDownloadsMenu({ meta, episodes }: { meta: Meta; episodes: PlayEpisode[] }) {
  const t = useT();
  const { openPicker, setView } = useView();
  useDownloads();
  const autoOn = useIsAutoDownloaded(meta.id);
  const [menu, setMenu] = useState(false);
  const btnRef = useRef<HTMLButtonElement>(null);
  const pendingEpisodes = pendingSeasonEpisodes(meta.id, episodes);
  const pending = pendingEpisodes.length;

  const startSeason = () => {
    setMenu(false);
    const firstEpisode = pendingEpisodes[0];
    if (!firstEpisode) return;
    openPicker(meta, firstEpisode, {
      intent: "download",
      seasonEpisodes: pendingEpisodes,
    });
  };

  return (
    <>
      <HoverTooltip
        label={autoOn ? t("Automatic downloads enabled") : t("Download")}
        side="top"
        align="center"
      >
        <button
          ref={btnRef}
          type="button"
          onClick={() => setMenu((open) => !open)}
          aria-label={t("Download")}
          className={`flex h-9 w-9 items-center justify-center rounded-full transition-colors ${
            autoOn
              ? "bg-accent/12 text-accent"
              : "bg-white/[0.06] text-ink-muted hover:bg-white/[0.10] hover:text-ink"
          }`}
        >
          <ArrowDownToLine size={16} strokeWidth={2} />
        </button>
      </HoverTooltip>
      <AnchoredMenu
        anchorRef={btnRef}
        open={menu}
        onClose={() => setMenu(false)}
        width={236}
        align="end"
      >
        <div
          role="menu"
          data-tv-focus-scope
          className="flex flex-col overflow-y-auto rounded-xl border border-edge bg-elevated p-1 shadow-[0_18px_50px_-15px_rgba(0,0,0,0.7)] animate-popover-in"
        >
          <MenuItem
            icon={<Download size={15} strokeWidth={2} />}
            label={pending > 0 ? t("Download this season") : t("Season saved offline")}
            sub={pending > 0 ? t("{n} episodes", { n: pending }) : undefined}
            disabled={pending === 0}
            onClick={startSeason}
          />
          <div className="my-1 h-px bg-edge-soft" />
          <MenuItem
            icon={
              autoOn ? (
                <Check size={15} strokeWidth={2.4} />
              ) : (
                <CalendarClock size={15} strokeWidth={2} />
              )
            }
            label={t("Auto-download new episodes")}
            sub={
              autoOn
                ? t("Enabled for newly released episodes")
                : t("Grab each new episode as it airs")
            }
            active={autoOn}
            onClick={() => {
              if (saveAutoDownloadChange(() => toggleAutoDownload(meta))) setMenu(false);
            }}
          />
          {autoOn && (
            <MenuItem
              icon={<SlidersHorizontal size={15} strokeWidth={2} />}
              label={t("Schedule & options")}
              onClick={() => {
                setView("downloads");
                setMenu(false);
              }}
            />
          )}
          <TvMenuKeys onClose={() => setMenu(false)} />
        </div>
      </AnchoredMenu>
    </>
  );
}

function MenuItem({
  icon,
  label,
  sub,
  active,
  disabled,
  onClick,
}: {
  icon: React.ReactNode;
  label: string;
  sub?: string;
  active?: boolean;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      role="menuitem"
      disabled={disabled}
      onClick={onClick}
      className={`flex items-start gap-2.5 rounded-lg px-3 py-2 text-start transition-colors ${
        disabled ? "cursor-not-allowed opacity-45" : "hover:bg-raised"
      }`}
    >
      <span className={`mt-0.5 ${active ? "text-accent" : "text-ink-muted"}`}>{icon}</span>
      <span className="flex min-w-0 flex-col">
        <span className={`text-[13px] font-medium ${active ? "text-accent" : "text-ink"}`}>
          {label}
        </span>
        {sub && <span className="text-[11.5px] leading-snug text-ink-subtle">{sub}</span>}
      </span>
    </button>
  );
}
