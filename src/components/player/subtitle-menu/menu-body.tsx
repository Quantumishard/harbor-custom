import { CaptionProcessing } from "@/components/device-center";
import {
  Check,
  FolderOpen,
  Languages,
  Loader2,
  RotateCw,
  Search as SearchIcon,
  Sparkles,
  X,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Flag } from "@/components/flag";
import type { TrackInfo } from "@/lib/player/bridge";
import { markImportedSub, useImportedSubs } from "@/lib/player/imported-subs";
import { setSecondarySub } from "@/lib/player/secondary-sub";
import { canBeSecondarySub } from "@/lib/player/sub-format";
import { useT } from "@/lib/i18n";
import { externalMpvEnabled } from "@/lib/player/external-mpv";
import { useSettings } from "@/lib/settings";
import { HoverTooltip } from "@/components/hover-tooltip";
import { isGeneratedLangLabel, splitTracksByPreferredLanguage } from "@/lib/subtitles/language";
import { SearchSection } from "./search-section";
import { VariantRow } from "./variant-row";
import { MenuHeader } from "./menu-header";
import { isSyncedTrack, pickBestMatch, rankByRelease } from "./best-match";
import { useSubtitleSearch } from "./subtitle-search-store";
import {
  Count,
  EmptyState,
  HiddenLanguagesNote,
  ImportBanner,
  SourceSection,
  Tab,
  ToggleChip,
} from "./menu-body-parts";
import type { SubtitleMenuProps } from "./types";
import { subtitleTrackLanguageLabel } from "@/lib/subtitles/track-label";
import {
  groupByLang,
  groupBySource,
  isVeryNewRelease,
  readBySource,
  variantTitle,
  writeBySource,
} from "./utils";

type SourceFilter = "all" | "embedded" | "external";
const ALL_LANGS = "__all__";

