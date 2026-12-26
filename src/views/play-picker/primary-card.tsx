import { TitleLogo } from "@/components/title-logo";
import { PlayedLastBadge } from "./played-last-badge";
import { Check, Download, Zap } from "lucide-react";
import { Flag } from "@/components/flag";
import { DubSubPill, soundOf, sourceDubSub } from "@/components/dub-sub-pill";
import { CopyLinkButton, resolveStreamLink } from "@/components/player/copy-link-button";
import { FormatBadge, RuleBadges, streamBadges } from "@/components/format-badge";
import { HostMatchChip } from "@/components/host-match-chip";
import type { Meta } from "@/lib/cinemeta";
import { useT } from "@/lib/i18n";
import { useDebridClients } from "@/lib/debrid/registry";
import { useSettings } from "@/lib/settings";
import type { ScoredStream } from "@/lib/streams/types";
import type { PlayEpisode } from "@/lib/view";
import { EditionChip } from "./edition-chip";
import {
  anyStreamCached,
  confirmationLabel,
  displayTitle,
  streamSummaryParts,
  torrentFilename,
} from "./picker-utils";
import { PickActionButton, pickAction } from "./pick-action-button";
import { PlayProvenance } from "./play-provenance";

export function PrimaryCard({
  meta,
  episode,
  absoluteEpisode,
  stream,
  debrids,
  addonLogo,
  onPlay,
  onCache,
  resolving,
  queued,
  inSession,
  isPreviouslyPlayed = false,
  playedLast = false,
  match = null,
}: {
  meta: Meta;
  episode?: PlayEpisode;
  absoluteEpisode?: number | null;
  stream: ScoredStream;
  debrids: ReturnType<typeof useDebridClients>;
  addonLogo: string | null;
  onPlay: () => void;
  onCache: () => void;
  resolving: boolean;
  queued: boolean;
  inSession: boolean;
  isPreviouslyPlayed?: boolean;
  playedLast?: boolean;
  match?: "same" | "close" | null;
}) {
  const t = useT();
  const { settings } = useSettings();
  const cachedDebrids = debrids.filter((d) => stream.cached[d.slug]);
  const libraryDebrids = debrids.filter((d) => stream.inLibrary[d.slug]);
  const cachedDebrid = cachedDebrids[0] ?? null;
  const link = resolveStreamLink(stream);
  const addonCached = anyStreamCached(stream);
  const action = pickAction(stream, debrids, isPreviouslyPlayed);
  const { queueTarget } = action;
  const summary = streamSummaryParts(stream).map((part) =>
    stream.seeders != null && part === `${stream.seeders} seeds`
      ? t("{n} seeds", { n: stream.seeders })
      : part,
  );
  const title = displayTitle(stream, meta.name, episode, absoluteEpisode, meta.id);
  const fname = settings.pickerShowFilename ? torrentFilename(stream) : "";
  const badges = settings.showQualityBadge ? streamBadges(stream) : [];
  const dubSub = settings.showDubBadge
    ? sourceDubSub(stream, /^(kitsu|mal|anilist|anidb|simkl):/.test(meta.id))
    : null;
  const knownLanguages = soundOf(stream);
  const rawTitleConfirmation = !episode ? confirmationLabel(meta, stream) : null;
  const titleConfirmation = rawTitleConfirmation
    ?.split(" · ")
    .map((part) => {
      switch (part) {
        case "In Theatres":
          return t("In Theatres");
        case "Theatrical Capture":
          return t("Theatrical Capture");
        case "Telecine Print":
          return t("Telecine Print");
        case "Screener Copy":
          return t("Screener Copy");
        case "Disc Source":
          return t("Disc Source");
        case "Web Release":
          return t("Web Release");
        default:
          return part;
      }
    })
    .join(" · ");
  const landscapeImage = episode?.still || meta.background || null;
  const heroImage = landscapeImage || meta.poster || meta.background || null;
  const isLandscape = Boolean(landscapeImage);

  return (
    <section
      className={`relative overflow-hidden rounded-3xl bg-canvas/70 ${playedLast ? "ring-1 ring-accent/70" : ""}`}
    >
      <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-ink/12 to-transparent" />

      <div
        className={`grid gap-7 p-7 max-sm:grid-cols-[minmax(0,1fr)] max-sm:gap-5 max-sm:p-4 ${isLandscape ? "grid-cols-[320px_1fr] items-center" : "grid-cols-[224px_1fr]"}`}
      >
        <div
          className={`relative overflow-hidden rounded-[16px] bg-canvas/50 ring-1 ring-edge-soft/60 ${
            isLandscape ? "aspect-video self-center" : "aspect-[2/3] max-sm:w-40"
          }`}
        >
          {heroImage ? (
            <img src={heroImage} alt="" className="h-full w-full object-cover" draggable={false} />
          ) : (
            <div className="h-full w-full bg-gradient-to-br from-canvas to-elevated" />
          )}
          {isLandscape && meta.logo && (
            <>
              <div
                aria-hidden
                className="pointer-events-none absolute inset-x-0 bottom-0 h-1/2 bg-gradient-to-t from-black/75 via-black/30 to-transparent"
              />
              <TitleLogo
                keep={meta.id}
                src={meta.logo}
                alt={meta.name}
                className="pointer-events-none absolute bottom-3 start-3.5 max-h-[26%] max-w-[58%] object-contain object-left rtl:object-right opacity-70 drop-shadow-[0_4px_18px_rgba(0,0,0,0.7)]"
                draggable={false}
                onDark
              />
            </>
          )}
          {badges.length > 0 && (
            <>
              <div
                aria-hidden
                className="pointer-events-none absolute inset-x-0 top-0 h-1/3 bg-gradient-to-b from-black/65 via-black/20 to-transparent"
              />
              <div className="absolute inset-y-2 end-2 flex flex-col items-end gap-0.5 overflow-hidden drop-shadow-[0_4px_10px_rgba(0,0,0,0.55)]">
                {badges.map((k) => (
                  <FormatBadge key={k} kind={k} size="xs" />
                ))}
                <RuleBadges stream={stream} size="xs" />
              </div>
            </>
          )}
        </div>

        <div className="flex min-w-0 flex-col justify-between gap-6">
          <div className="flex flex-col gap-4">
            {playedLast && <PlayedLastBadge />}
            {knownLanguages.length > 0 || dubSub ? (
              <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                {knownLanguages.slice(0, 6).map((lang) => (
                  <Flag key={lang} language={lang} size="lg" />
                ))}
                {dubSub && <DubSubPill kind={dubSub} size="md" />}
                {knownLanguages.length > 6 && (
                  <span className="text-[13px] font-semibold tracking-[0.04em] text-ink-muted">
                    {t("+{n} more", { n: knownLanguages.length - 6 })}
                  </span>
                )}
              </div>
            ) : (
              <span className="inline-flex w-fit items-center gap-1.5 rounded-full border border-edge-soft/70 bg-canvas/60 px-2.5 py-1 text-[11px] font-semibold uppercase tracking-[0.18em] text-ink-muted">
                {t("Audio not labeled")}
              </span>
            )}
            {titleConfirmation && (
              <p className="text-[12px] font-bold uppercase tracking-[0.28em] text-ink-muted">
                {titleConfirmation}
              </p>
            )}
            <HostMatchChip match={match} long />
            <p className="break-all font-mono text-[15.5px] leading-relaxed text-ink">{title}</p>
            {fname && fname !== title && (
              <p className="break-all font-mono text-[12.5px] leading-relaxed text-ink-muted">
                {fname}
              </p>
            )}

            {summary.length > 0 && (
              <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-[13px] font-semibold uppercase tracking-[0.16em] text-ink-muted">
                {summary.map((part, i) => (
                  <span key={`${part}-${i}`} className="flex items-center gap-3">
                    {i > 0 && (
                      <span aria-hidden className="h-1 w-1 rounded-full bg-ink-subtle/40" />
                    )}
                    <span>{part}</span>
                  </span>
                ))}
              </div>
            )}

            {(cachedDebrid ||
              addonCached ||
              queued ||
              (debrids.length > 0 && !stream.url) ||
              stream.remux ||
              stream.releaseGroupNormalized ||
              stream.edition) && (
              <div className="flex flex-wrap items-center gap-2.5 pt-0.5">
                {libraryDebrids.length > 0 ? (
                  <span className="inline-flex items-center gap-1.5 text-[12.5px] font-semibold tracking-[0.04em] text-accent">
                    <Zap size={13} fill="currentColor" strokeWidth={0} />
                    {t("In your {providers} library", {
                      providers: libraryDebrids.map((d) => d.name).join(" + "),
                    })}
                  </span>
                ) : cachedDebrids.length > 0 ? (
                  <span className="inline-flex items-center gap-1.5 text-[12.5px] font-semibold tracking-[0.04em] text-ink-muted">
                    <Zap size={13} fill="currentColor" strokeWidth={0} />
                    {t("Cached on {providers}", {
                      providers: cachedDebrids.map((d) => d.name).join(" + "),
                    })}
                  </span>
                ) : addonCached ? (
                  <span className="inline-flex items-center gap-1.5 text-[12.5px] font-semibold tracking-[0.04em] text-ink-muted">
                    <Zap size={13} fill="currentColor" strokeWidth={0} />
                    {t("Cached")}
                  </span>
                ) : queued ? (
                  <span className="inline-flex items-center gap-1.5 text-[12.5px] font-semibold tracking-[0.04em] text-emerald-300">
                    <Check size={13} strokeWidth={2.5} />
                    {t("Queued on {provider}", { provider: queueTarget?.name ?? t("debrid") })}
                  </span>
                ) : debrids.length > 0 && !stream.url ? (
                  <span className="inline-flex items-center gap-1.5 text-[12.5px] font-medium tracking-[0.04em] text-ink-muted">
                    <Download size={12} strokeWidth={2.2} />
                    {t("Not cached yet")}
                  </span>
                ) : null}
                {stream.remux && (
                  <span className="inline-flex h-[26px] items-center rounded-full bg-canvas/95 px-2.5 text-[11px] font-extrabold uppercase tracking-[0.2em] text-ink ring-1 ring-edge">
                    REMUX
                  </span>
                )}
                {stream.releaseGroupNormalized && (
                  <span className="inline-flex h-[26px] items-center rounded-full bg-canvas/45 px-2.5 text-[11px] font-bold uppercase tracking-[0.18em] text-ink-muted ring-1 ring-edge-soft">
                    {stream.releaseGroupNormalized}
                  </span>
                )}
                <EditionChip stream={stream} />
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-5">
            <PickActionButton
              action={action}
              onPlay={onPlay}
              onCache={onCache}
              resolving={resolving}
              queued={queued}
              inSession={inSession}
            />
            <PlayProvenance
              stream={stream}
              debrids={debrids}
              isCached={action.isCached}
              addonLogo={addonLogo}
            />
            {link && (
              <CopyLinkButton url={link} size={15} className="h-9 w-9 ring-1 ring-edge-soft/60" />
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
