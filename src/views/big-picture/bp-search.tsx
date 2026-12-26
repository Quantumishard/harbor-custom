import { useEffect, useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { Meta } from "@/lib/cinemeta";
import { useSearch } from "@/lib/search-context";
import { useSettings } from "@/lib/settings";
import { useView } from "@/lib/view";
import { SFX } from "@/lib/sfx";
import { isAndroid } from "@/lib/platform";
import { BpKeyboardSheet } from "./bp-keyboard-sheet";
import { setBpFocus, markBpInteracted } from "./use-bp-focus";
import { BpMosaic } from "./bp-mosaic";
import { CssGridScene } from "@/components/catalog/css-grid-scene";
import { BpResultCard, resultTemplate } from "./bp-result-card";
import { BpProgressiveList } from "./bp-progressive-list";
import { useBpT } from "./bp-i18n";
import type { BpCatalog } from "./use-bp-catalog";
import {
  bpSectionCount,
  useBpSearch,
  type BpSearchFilter,
  type BpSearchSection,
} from "./use-bp-search";
import { BpRecentRow, BpSearchChips, BpSearchField } from "./search/bp-search-input";
import { useBpLivePlay } from "./use-bp-live";
import { SceneHome, sceneHomeEnabled, supportsSceneTheme } from "../home/scene-home";
import { posterFace } from "./bp-tile-face";
import { searchSceneReader, markedSearchRows, type SceneRow } from "../home/scene-model";
import { useBpSceneMarks } from "./use-bp-scene-marks";
import { bpSearchCellReader } from "./search/bp-search-cells";
import {
  bpGroupRenders,
  uniqueCells,
  type BpGroupShape,
  type BpGroupSource,
  retrySceneItem,
  type BpGroupState,
} from "./search/bp-search-group";
import {
  BpSearchResults,
  BpWaitingResults,
  bpSearchSlotsEmpty,
  type BpSearchSlot,
} from "./search/bp-search-results";
import { BpEmptyState } from "./bp-empty";
import { bpSearchEmptyMessage } from "./search/bp-search-empty";

const SUGGESTED_COLUMNS = "repeat(auto-fill, minmax(clamp(210px, 17vw, 330px), 1fr))";
const SUGGESTED_GAP = "clamp(11px,1vw,21px)";
const CHIPS_SCOPE = { containIntrinsicSize: "auto 76px" } as const;

const IDLE_WASH =
  "linear-gradient(to bottom, color-mix(in oklab, var(--bp-page) 74%, transparent) 0%, color-mix(in oklab, var(--bp-page) 82%, transparent) 46%, color-mix(in oklab, var(--bp-page) 92%, transparent) 100%)";

// Results own the screen once there are any, so the mosaic sinks rather than
// unmounting. Unmounting it pops, and re-mounting it on the next empty field
// pays for the poster columns twice.
const RESULTS_WASH =
  "linear-gradient(to bottom, color-mix(in oklab, var(--bp-page) 92%, transparent) 0%, color-mix(in oklab, var(--bp-page) 95%, transparent) 46%, color-mix(in oklab, var(--bp-page) 98%, transparent) 100%)";

// Exhaustive on purpose. A new section kind should fail the build here rather
// than fall through to a skeleton the wrong shape, which changes the row height
// on settle and drags the rail out from under a ring that is already moving.
const SHAPE_OF: Record<BpSearchSection["kind"], BpGroupShape> = {
  top: "hero",
  titles: "wide",
  people: "people",
  anime: "poster",
  manga: "poster",
  music: "card",
  ebooks: "poster",
  livetv: "card",
  collections: "banner",
  addonIndex: "card",
};

// Three bands, so the rail reads as What we found / Everything else / Where it
// came from rather than one undifferentiated stack of twenty rows.
const BAND_OF: Record<BpSearchFilter, string> = {
  all: "core",
  top: "core",
  movie: "core",
  series: "core",
  people: "core",
  anime: "more",
  manga: "more",
  music: "more",
  ebooks: "more",
  livetv: "more",
  collections: "more",
  characters: "more",
  addons: "addons",
};

function bpAddonSource(s: BpSearchSection): BpGroupSource | undefined {
  if (!s.key.startsWith("addon:")) return undefined;
  return { id: s.key.slice("addon:".length), name: s.label, logo: s.logo };
}

// The engine's four states, kept whole. An addon row reports what the addon
// actually did; every other slot is pending until the fixed sources settle and
// then simply has content or does not.
function bpSlotState(s: BpSearchSection): BpGroupState {
  if (s.pending) return "pending";
  if (s.addonState) return s.addonState;
  return bpSectionCount(s) > 0 ? "ok" : "empty";
}

let lastChosen: { q: string; id: BpSearchFilter } = { q: "", id: "all" };

export function BpSearch({
  onSelect,
  rows,
}: {
  onSelect: (m: Meta) => void;
  rows: BpCatalog["rows"];
}) {
  const { settings } = useSettings();
  const t = useBpT();
  const { query, recent, recordRecent, clearRecent } = useSearch();
  const { openManga, openEBook, setView } = useView();

  // The filter is chosen against one query and is meaningless against the next,
  // so it is derived rather than stored. A chip that survives into a new search
  // collapses every later result set to one group with nothing on screen saying
  // why. Deriving it also keeps the reset out of an effect, so the rail is never
  // built filtered and then rebuilt unfiltered a frame later.
  // Opening a result unmounts this page, so Back has to find the filter again.
  const [chosen, setChosen] = useState(lastChosen);
  useEffect(() => {
    lastChosen = chosen;
  }, [chosen]);
  const filter: BpSearchFilter = chosen.q === query ? chosen.id : "all";
  const search = useBpSearch(filter);
  const { setQuery, clear, busy, settled, idle, active, chips, slots, total, retry } = search;
  const { hasResults, noResults, tmdbUnavailable, filterStale } = search;

  const failedCount = slots.reduce((n, s) => (s.addonState === "failed" ? n + 1 : n), 0);

  const suggestions = useMemo(() => {
    if (!idle) return [];
    const seen = new Set<string>();
    const out: Meta[] = [];
    for (const row of rows) {
      for (const m of row.metas) {
        if (seen.has(m.id) || !m.poster) continue;
        seen.add(m.id);
        out.push(m);
        if (out.length >= 60) return out;
      }
    }
    return out;
  }, [idle, rows]);

  const inputRef = useRef<HTMLInputElement | null>(null);
  // Leave the sheet in place for its slide transition. On the TV renderer,
  // build the keys on the first explicit activation and retain their layout.
  const [typing, setTyping] = useState<boolean | undefined>(() =>
    sceneHomeEnabled() ? undefined : false,
  );

  // The keyboard is a bottom sheet that only exists once the field is activated.
  // The sheet lands the ring on its own first key when it opens, so this just
  // flips the state; on Android the OS keyboard drives the native input instead.
  const startTyping = useCallback(() => {
    markBpInteracted();
    setTyping(true);
    if (isAndroid()) inputRef.current?.focus();
  }, []);

  // The only way out of the sheet, wired to the Done key and to Back. The ring
  // returns to the field so the next OK reopens the keyboard where it left off.
  const stopTyping = useCallback(() => {
    setTyping(false);
    setBpFocus(inputRef.current, { silent: true });
  }, []);

  // Neither provider responses nor edits change the key layout. Apply each
  // press to the latest text, including repeats batched in a single frame.
  const keyboard = useMemo(
    () =>
      isAndroid() ? null : (
        <BpKeyboardSheet
          open={typing}
          onChar={(c) => setQuery((text) => text + c)}
          onBackspace={() => setQuery((text) => text.slice(0, -1))}
          onClear={clear}
          onDone={stopTyping}
        />
      ),
    [typing, setQuery, clear, stopTyping],
  );

  const mosaicPool = useMemo(() => {
    const seen = new Set<string>();
    const out: Meta[] = [];
    for (const row of rows) {
      for (const m of row.metas) {
        if (seen.has(m.id) || !m.poster) continue;
        seen.add(m.id);
        out.push(m);
        if (out.length >= 42) return out;
      }
    }
    return out;
  }, [rows]);

  const commit = useCallback(() => {
    if (!idle) recordRecent(query);
  }, [idle, query, recordRecent]);

  const pick = useCallback(
    (m: Meta) => {
      commit();
      onSelect(m);
    },
    [commit, onSelect],
  );

  const playChannel = useBpLivePlay();
  const handlers = useMemo(
    () => ({
      onSelect: pick,
      onCommit: commit,
      openManga,
      openEBook,
      openMusic: () => setView("music"),
      playChannel,
    }),
    [pick, commit, openManga, openEBook, setView, playChannel],
  );

  const readCells = useMemo(() => bpSearchCellReader(handlers), [handlers]);

  // One renderer for every state. Splitting settled rows off into a second row
  // component is what made the addon mark appear only while a row was empty and
  // vanish the instant it had something to attribute.
  const railSlots = useMemo<BpSearchSlot[]>(
    () =>
      slots.map((s) => ({
        key: s.key,
        band: BAND_OF[s.group],
        title: s.label,
        state: bpSlotState(s),
        shape: SHAPE_OF[s.kind],
        cells: readCells(s),
        source: bpAddonSource(s),
        portrait: s.portrait,
        // Only an addon row can be retried into existence. Everything else that
        // came back empty came back empty on purpose.
        onRetry: s.addonState === "failed" ? retry : undefined,
      })),
    [slots, readCells, retry],
  );

  const readScene = useMemo(() => searchSceneReader(uniqueCells), []);
  const sceneRows = useMemo(
    () =>
      sceneHomeEnabled()
        ? readScene(
            railSlots.map((s) => {
              if (s.state !== "failed" || !s.onRetry || s.cells.length) return s;
              return {
                ...s,
                failure: {
                  label: t("Didn't answer"),
                  item: retrySceneItem({
                    rowKey: s.key,
                    shape: s.shape,
                    label: t("Try again"),
                    onRetry: s.onRetry,
                  }),
                },
              };
            }),
          )
        : [],
    [railSlots, t, readScene],
  );
  const translateSuggestions = sceneHomeEnabled() && supportsSceneTheme(settings);
  const suggested = useMemo(() => {
    if (!translateSuggestions || !suggestions.length || suggestions.some((m) => m.logo)) return [];
    return [
      {
        key: "suggested",
        wide: true,
        items: suggestions.map((meta) => ({
          meta,
          template: resultTemplate,
          paintKey: "suggested",
          activate: () => {
            SFX.click();
            pick(meta);
          },
        })),
      },
    ];
  }, [translateSuggestions, suggestions, pick]);
  const suggestedGrid = (
    <div
      data-bp-grid
      className="grid pb-[56px]"
      style={{ gridTemplateColumns: SUGGESTED_COLUMNS, gap: SUGGESTED_GAP }}
    >
      <BpProgressiveList route="search" initial={20} batch={4}>
        {suggestions.map((m) => (
          <BpResultCard key={m.id} meta={m} onSelect={pick} />
        ))}
      </BpProgressiveList>
    </div>
  );
  // Reuse the GPU scene while the next query is waiting for its first
  // answer. Hidden results cannot receive focus or clicks. Failed sources
  // and extension-only cells still use the full interactive results rail.
  const waiting =
    translateSuggestions &&
    busy &&
    !idle &&
    railSlots.every((s) => !s.cells.length && s.state !== "failed");
  const previous = useRef<typeof sceneRows>([]);
  useLayoutEffect(() => {
    if (!waiting) previous.current = sceneRows;
  }, [waiting, sceneRows]);
  const displayed = waiting ? previous.current : sceneRows;
  // While all sources are pending there is no focusable content below
  // the fold. Cover the viewport without mounting every addon skeleton.
  const results = waiting ? (
    <BpWaitingResults slots={railSlots} />
  ) : (
    <BpSearchResults slots={railSlots} resetKey={query} />
  );
  const anyShown = railSlots.some((s) => bpGroupRenders(s.state, s.cells.length));
  const showEmpty = idle ? suggestions.length === 0 : settled && bpSearchSlotsEmpty(railSlots);

  return (
    <div className="relative flex h-full flex-col">
      <div className="pointer-events-none absolute inset-0 bg-[var(--bp-page)]" />
      {settings.bigPictureMosaic !== false && (
        <BpMosaic metas={mosaicPool} variant="stage" composite={translateSuggestions} />
      )}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0"
        data-bp-search-wash="idle"
        style={{ background: IDLE_WASH }}
      />
      <div
        aria-hidden
        className={`pointer-events-none absolute inset-0 transition-opacity duration-[var(--bp-dur-slow)] ease-[var(--bp-ease)] motion-reduce:transition-none ${
          idle ? "opacity-0" : "opacity-100"
        }`}
        data-bp-search-wash="results"
        style={{ background: RESULTS_WASH }}
      />

      <div className="relative z-10 flex min-h-0 flex-1 flex-col gap-[clamp(11px,1.4vh,22px)] px-[var(--bp-gutter)] pt-[var(--bp-page-top)]">
        <BpSearchField
          query={query}
          onQuery={setQuery}
          typing={!!typing}
          onStartTyping={startTyping}
          inputRef={inputRef}
        />

        {/* Held for the whole query, not gated on chips arriving. Counts land one
            source at a time, and a strip that appears mid-search shoves the rail
            down under a ring that is already in it. */}
        {!idle && (
          <div
            data-bp-row
            style={CHIPS_SCOPE}
            className="flex min-h-[clamp(44px,4.8vh,56px)] items-center gap-[clamp(6px,0.6vw,12px)]"
          >
            <BpSearchChips fill={translateSuggestions}>
              {chips.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  data-bp-focusable
                  data-bp-chip
                  aria-pressed={active === c.id}
                  onClick={() => {
                    SFX.click();
                    setChosen({ q: query, id: c.id });
                  }}
                  className={`flex h-[clamp(44px,4.8vh,56px)] shrink-0 items-center gap-[clamp(6px,0.5vw,10px)] rounded-full px-[clamp(14px,1.2vw,22px)] text-[clamp(12.5px,1.78vh,20px)] font-semibold transition-colors duration-[var(--bp-dur-fast)] ${
                    active === c.id
                      ? "border border-transparent bg-[var(--bp-on)] text-ink"
                      : "border border-[var(--bp-edge)] text-ink-subtle"
                  }`}
                >
                  {active === c.id && (
                    <span
                      aria-hidden
                      className="h-[clamp(7px,0.9vh,12px)] w-[clamp(7px,0.9vh,12px)] shrink-0 rounded-full bg-current"
                    />
                  )}
                  {c.label}
                  <span className="text-[clamp(10.5px,1.4vh,16px)] font-bold opacity-60">
                    {c.count}
                  </span>
                </button>
              ))}
            </BpSearchChips>
            {/* Never a running total. Printing a count while addons are still
                answering and then growing more rows underneath it reads as the
                app finishing and then glitching. */}
            <span className="ms-auto grid shrink-0 text-end text-[clamp(11px,1.5vh,17px)] font-semibold uppercase tracking-[0.16em] text-ink-subtle">
              {/* Reserve the translated status width so progressive counts never
                  resize the adjacent WebGL viewport. */}
              {translateSuggestions && (
                <>
                  <span aria-hidden className="invisible col-start-1 row-start-1">
                    {t("Searching")}
                  </span>
                  <span aria-hidden className="invisible col-start-1 row-start-1">
                    {t("{n} results", { n: 8888 })}
                  </span>
                </>
              )}
              <span className="col-start-1 row-start-1">
                {busy ? t("Searching") : settled && total > 0 ? t("{n} results", { n: total }) : ""}
              </span>
            </span>
          </div>
        )}

        {!idle && tmdbUnavailable && anyShown && (
          <p className="rounded-[var(--bp-r-md)] border border-[var(--bp-edge-2)] bg-[var(--bp-panel)] px-[clamp(14px,1.2vw,24px)] py-[clamp(10px,1.2vh,18px)] text-[clamp(12px,1.65vh,19px)] font-medium text-ink-muted">
            {t("TMDB is temporarily unavailable, so these results may be incomplete.")}
          </p>
        )}

        {idle ? (
          <div
            data-bp-scroll-y
            className={
              suggested.length
                ? "relative -mx-[var(--bp-gutter)] flex min-h-0 flex-1 flex-col overflow-y-auto px-[var(--bp-gutter)] pt-[10px] [&>*]:shrink-0"
                : "-mx-[var(--bp-gutter)] min-h-0 flex-1 overflow-y-auto px-[var(--bp-gutter)] pb-[var(--bp-hint-h)] pt-[10px] [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
            }
          >
            <BpRecentRow
              recent={recent}
              onPick={(q) => {
                setBpFocus(inputRef.current, { silent: true });
                setQuery(q);
              }}
              onClear={() => {
                setBpFocus(inputRef.current, { silent: true });
                clearRecent();
              }}
            />
            {suggestions.length > 0 && (
              <>
                <h2 className="mb-[clamp(9px,1.1vh,16px)] text-[clamp(11px,1.5vh,17px)] font-semibold uppercase tracking-[0.16em] text-ink-subtle">
                  {t("Suggested")}
                </h2>
                {suggested.length ? (
                  <CssGridScene
                    picture
                    title={t("Suggested")}
                    sections={suggested}
                    columns={SUGGESTED_COLUMNS}
                    gap={SUGGESTED_GAP}
                  >
                    {suggestedGrid}
                  </CssGridScene>
                ) : (
                  suggestedGrid
                )}
              </>
            )}
            {showEmpty && (
              <BpEmptyState
                message={t(
                  "Start typing to search movies, series and everything your addons carry.",
                )}
              />
            )}
          </div>
        ) : showEmpty ? (
          <BpEmptyState
            message={bpSearchEmptyMessage({
              t,
              trimmed: query.trim(),
              tmdbUnavailable,
              hasResults,
              noResults,
              filterStale,
              failedCount,
            })}
            action={failedCount > 0 ? t("Try again") : undefined}
            onAction={failedCount > 0 ? retry : undefined}
          />
        ) : displayed.length ? (
          <>
            <div className={waiting ? "hidden" : "relative flex min-h-0 flex-1 flex-col"}>
              <SearchScene rows={displayed}>{waiting ? null : results}</SearchScene>
            </div>
            {waiting && results}
          </>
        ) : (
          results
        )}
      </div>

      {keyboard}
    </div>
  );
}

function SearchScene({ rows, children }: { rows: SceneRow[]; children: React.ReactNode }) {
  const resolveMarks = useBpSceneMarks(rows.some((row) => row.items[0]?.template === posterFace));
  const mark = useMemo(() => markedSearchRows(posterFace, resolveMarks), [resolveMarks]);
  const marked = useMemo(() => rows.map(mark), [rows, mark]);
  return (
    <SceneHome picture search rows={marked}>
      {children}
    </SceneHome>
  );
}