export function MenuBody(
  props: SubtitleMenuProps & { onClose: () => void; resumeId?: string | null },
) {
  const tr = useT();
  const { tracks, selectedId, onSelect, onClose, delaySec, metaReleaseDate, onOpenStyleBar } =
    props;
  const preferredLanguages = props.preferredLanguages ?? [];
  const importedTitles = useImportedSubs();
  // The metadata flag wins when present; the title set covers restored tracks that
  // were imported before the engine recorded the flag.
  const isImportedTrack = useCallback(
    (track: TrackInfo) =>
      track.imported != null ? track.imported : importedTitles.has(track.title ?? ""),
    [importedTitles],
  );
  const search = useSubtitleSearch();
  const streamHints = search?.hints ?? null;
  // Harbor can't see which subtitles the user's own mpv has, so this panel never lists them.
  const externalMpv = externalMpvEnabled(useSettings().settings);
  // Lasts while the panel is open: the language setting itself is changed in Settings.
  const [showOtherLanguages, setShowOtherLanguages] = useState(false);
  const { shown: languageTracks, hidden: hiddenTracks } = useMemo(
    () =>
      splitTracksByPreferredLanguage(tracks, showOtherLanguages ? [] : preferredLanguages, (t) => {
        // A generated subtitle ("Make Hindi") has no real language code, so the preferred
        // language filter would drop it the moment it stops being selected. Keep it visible
        // so the translated track stays reachable once it has been added.
        return (
          isImportedTrack(t) ||
          t.id === props.selectedId ||
          t.id === props.resumeId ||
          t.secondary === true ||
          isGeneratedLangLabel(t.lang)
        );
      }),
    [
      tracks,
      preferredLanguages,
      showOtherLanguages,
      props.selectedId,
      props.resumeId,
      isImportedTrack,
    ],
  );
  const sortedLanguageTracks = useMemo(() => {
    const grouped = groupByLang(languageTracks);
    const ranks = new Map<string, number>();
    for (const group of grouped) {
      const eligible = group.variants.filter(
        (track) => track.external === true && !isImportedTrack(track) && !isSyncedTrack(track),
      );
      rankByRelease(eligible, streamHints).forEach((match, index) =>
        ranks.set(match.track.id, index),
      );
      const ordered = [...eligible].sort((a, b) => (ranks.get(a.id) ?? 0) - (ranks.get(b.id) ?? 0));
      let index = 0;
      group.variants = group.variants.map((track) =>
        eligible.includes(track) ? ordered[index++] : track,
      );
    }
    return grouped.flatMap((group) => group.variants);
  }, [languageTracks, streamHints]);
  const groups = useMemo(() => groupByLang(sortedLanguageTracks), [sortedLanguageTracks]);
  const [searchSettled, setSearchSettled] = useState(false);
  const [activeLang, setActiveLang] = useState<string | null>(null);
  const [sourceFilter, setSourceFilter] = useState<SourceFilter>("all");
  const [hideHI, setHideHI] = useState(false);
  const [forcedOnly, setForcedOnly] = useState(false);
  const [bySource, setBySource] = useState(readBySource);
  const [closedSources, setClosedSources] = useState<ReadonlySet<string>>(new Set());
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchFocusLang, setSearchFocusLang] = useState<string | null>(null);
  const [justImported, setJustImported] = useState<string | null>(null);

  useEffect(() => {
    if (languageTracks.length > 0) return;
    setSearchSettled(false);
    const timer = setTimeout(() => setSearchSettled(true), 9000);
    return () => clearTimeout(timer);
  }, [languageTracks.length]);

  useEffect(() => {
    if (groups.length === 0) {
      setActiveLang(null);
      return;
    }
    if (activeLang === ALL_LANGS) return;
    if (!activeLang || !groups.some((g) => g.langKey === activeLang)) {
      const sel = groups.find((g) => g.variants.some((v) => v.id === selectedId));
      setActiveLang(sel?.langKey ?? groups[0].langKey);
    }
  }, [groups, activeLang, selectedId]);

  const veryNewMovie = useMemo(() => isVeryNewRelease(metaReleaseDate), [metaReleaseDate]);
  const allLangs = activeLang === ALL_LANGS;
  const activeGroup = useMemo(
    () => groups.find((g) => g.langKey === activeLang) ?? null,
    [groups, activeLang],
  );
  const visibleVariants = useMemo(() => {
    const list = allLangs ? sortedLanguageTracks : (activeGroup?.variants ?? []);
    return list.filter((t) => {
      if (sourceFilter === "embedded" && t.external) return false;
      if (sourceFilter === "external" && !t.external) return false;
      if (hideHI && t.hearingImpaired) return false;
      if (forcedOnly && !t.forced) return false;
      return true;
    });
  }, [allLangs, sortedLanguageTracks, activeGroup, sourceFilter, hideHI, forcedOnly]);

  const sourceGroups = useMemo(
    () =>
      bySource
        ? groupBySource(visibleVariants, (track) =>
            isImportedTrack(track)
              ? tr("Imported")
              : track.external
                ? track.provider?.trim() || tr("External")
                : tr("Embedded"),
          )
        : null,
    [bySource, visibleVariants, isImportedTrack, tr],
  );

  const totalEmbedded = languageTracks.filter((t) => !t.external).length;
  const totalExternal = languageTracks.filter((t) => t.external).length;
  const offSelected = selectedId == null;
  const resumeTrack =
    props.resumeId === undefined
      ? undefined
      : (languageTracks.find((track) => track.id === props.resumeId && !track.secondary) ??
        sortedLanguageTracks.find((track) => !track.secondary));
  const isTauri = typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
  const [localError, setLocalError] = useState<string | null>(null);
  const delayNonZero = delaySec !== 0;
  const selectedTrack = useMemo(
    () => tracks.find((t) => t.id === selectedId) ?? null,
    [tracks, selectedId],
  );
  const secondaryTrack = useMemo(() => tracks.find((t) => t.secondary) ?? null, [tracks]);
  const pickSecondary = props.onSelectSecondary ?? setSecondarySub;
  // Done searching, and not showing the "Added {count} more subtitles." line.
  const searchIdle = search?.status === "idle" && search.lastAdded == null;
  const generatedOptions = search?.generated ?? [];

  const bestPool = allLangs ? sortedLanguageTracks : (activeGroup?.variants ?? []);
  const rankedMatches = useMemo(
    () => rankByRelease(bestPool, streamHints),
    [bestPool, streamHints],
  );
  const verdictByTrack = useMemo(
    () => new Map(rankedMatches.map((match) => [match.track.id, match])),
    [rankedMatches],
  );
  const best = useMemo(() => pickBestMatch(bestPool, streamHints), [bestPool, streamHints]);
  const betterMatch = best && best.track.id !== selectedId ? best : null;

  const applyBestMatch = () => {
    if (!best || best.track.id === selectedId) return;
    onSelect(best.track.id);
  };

  const loadLocal = async () => {
    setLocalError(null);
    try {
      const { open } = await import("@tauri-apps/plugin-dialog");
      const path = await open({
        multiple: false,
        filters: [{ name: "Subtitles", extensions: ["srt", "ass", "ssa", "vtt", "sub"] }],
      });
      if (typeof path !== "string") return;
      const name = path.split(/[\\/]/).pop() || tr("Local subtitle");
      const ok = await props.onAddSubtitle(path, undefined, name, { imported: true });
      if (ok === false) {
        setLocalError(tr("Couldn't load that subtitle file. Try another."));
        return;
      }
      markImportedSub(name);
      setActiveLang(ALL_LANGS);
      setJustImported(name);
      window.setTimeout(() => onClose(), 1700);
    } catch (e) {
      console.warn("[subtitles] local load failed", e);
      setLocalError(tr("Couldn't load that subtitle file. Try another."));
    }
  };

  const renderVariant = (t: TrackInfo, index: number) => {
    const verdict = verdictByTrack.get(t.id);
    return (
      <VariantRow
        key={t.id}
        track={t}
        rank={index + 1}
        compatibilityPercent={verdict?.compatibilityPercent}
        matchReasons={verdict?.reasons}
        selected={t.id === selectedId}
        isSecondary={t.id === secondaryTrack?.id}
        onPick={() => {
          onSelect(t.id);
        }}
        onPickSecondary={
          canBeSecondarySub(t)
            ? () => pickSecondary(t.id === secondaryTrack?.id ? null : t.id)
            : undefined
        }
      />
    );
  };

  return (
    <div className="flex h-full flex-col overflow-hidden">
      <MenuHeader
        engine={props.engine ?? "html5"}
        count={visibleVariants.length}
        selectedTrack={selectedTrack}
        hasExternalTrack={tracks.some((track) => track.external === true)}
        onChooseExternal={() => {
          setSourceFilter("external");
          setActiveLang(ALL_LANGS);
          if (!tracks.some((track) => track.external === true)) {
            setSearchOpen(true);
            setSearchFocusLang(null);
          } else {
            setSearchOpen(false);
          }
        }}
        hasSecondary={secondaryTrack != null}
        delaySec={delaySec}
        delayNonZero={delayNonZero}
        onEnterSync={props.onEnterSync}
        onOpenStyleBar={onOpenStyleBar}
        onClose={onClose}
      />

      {/* ── Body ── */}
      <div className="flex min-h-0 flex-1">
        {/* Language sidebar */}
        <aside className="flex w-[152px] shrink-0 flex-col gap-0.5 overflow-y-auto border-e border-edge-soft bg-canvas/30 p-2">
          <button
            data-tv-initial-focus
            onClick={() => {
              if (offSelected && !resumeTrack) return;
              onSelect(offSelected ? resumeTrack!.id : null);
              onClose();
            }}
            disabled={offSelected && !resumeTrack}
            className={`flex items-center gap-2 rounded-md px-2.5 py-2 text-start text-[12.5px] font-semibold transition-colors ${
              offSelected && !resumeTrack
                ? "text-ink-subtle"
                : "bg-elevated text-ink ring-1 ring-edge hover:bg-raised"
            }`}
          >
            <span
              className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full ${
                offSelected ? "bg-raised text-ink-subtle" : "bg-accent text-canvas"
              }`}
            >
              {offSelected ? null : <Check size={9} strokeWidth={3} />}
            </span>
            {offSelected ? tr("Off") : tr("On")}
          </button>

          {secondaryTrack && (
            <div className="mt-1 flex items-center gap-1 rounded-md bg-accent/10 px-2 py-1.5 ring-1 ring-accent/25">
              <div className="flex min-w-0 flex-1 flex-col">
                <span className="text-[9.5px] font-bold uppercase tracking-[0.14em] text-accent">
                  {tr("2nd")}
                </span>
                <span className="truncate text-[11px] font-medium text-ink">
                  {subtitleTrackLanguageLabel(secondaryTrack)}
                </span>
              </div>
              <button
                type="button"
                onClick={() => pickSecondary(null)}
                aria-label={tr("Stop showing as second subtitle")}
                className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-ink-subtle transition-colors hover:bg-canvas/60 hover:text-ink"
              >
                <X size={11} strokeWidth={2.6} />
              </button>
            </div>
          )}

          {groups.length > 0 && (
            <div className="mt-1.5 mb-0.5 px-2.5 text-[10px] font-bold uppercase tracking-[0.16em] text-ink-subtle">
              {tr("Languages")}
            </div>
          )}
          {groups.length > 1 && (
            <button
              data-tv-initial-focus={allLangs || undefined}
              onClick={() => {
                setActiveLang(ALL_LANGS);
                setSearchFocusLang(null);
                setSearchOpen(false);
              }}
              className={`flex items-center gap-2 rounded-md px-2.5 py-2 text-start text-[12.5px] font-medium transition-colors ${
                allLangs
                  ? "bg-elevated text-ink ring-1 ring-edge"
                  : "text-ink-muted hover:bg-elevated/60 hover:text-ink"
              }`}
            >
              <Languages size={14} strokeWidth={2} className="shrink-0" />
              <span className="min-w-0 flex-1 break-words leading-tight">
                {tr("All languages")}
              </span>
              <span className="text-[10.5px] tabular-nums text-ink-subtle">
                {languageTracks.length}
              </span>
            </button>
          )}
          {groups.map((g) => {
            const isActive = activeLang === g.langKey;
            const hasSelected = g.variants.some((v) => v.id === selectedId);
            return (
              <button
                key={g.langKey}
                data-tv-initial-focus={isActive || undefined}
                onClick={() => {
                  setActiveLang(g.langKey);
                  setSearchFocusLang(null);
                  setSearchOpen(false);
                }}
                className={`group flex items-center gap-2 rounded-md px-2.5 py-2 text-start text-[12.5px] transition-colors ${
                  isActive
                    ? "bg-elevated text-ink ring-1 ring-edge"
                    : "text-ink-muted hover:bg-elevated/60 hover:text-ink"
                }`}
              >
                <Flag language={g.langDisplay} size="sm" showLabel={false} />
                <span className="min-w-0 flex-1 break-words font-medium leading-tight">
                  {g.langDisplay}
                </span>
                {hasSelected && <span aria-hidden className="h-1.5 w-1.5 rounded-full bg-accent" />}
                <span className="text-[10.5px] tabular-nums text-ink-subtle">
                  {g.variants.length}
                </span>
              </button>
            );
          })}
          {generatedOptions.length > 0 && (
            <>
              <div className="mt-1.5 mb-0.5 px-2.5 text-[10px] font-bold uppercase tracking-[0.16em] text-ink-subtle">
                {tr("Translations")}
              </div>
              {generatedOptions.map((option) => (
                <button
                  key={option.key}
                  onClick={() => {
                    setSearchFocusLang(option.key);
                    setSearchOpen(true);
                  }}
                  className={`flex items-center gap-2 rounded-md px-2.5 py-2 text-start text-[12.5px] transition-colors ${
                    searchOpen && searchFocusLang === option.key
                      ? "bg-elevated text-ink ring-1 ring-edge"
                      : "text-ink-muted hover:bg-elevated/60 hover:text-ink"
                  }`}
                >
                  <Sparkles size={14} strokeWidth={2} className="shrink-0" />
                  <span className="min-w-0 flex-1 break-words font-medium leading-tight">
                    {option.label}
                  </span>
                  <span className="text-[10.5px] tabular-nums text-ink-subtle">{option.count}</span>
                </button>
              ))}
            </>
          )}
        </aside>

        {/* Track list section */}
        <section className="flex min-h-0 min-w-0 flex-1 flex-col">
          {props.engine === "html5" && <CaptionProcessing />}
          {!searchOpen && languageTracks.length > 0 && (activeGroup || allLangs) && (
            <div className="flex flex-wrap items-center gap-1.5 border-b border-edge-soft bg-canvas/15 px-3 py-2">
              <Tab active={sourceFilter === "all"} onClick={() => setSourceFilter("all")}>
                {tr("All")} <Count value={languageTracks.length} />
              </Tab>
              <Tab
                active={sourceFilter === "embedded"}
                onClick={() => setSourceFilter("embedded")}
                disabled={totalEmbedded === 0}
              >
                {tr("Embedded")} <Count value={totalEmbedded} />
              </Tab>
              <Tab
                active={sourceFilter === "external"}
                onClick={() => setSourceFilter("external")}
                disabled={totalExternal === 0}
              >
                {tr("External")} <Count value={totalExternal} />
              </Tab>
              <span className="ms-auto flex items-center gap-1">
                <ToggleChip
                  active={bySource}
                  onClick={() => {
                    writeBySource(!bySource);
                    setBySource(!bySource);
                  }}
                  label={tr("Sort by source")}
                />
                <ToggleChip
                  active={!hideHI}
                  onClick={() => setHideHI((v) => !v)}
                  label={tr("HI")}
                  hint={hideHI ? tr("Hidden") : tr("Shown")}
                />
                <ToggleChip
                  active={forcedOnly}
                  onClick={() => setForcedOnly((v) => !v)}
                  label={tr("Forced")}
                />
              </span>
            </div>
          )}

          {!searchOpen && betterMatch && (
            <div className="flex shrink-0 items-center gap-3 border-b border-edge-soft bg-accent/[0.07] px-3 py-2">
              <span className="min-w-0 flex-1 truncate text-[12px] text-ink-muted">
                <span className="font-semibold text-ink">{tr("Better match")}</span>
                <span className="text-ink-subtle"> · </span>
                {variantTitle(betterMatch.track)}
              </span>
              <button
                type="button"
                onClick={applyBestMatch}
                className="shrink-0 rounded-full bg-accent px-2.5 py-1 text-[11.5px] font-semibold text-canvas transition-[filter] hover:brightness-110"
              >
                {tr("Use it")}
              </button>
            </div>
          )}

          {search?.status === "searching" && (
            <p className="flex shrink-0 items-center gap-2 border-b border-edge-soft px-3 py-1.5 text-[11.5px] text-ink-subtle">
              <Loader2 size={12} className="animate-spin motion-reduce:animate-none" />
              {tr("Searching every source for more subtitles…")}
            </p>
          )}
          {search?.status === "idle" && search.lastAdded != null && (
            <p className="flex shrink-0 items-center gap-2 border-b border-edge-soft px-3 py-1.5 text-[11.5px] text-ink-subtle">
              <span className="flex-1">
                {search.lastAdded > 0
                  ? tr("Added {count} more subtitles.", { count: search.lastAdded })
                  : tr("No new subtitles found beyond what is already listed.")}
              </span>
              <button
                type="button"
                onClick={() => search.dismiss()}
                aria-label={tr("Dismiss")}
                className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-ink-subtle transition-colors hover:bg-raised hover:text-ink"
              >
                <X size={11} strokeWidth={2.6} />
              </button>
            </p>
          )}
          {/* With your own mpv this list is always empty, so the note shows even while searching. */}
          {(externalMpv || (searchIdle && totalExternal === 0)) && (
            <div
              role="status"
              className="flex shrink-0 flex-wrap items-center gap-3 border-b border-edge-soft px-3 py-2 text-[11.5px] text-ink-muted"
            >
              <span className="min-w-0 flex-1 basis-32">
                {externalMpv
                  ? tr(
                      "Harbor sends its subtitles to your mpv. Pick one in mpv's own subtitle menu.",
                    )
                  : totalEmbedded > 0
                    ? tr("Only embedded subtitles are available right now.")
                    : tr("No subtitles in your languages right now.")}
              </span>
              {searchIdle && (
                <button
                  type="button"
                  onClick={() => search?.refresh()}
                  className="shrink-0 rounded-full bg-elevated px-3 py-1.5 font-semibold text-ink ring-1 ring-edge-soft transition-colors hover:bg-raised"
                >
                  {tr("Search all sources again")}
                </button>
              )}
            </div>
          )}

          {searchOpen ? (
            <div className="flex min-h-0 flex-1 flex-col">
              <SearchSection
                {...props}
                focusLang={searchFocusLang}
                focusLabel={
                  generatedOptions.find((option) => option.key === searchFocusLang)?.label ?? null
                }
                onClearFocus={() => setSearchFocusLang(null)}
              />
            </div>
          ) : (
            <div className="flex-1 overflow-y-auto">
              {justImported && <ImportBanner name={justImported} />}
              {props.pictureSubtitlesOnly && !tracks.length ? (
                <p className="px-5 py-6 text-[13.5px] text-ink-muted">
                  {tr("Picture subtitles need a paired computer.")}
                </p>
              ) : languageTracks.length === 0 ? (
                // Tracks the language setting hides are named by the note below instead.
                hiddenTracks.length === 0 &&
                !externalMpv && (
                  <EmptyState searchSettled={searchSettled} veryNewMovie={veryNewMovie} />
                )
              ) : visibleVariants.length === 0 ? (
                <p className="px-5 py-6 text-[13.5px] text-ink-muted">
                  {tr("No tracks match these filters. Try toggling HI/SDH or Forced.")}
                </p>
              ) : (
                <div className="flex flex-col gap-0.5 p-2">
                  {sourceGroups
                    ? sourceGroups.map((group) => {
                        const open = !closedSources.has(group.source);
                        return (
                          <SourceSection
                            key={group.source}
                            source={group.source}
                            count={group.tracks.length}
                            open={open}
                            hasSelected={group.tracks.some((t) => t.id === selectedId)}
                            onToggle={() =>
                              setClosedSources((closed) => {
                                const next = new Set(closed);
                                if (!next.delete(group.source)) next.add(group.source);
                                return next;
                              })
                            }
                          >
                            {group.tracks.map(renderVariant)}
                          </SourceSection>
                        );
                      })
                    : visibleVariants.map(renderVariant)}
                  {search && (
                    <button
                      type="button"
                      disabled={search.status === "searching"}
                      onClick={() => search.refresh()}
                      className="mt-1 flex items-center justify-center gap-2 rounded-lg px-3 py-2.5 text-[12px] font-medium text-ink-subtle transition-colors hover:bg-raised hover:text-ink disabled:cursor-not-allowed disabled:hover:bg-transparent disabled:hover:text-ink-subtle"
                    >
                      <RotateCw
                        size={12}
                        strokeWidth={2.2}
                        className={
                          search.status === "searching"
                            ? "animate-spin motion-reduce:animate-none"
                            : ""
                        }
                      />
                      {search.status === "searching"
                        ? tr("Searching…")
                        : tr("Not the one? Search every source again")}
                    </button>
                  )}
                </div>
              )}
              {hiddenTracks.length > 0 && (
                <HiddenLanguagesNote
                  count={hiddenTracks.length}
                  onShowAll={() => {
                    setShowOtherLanguages(true);
                    setActiveLang(ALL_LANGS);
                  }}
                />
              )}
            </div>
          )}

          {localError && (
            <div className="shrink-0 border-t border-edge-soft bg-danger/10 px-3 py-1.5 text-[11.5px] text-danger">
              {localError}
            </div>
          )}

          <div className="flex shrink-0 items-stretch border-t border-edge-soft">
            <button
              onClick={() => {
                setSearchFocusLang(null);
                setSearchOpen((v) => !v);
              }}
              className="flex flex-1 items-center gap-2 px-3 py-2 text-start text-[12px] font-semibold text-ink-muted transition-colors hover:bg-canvas/40 hover:text-ink"
            >
              <SearchIcon size={12} strokeWidth={2.2} />
              {searchOpen ? tr("Hide search") : tr("Find more subtitles")}
            </button>
            {isTauri && (
              <HoverTooltip label={tr("Load a .srt or .ass from your computer")} align="end">
                <button
                  onClick={() => void loadLocal()}
                  className="flex h-full shrink-0 items-center gap-2 border-s border-edge-soft px-3 py-2 text-[12px] font-semibold text-ink-muted transition-colors hover:bg-canvas/40 hover:text-ink"
                >
                  <FolderOpen size={12} strokeWidth={2.2} />
                  {tr("Load file")}
                </button>
              </HoverTooltip>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
