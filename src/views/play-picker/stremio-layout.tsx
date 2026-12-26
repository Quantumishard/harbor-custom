import { useEffect, useMemo, useState } from "react";
import { resolveAddonLogo } from "@/components/addon-logo";
import type { Addon } from "@/lib/addons";
import type { ScoredStream } from "@/lib/streams/types";
import { sourceKeys } from "./source-keys";
import { StremioRow } from "./stremio-row";
import { FACET_DIMS, facetOptions, matchesFacets, type FacetState } from "./stream-facets";
import { addonInstanceKey, buildAddonOptions, needsDownload } from "./picker-utils";
import { useSettings } from "@/lib/settings";
import { useT } from "@/lib/i18n";
import {
  INTENT_PREWARM_ABANDON_MS,
  abandonPrewarmedStream,
  prewarmP2pStream,
} from "@/lib/streams/p2p-prewarm";
import type { CustomStreamFilter } from "@/lib/streams/custom-filters";
import { sortStreams } from "@/lib/streams/source-sort";
import { AddonMenu } from "./addon-menu";
import { FacetMenuRow } from "./facet-menu-row";
import { FilterBuilder } from "./filter-builder";
import { PendingChip, Spinner, usePendingAddon } from "./pending-addon";

export function StremioLayout({
  streams,
  lastPlayedStream,
  addons,
  pipelineDone,
  loadingAddonCount,
  failedStreams,
  preserveOrder,
  matchFor,
  pick = null,
  onPlay,
  download = false,
  downloadStateFor,
  isAnime = false,
}: {
  streams: ScoredStream[];
  lastPlayedStream?: ScoredStream | null;
  addons: Addon[] | null;
  pipelineDone: boolean;
  loadingAddonCount: number;
  failedStreams: Set<ScoredStream>;
  preserveOrder?: boolean;
  matchFor?: (s: ScoredStream) => "same" | "close" | null;
  /** The source Harbor would take: the keys start there. */
  pick?: ScoredStream | null;
  onPlay: (stream: ScoredStream) => void;
  download?: boolean;
  downloadStateFor?: (stream: ScoredStream) => "idle" | "preparing" | "queued";
  isAnime?: boolean;
}) {
  const t = useT();
  const [filter, setFilter] = useState<string>("all");
  const [facet, setFacet] = useState<FacetState>({});
  const { settings, update } = useSettings();
  const customFilters = settings.customStreamFilters;
  const activeFilterId = settings.activeStreamFilterId;
  const setActiveFilterId = (id: string | null) => update({ activeStreamFilterId: id });
  const [builderOpen, setBuilderOpen] = useState(false);
  const [editingFilter, setEditingFilter] = useState<CustomStreamFilter | null>(null);
  const addonLogoMap = useMemo(() => {
    const m = new Map<string, string | null>();
    for (const a of addons ?? []) {
      const logo = resolveAddonLogo(a.manifest.logo, a.transportUrl);
      if (a.transportUrl) m.set(a.transportUrl, logo);
      if (!m.has(a.manifest.id)) m.set(a.manifest.id, logo);
    }
    return m;
  }, [addons]);
  const addonRank = useMemo(() => {
    const m = new Map<string, number>();
    (addons ?? []).forEach((a, i) => {
      if (a.transportUrl) m.set(a.transportUrl, i);
    });
    return m;
  }, [addons]);
  const addonOptions = useMemo(() => buildAddonOptions(streams, addonRank), [streams, addonRank]);
  const addonFiltered = useMemo(
    () => (filter === "all" ? streams : streams.filter((s) => addonInstanceKey(s) === filter)),
    [streams, filter],
  );
  const facetData = useMemo(
    () =>
      FACET_DIMS.map((dim) => {
        const base = addonFiltered.filter((s) => matchesFacets(s, facet, dim.key));
        return {
          dim,
          options: facetOptions(base, dim),
          total: base.length,
          value: facet[dim.key] ?? "all",
        };
      }),
    [addonFiltered, facet],
  );
  useEffect(() => {
    for (const f of facetData) {
      if (f.value !== "all" && !f.options.some((o) => o.key === f.value)) {
        setFacet((prev) => ({ ...prev, [f.dim.key]: "all" }));
      }
    }
  }, [facetData]);
  useEffect(() => {
    if (filter !== "all" && addonFiltered.length === 0 && streams.length > 0) setFilter("all");
  }, [filter, addonFiltered.length, streams.length]);
  const sourceSort = settings.sourceSort;
  const visibleStreams = useMemo(() => {
    const filtered = addonFiltered.filter((s) => matchesFacets(s, facet));
    if (sourceSort !== "default") return sortStreams(filtered, sourceSort);
    if (filter !== "all") return filtered;
    if (preserveOrder) return filtered;
    return filtered.slice().sort((a, b) => {
      const aw = /watchhub/i.test(a.addonId) || /watchhub/i.test(a.addonName ?? "") ? 1 : 0;
      const bw = /watchhub/i.test(b.addonId) || /watchhub/i.test(b.addonName ?? "") ? 1 : 0;
      if (aw !== bw) return aw - bw;
      const ad = needsDownload(a) ? 1 : 0;
      const bd = needsDownload(b) ? 1 : 0;
      if (ad !== bd) return ad - bd;
      const ar = addonRank.get(a.addonUrl ?? "") ?? 9999;
      const br = addonRank.get(b.addonUrl ?? "") ?? 9999;
      if (ar !== br) return ar - br;
      const ai = isInstantText(a) ? 1 : 0;
      const bi = isInstantText(b) ? 1 : 0;
      if (ai !== bi) return bi - ai;
      return 0;
    });
  }, [addonFiltered, facet, filter, addonRank, preserveOrder, sourceSort]);
  const rowKeys = useMemo(() => sourceKeys(visibleStreams), [visibleStreams]);
  return (
    <div className="flex flex-col gap-3">
      <AddonMenu
        value={filter}
        onPick={setFilter}
        options={addonOptions}
        logos={addonLogoMap}
        total={streams.length}
      />
      <FacetMenuRow
        facets={facetData}
        onFacet={(key, v) => setFacet((prev) => ({ ...prev, [key]: v }))}
        filters={customFilters}
        activeFilterId={activeFilterId}
        onSelectFilter={setActiveFilterId}
        onNewFilter={() => {
          setEditingFilter(null);
          setBuilderOpen(true);
        }}
        onEditFilter={(f) => {
          setEditingFilter(f);
          setBuilderOpen(true);
        }}
        sourceSort={sourceSort}
        onSourceSort={(v) => update({ sourceSort: v })}
      />
      <div className="flex flex-col gap-2">
        {visibleStreams.map((s, i) => (
          <StremioRow
            key={rowKeys[i]}
            stream={s}
            pick={s === pick}
            playedLast={s === lastPlayedStream}
            failed={failedStreams.has(s)}
            addonLogo={addonLogoMap.get(s.addonUrl ?? "") ?? addonLogoMap.get(s.addonId) ?? null}
            match={matchFor ? matchFor(s) : null}
            onPlay={() => onPlay(s)}
            onIntent={
              download
                ? undefined
                : () =>
                    prewarmP2pStream(s, {
                      abandonAfterMs: INTENT_PREWARM_ABANDON_MS,
                      intent: true,
                    })
            }
            onIntentCancel={download ? undefined : () => abandonPrewarmedStream(s)}
            download={download}
            downloadState={downloadStateFor?.(s)}
            isAnime={isAnime}
          />
        ))}
      </div>
      {streams.length > 0 && visibleStreams.length === 0 && (
        <div className="flex flex-col items-center gap-3 rounded-2xl bg-elevated/60 px-5 py-6 text-center ring-1 ring-edge-soft">
          <p className="text-[14px] text-ink-muted">
            {streams.length === 1
              ? t("All {n} source is hidden by the active filter.", { n: streams.length })
              : t("All {n} sources are hidden by the active filter.", { n: streams.length })}
          </p>
          <button
            onClick={() => {
              setFilter("all");
              setFacet({});
            }}
            className="rounded-full bg-accent-soft px-4 py-2 text-[13px] font-semibold text-accent ring-1 ring-edge-soft transition-transform hover:scale-[1.02] active:scale-[0.98] motion-reduce:transition-none motion-reduce:hover:scale-100"
          >
            {t("Clear filters")}
          </button>
        </div>
      )}
      {!pipelineDone && (
        <PendingAddonsPill addons={addons} streams={streams} fallbackCount={loadingAddonCount} />
      )}
      <FilterBuilder
        open={builderOpen}
        initial={editingFilter}
        onClose={() => setBuilderOpen(false)}
        onSave={(f) => {
          const exists = customFilters.some((x) => x.id === f.id);
          update({
            customStreamFilters: exists
              ? customFilters.map((x) => (x.id === f.id ? f : x))
              : [...customFilters, f],
            activeStreamFilterId: f.id,
          });
          setBuilderOpen(false);
        }}
        onDelete={(id) => {
          update({
            customStreamFilters: customFilters.filter((x) => x.id !== id),
            ...(activeFilterId === id ? { activeStreamFilterId: null } : {}),
          });
          setBuilderOpen(false);
        }}
      />
    </div>
  );
}

