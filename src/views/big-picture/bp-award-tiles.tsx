import { useMemo, type ReactNode } from "react";
import { resolveAwardIcon, useAwardPacks } from "@/lib/award-icons";
import { defaultAwardIcon } from "@/components/icons/award-logo";
import type { SceneItem, SceneRow } from "../home/scene-model";
import { useBpBandWindow } from "./use-bp-band-window";
import {
  allAwardSources,
  awardSourceMeta,
  readAnimeAwardSource,
  type AwardSourceId,
} from "@/lib/anime-awards";
import { SFX } from "@/lib/sfx";
import { withAlpha } from "@/lib/theme-import/color-math";
import type { AwardType } from "@/lib/providers/wikidata";
import { BpAwardSourceIcon } from "./bp-award-icon";
import { BpAwardMark, awardMarkFace } from "./bp-award-mark";
import { useBpT } from "./bp-i18n";
import { BpChipDivider } from "./bp-library-chips";
import { BpLeadTile, leadTileFace } from "./bp-lead-tile";
import { useBundledAwardsVersion } from "@/lib/use-bundled-awards";
import { bpAwardSummaries, type BpAwardSummary } from "./use-bp-discover";

const TRACK =
  "flex gap-[clamp(9px,0.85vw,17px)] overflow-x-auto px-[var(--bp-gutter)] pt-[clamp(22px,2.6vh,40px)] pb-[60px] -mb-[38px] [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden";
const CELL = "clamp(178px, 15vw, 300px)";

const SHELL =
  "group relative flex shrink-0 flex-col justify-end overflow-hidden rounded-[var(--bp-r-md)] border border-[var(--bp-edge)] bg-[var(--bp-panel)] p-[clamp(14px,1.2vw,26px)] text-start transition-[transform,box-shadow] duration-[var(--bp-dur)] ease-[var(--bp-ease)]";

export function BpAwardTile({
  summary,
  prepared = true,
  onOpen,
  onFocus,
}: {
  summary: BpAwardSummary;
  prepared?: boolean;
  onOpen: (type: AwardType) => void;
  onFocus?: (tint: string) => void;
}) {
  const t = useBpT();
  return awardFace(
    summary,
    t,
    prepared,
    <BpAwardMark type={summary.type} size="clamp(74px, 6.4vw, 128px)" />,
    onOpen,
    onFocus,
  );
}

function awardFace(
  summary: BpAwardSummary,
  t: ReturnType<typeof useBpT>,
  prepared: boolean,
  mark: ReactNode,
  onOpen: (type: AwardType) => void,
  onFocus?: (tint: string) => void,
) {
  return (
    <button
      type="button"
      data-bp-focusable
      data-bp-tile
      data-bp-restore-key={`bp-award:${summary.type}`}
      onFocus={() => onFocus?.(summary.tint)}
      onClick={() => {
        SFX.click();
        onOpen(summary.type);
      }}
      aria-label={summary.title}
      className={SHELL}
      style={{ width: CELL, aspectRatio: "5 / 4" }}
    >
      {prepared && (
        <>
          <span
            aria-hidden
            className="absolute inset-0"
            style={{
              background: `linear-gradient(155deg, ${withAlpha(summary.tint, 0.24)} 0%, transparent 62%)`,
            }}
          />
          <span
            aria-hidden
            className="absolute inset-x-0 top-[6%] flex h-[52%] items-center justify-center"
          >
            {mark}
          </span>
          <span className="relative flex flex-col gap-[clamp(2px,0.35vh,5px)]">
            <span
              data-scene-intrinsic
              className="line-clamp-2 font-display text-[clamp(14px,2vh,26px)] font-semibold leading-tight tracking-[-0.01em] text-ink"
            >
              {t(summary.title)}
            </span>
            <span className="truncate text-[clamp(10px,1.32vh,15px)] font-bold uppercase tracking-[0.15em] text-ink-subtle">
              {t("{n} winners", { n: summary.wins })}
              {summary.span && (
                <>
                  <span aria-hidden className="mx-[0.5em] opacity-40">
                    •
                  </span>
                  {summary.span}
                </>
              )}
            </span>
          </span>
        </>
      )}
    </button>
  );
}

export function BpAnimeAwardTile({
  source,
  prepared = true,
  onOpen,
}: {
  source: AwardSourceId;
  prepared?: boolean;
  onOpen: (source: AwardSourceId) => void;
}) {
  const t = useBpT();
  const meta = awardSourceMeta(source);
  const data = readAnimeAwardSource(source);
  const wins = data.categories.reduce((n, c) => n + c.winners.length, 0);
  return animeAwardFace(
    source,
    t,
    prepared,
    <BpAwardSourceIcon source={source} className="max-h-full w-auto max-w-full" />,
    meta.name,
    wins,
    onOpen,
  );
}

