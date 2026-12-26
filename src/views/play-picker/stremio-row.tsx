import { PlayedLastBadge } from "./played-last-badge";
import { Check, Download } from "lucide-react";
import { useEffect, useRef } from "react";
import { Play } from "@/components/icons/play-filled";
import { AddonLogo } from "@/components/addon-logo";
import { CopyLinkButton, resolveStreamLink } from "@/components/player/copy-link-button";
import { DubSubPill, sourceDubSub } from "@/components/dub-sub-pill";
import { FormatBadge, RuleBadges, streamBadges } from "@/components/format-badge";
import { HostMatchChip } from "@/components/host-match-chip";
import { useSettings } from "@/lib/settings";
import { useT } from "@/lib/i18n";
import { bidiLines } from "@/lib/bidi";
import { INTENT_PREWARM_DELAY_MS } from "@/lib/streams/p2p-prewarm";
import type { ScoredStream } from "@/lib/streams/types";
import { EditionChip } from "./edition-chip";

export function StremioRow({
  stream,
  failed,
  addonLogo,
  match = null,
  pick = false,
  playedLast = false,
  onPlay,
  onIntent,
  onIntentCancel,
  download = false,
  downloadState = "idle",
  isAnime = false,
}: {
  stream: ScoredStream;
  failed: boolean;
  addonLogo: string | null;
  pick?: boolean;
  playedLast?: boolean;
  match?: "same" | "close" | null;
  onPlay: () => void;
  /** Fired once a source is deliberately focused or hovered long enough to count as intent. */
  onIntent?: () => void;
  /** Fired when that intent leaves the row; any prewarm it started is no longer wanted. */
  onIntentCancel?: () => void;
  download?: boolean;
  downloadState?: "idle" | "preparing" | "queued";
  isAnime?: boolean;
}) {
  const t = useT();
  const { settings } = useSettings();
  const intentTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const intentFired = useRef(false);
  const clearIntentTimer = () => {
    if (intentTimer.current != null) {
      clearTimeout(intentTimer.current);
      intentTimer.current = null;
    }
  };
  useEffect(
    () => () => {
      if (intentTimer.current != null) clearTimeout(intentTimer.current);
    },
    [],
  );
  const intentSoon = () => {
    if (!onIntent || intentTimer.current != null) return;
    intentTimer.current = setTimeout(() => {
      intentTimer.current = null;
      intentFired.current = true;
      onIntent();
    }, INTENT_PREWARM_DELAY_MS);
  };
  const cancelIntent = () => {
    const fired = intentFired.current;
    intentFired.current = false;
    clearIntentTimer();
    if (fired) onIntentCancel?.();
  };
  const full = settings.fullStreamDescription;
  const addonName = stream.addonName ?? t("Source");
  const headline = stream.name?.trim() || addonName;
  const rawDescription = stream.title?.trim() || stream.description?.trim() || "";
  const description = full ? rawDescription : condenseDescription(rawDescription);
  const badges = settings.showQualityBadge ? streamBadges(stream) : [];
  const dubSub = settings.showDubBadge ? sourceDubSub(stream, isAnime) : null;
  const link = resolveStreamLink(stream);
  const preparing = download && downloadState === "preparing";
  const queued = download && downloadState === "queued";
  const downloadLabel = preparing
    ? t("Preparing download")
    : queued
      ? t("Added to downloads")
      : t("Download");
  return (
    <div
      data-tv-nav-line=""
      onPointerEnter={onIntent ? intentSoon : undefined}
      onPointerLeave={onIntent ? cancelIntent : undefined}
      onFocus={onIntent ? intentSoon : undefined}
      className={`flex items-stretch gap-5 rounded-2xl bg-elevated/40 p-5 ring-1 transition-colors max-sm:gap-3 max-sm:p-3.5 ${
        failed ? "ring-danger/40 bg-danger/5" : playedLast ? "ring-accent/70" : "ring-edge-soft/50"
      }`}
    >
      <div className="flex w-[68px] shrink-0 flex-col items-center justify-center max-sm:w-9 max-sm:justify-start max-sm:[&>*]:!size-9 max-sm:[&>*]:!text-[14px]">
        <AddonLogo
          addonId={stream.addonId}
          addonName={addonName}
          manifestLogo={addonLogo}
          size="tile"
        />
      </div>
      <div className="flex min-w-0 flex-1 flex-col justify-center gap-1.5">
        {playedLast && <PlayedLastBadge />}
        <p className="whitespace-pre-line text-[16px] font-semibold leading-snug max-sm:text-[15px] text-ink [overflow-wrap:anywhere]">
          {bidiLines(headline)}
        </p>
        {description && (
          <p className="whitespace-pre-line text-[14px] leading-snug text-ink-muted max-sm:text-[13px] [overflow-wrap:anywhere]">
            {bidiLines(description)}
          </p>
        )}
        {(badges.length > 0 || match || stream.edition || dubSub) && (
          <div className="flex flex-wrap items-center gap-1.5">
            <HostMatchChip match={match} />
            {dubSub && <DubSubPill kind={dubSub} size="sm" languages={stream.soundLanguages} />}
            {badges.map((k) => (
              <FormatBadge key={k} kind={k} size="sm" />
            ))}
            <RuleBadges stream={stream} size="sm" />
            <EditionChip stream={stream} />
          </div>
        )}
        {failed && (
          <p className="text-[13px] font-medium text-danger">{t("Unavailable, try another.")}</p>
        )}
      </div>
      <div className="flex shrink-0 items-center gap-2 self-center max-sm:flex-col-reverse">
        {link && <CopyLinkButton url={link} size={16} className="h-9 w-9" />}
        <button
          type="button"
          data-tv-line-main=""
          data-tv-initial-focus={pick ? "" : undefined}
          onClick={() => {
            if (!preparing && !queued) onPlay();
          }}
          aria-disabled={preparing || queued}
          aria-label={download ? downloadLabel : t("Play")}
          className={
            download
              ? `source-download-button flex h-9 min-w-[116px] shrink-0 items-center justify-center gap-2.5 rounded-full border px-5 max-sm:h-12 max-sm:w-12 max-sm:min-w-0 max-sm:px-0 max-sm:[&>span:last-child]:sr-only text-[13px] font-medium tracking-tight transition-[transform,background-color,border-color,color] duration-150 ease-out active:scale-[0.96] active:duration-100 aria-disabled:cursor-default aria-disabled:active:scale-100 motion-reduce:transition-none ${
                  queued
                    ? "border-accent/25 bg-accent-soft text-accent"
                    : "border-ink/[0.06] bg-ink/[0.04] text-ink hover:scale-[1.02] hover:bg-ink/[0.07] aria-disabled:hover:scale-100"
                }`
              : "flex h-16 w-16 shrink-0 max-sm:h-12 max-sm:w-12 items-center justify-center rounded-full bg-accent text-canvas shadow-[0_2px_6px_rgba(0,0,0,0.2),inset_0_1px_0_rgba(255,255,255,0.18)] transition-[transform,box-shadow,background-color,color] duration-150 ease-out hover:shadow-[0_5px_14px_rgba(0,0,0,0.24),inset_0_1px_0_rgba(255,255,255,0.18)] active:scale-[0.96] active:duration-100"
          }
        >
          {preparing ? (
            <>
              <TrailingDots />
              <span>{t("Preparing")}</span>
            </>
          ) : queued ? (
            <>
              <Check size={16} strokeWidth={2.5} aria-hidden="true" />
              <span>{t("Added")}</span>
            </>
          ) : download ? (
            <>
              <span className="relative h-4 w-4 shrink-0" aria-hidden="true">
                <Download
                  size={16}
                  strokeWidth={2.2}
                  className="source-download-morph-icon source-download-morph-icon-default absolute inset-0"
                />
                <Check
                  size={16}
                  strokeWidth={2.5}
                  className="source-download-morph-icon source-download-morph-icon-check absolute inset-0"
                />
              </span>
              <span>{t("Download")}</span>
            </>
          ) : (
            <Play size={26} fill="currentColor" className="ml-0.5 max-sm:size-5" />
          )}
        </button>
        {download && (
          <span className="sr-only" aria-live="polite">
            {downloadState === "idle" ? "" : downloadLabel}
          </span>
        )}
      </div>
    </div>
  );
}

const TRAILING_DOTS = [0, 1, 2, 3, 4] as const;

function TrailingDots() {
  return (
    <span className="relative h-5 w-5 shrink-0" aria-hidden="true">
      {TRAILING_DOTS.map((i) => (
        <span
          key={i}
          className="source-download-trailing-dot absolute inset-0"
          style={{
            animationDelay: `${i * -0.1}s`,
            transform: `rotate(${i * 72}deg)`,
          }}
        >
          <span
            className="absolute left-1/2 top-0 h-1.5 w-1.5 -ml-[3px] rounded-full bg-current"
            style={{ opacity: 1 - i * 0.16 }}
          />
        </span>
      ))}
    </span>
  );
}

function condenseDescription(text: string): string {
  if (!text) return "";
  const [first, ...rest] = text.split("\n");
  const head = first.length > 90 ? first.slice(0, 90).trimEnd() + "…" : first;
  return [head, ...rest].join("\n");
}