function PendingAddonsPill({
  addons,
  streams,
  fallbackCount,
}: {
  addons: Addon[] | null;
  streams: ScoredStream[];
  fallbackCount: number;
}) {
  const t = useT();
  const current = usePendingAddon(addons, streams);
  if (!current && fallbackCount === 0) return null;
  return (
    <div className="pointer-events-none sticky bottom-3 z-10 mt-3 flex justify-center">
      <div
        key={current?.manifest?.id ?? "fallback"}
        className="pointer-events-auto inline-flex items-center gap-2.5 rounded-full border border-edge-soft bg-elevated/95 px-3 py-1.5 shadow-[0_8px_24px_-12px_rgba(0,0,0,0.6)] backdrop-blur-md animate-in fade-in slide-in-from-bottom-1 duration-200"
      >
        <Spinner />
        {current ? (
          <PendingChip addon={current} />
        ) : (
          <span className="text-[12px] text-ink-muted">
            {fallbackCount > 0
              ? fallbackCount === 1
                ? t("{n} addon loading", { n: fallbackCount })
                : t("{n} addons loading", { n: fallbackCount })
              : t("Loading more sources")}
          </span>
        )}
      </div>
    </div>
  );
}

function isInstantText(s: ScoredStream): boolean {
  const haystack = `${s.name ?? ""} ${s.title ?? ""} ${s.description ?? ""}`.toLowerCase();
  return /\binstant\b/.test(haystack) || haystack.includes("⚡");
}