function animeAwardFace(
  source: AwardSourceId,
  t: ReturnType<typeof useBpT>,
  prepared: boolean,
  mark: ReactNode,
  name: string,
  wins: number,
  onOpen: (source: AwardSourceId) => void,
) {
  return (
    <button
      type="button"
      data-bp-focusable
      data-bp-tile
      data-bp-restore-key={`bp-anime-award:${source}`}
      onClick={() => {
        SFX.click();
        onOpen(source);
      }}
      aria-label={name}
      className={SHELL}
      style={{ width: CELL, aspectRatio: "5 / 4" }}
    >
      {prepared && (
        <>
          <span
            aria-hidden
            className="absolute inset-x-0 top-[8%] flex h-[48%] items-center justify-center px-[16%]"
          >
            {mark}
          </span>
          <span className="relative flex flex-col gap-[clamp(2px,0.35vh,5px)]">
            <span
              data-scene-intrinsic
              className="line-clamp-2 font-display text-[clamp(14px,2vh,26px)] font-semibold leading-tight tracking-[-0.01em] text-ink"
            >
              {name}
            </span>
            <span className="truncate text-[clamp(10px,1.32vh,15px)] font-bold uppercase tracking-[0.15em] text-ink-subtle">
              {t("{n} winners", { n: wins })}
            </span>
          </span>
        </>
      )}
    </button>
  );
}

export function useAwardShelf(
  enabled: boolean,
  actions: {
    award: (type: AwardType) => void;
    anime: (source: AwardSourceId) => void;
    all: () => void;
    tint: (colour: string) => void;
  },
) {
  const t = useBpT();
  const version = useBundledAwardsVersion(enabled);
  const packs = useAwardPacks();
  return useMemo<SceneRow | undefined>(() => {
    if (!enabled) return;
    const summaries = bpAwardSummaries();
    if (!summaries.length) return;
    const title = t("Awards");
    const mark = (type: AwardType, size: string) =>
      awardMarkFace(type, size, <img alt="" className="h-full w-full object-contain" />);
    const items: SceneItem[] = summaries.map((summary) => {
      const type = summary.type;
      return {
        meta: {
          type: "other",
          id: "bp-award:" + type,
          name: t(summary.title),
          poster: resolveAwardIcon(type) ?? defaultAwardIcon(type),
          description: summary.span + " " + summary.wins,
        },
        originalArt: defaultAwardIcon(type),
        focus: () => actions.tint(summary.tint),
        activate: () => actions.award(type),
        template: () =>
          awardFace(summary, t, true, mark(type, "clamp(74px, 6.4vw, 128px)"), actions.award),
      };
    });
    for (const source of allAwardSources()) {
      const meta = awardSourceMeta(source);
      const custom = resolveAwardIcon(source);
      const count = readAnimeAwardSource(source).categories.reduce(
        (n, c) => n + c.winners.length,
        0,
      );
      items.push({
        meta: {
          type: "other",
          id: "bp-anime-award:" + source,
          name: meta.name,
          poster: custom ?? meta.iconSmall,
          description: String(count),
        },
        activate: () => actions.anime(source),
        template: () =>
          animeAwardFace(
            source,
            t,
            true,
            <img
              alt=""
              className="h-full w-full object-contain"
              style={{
                filter:
                  !custom && source === "animation_kobe" ? "brightness(0) invert(1)" : undefined,
              }}
            />,
            meta.name,
            count,
            actions.anime,
          ),
      });
    }
    const label = t("Open the Oscars");
    items.push({
      meta: {
        type: "other",
        id: "bp-lead:awards",
        name: label,
        poster: resolveAwardIcon("oscar") ?? defaultAwardIcon("oscar"),
      },
      activate: actions.all,
      template: () =>
        leadTileFace({
          label,
          action: title,
          restoreKey: "bp-lead:awards",
          tint: summaries[0].tint,
          mark: mark("oscar", "clamp(58px, 5vw, 100px)"),
          onSelect: actions.all,
        }),
    });
    return { key: "awards", title, items, wide: false, ranked: false, trackClass: TRACK };
  }, [enabled, actions, t, version, packs]);
}

export function BpAwardsBand({
  onOpenAward,
  onOpenAnime,
  onOpenAll,
  onTint,
}: {
  onOpenAward: (type: AwardType) => void;
  onOpenAnime: (source: AwardSourceId) => void;
  onOpenAll: () => void;
  onTint?: (tint: string) => void;
}) {
  const t = useBpT();
  useBundledAwardsVersion();
  const summaries = bpAwardSummaries();
  const sources = allAwardSources();
  const { end, track } = useBpBandWindow({
    row: "awards",
    count: summaries.length + sources.length + 1,
    page: 7,
  });
  if (summaries.length === 0) return null;

  return (
    <section data-bp-row data-bp-row-key="awards" aria-label={t("Awards")} className="relative">
      <div data-bp-scroll-x {...track} className={TRACK}>
        {summaries.map((s, i) => (
          <BpAwardTile
            key={s.type}
            summary={s}
            prepared={i < end}
            onOpen={onOpenAward}
            onFocus={onTint}
          />
        ))}
        <span className="flex shrink-0 items-center px-[clamp(4px,0.4vw,9px)]">
          <BpChipDivider />
        </span>
        {sources.map((id, i) => (
          <BpAnimeAwardTile
            key={id}
            source={id}
            prepared={summaries.length + 1 + i < end}
            onOpen={onOpenAnime}
          />
        ))}
        <BpLeadTile
          label={t("Open the Oscars")}
          action={t("Awards")}
          restoreKey="bp-lead:awards"
          tint={summaries[0].tint}
          onSelect={onOpenAll}
          mark={<BpAwardMark type="oscar" size="clamp(58px, 5vw, 100px)" />}
        />
      </div>
    </section>
  );
}
