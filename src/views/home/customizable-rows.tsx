import { CatalogScene } from "@/components/catalog/catalog-rows";
import { sceneHomeEnabled } from "@/lib/scene/scene-page";
import { ChevronRight } from "lucide-react";
import { HomeGroups } from "@/components/home-groups";
import { memo, useMemo } from "react";
import { LazyMount } from "@/components/lazy-mount";
import { Profiled } from "@/components/profiled";
import { releaseYear } from "@/lib/release-info";
import { PickCard } from "@/components/pick-card";
import { Row, usePosterRow } from "@/components/row";
import { isAndroid, isMobilePhoneLayout, isTvBuild } from "@/lib/platform";
import { CustomSourcesRow } from "@/components/custom-sources-row";
import { TopRankCard } from "@/components/top-rank-card";
import { useT } from "@/lib/i18n";
import {
  homeRowAddonLabel,
  isPinnedRow,
  pinnedRowMoves,
  pinnedSpot,
  type HomeRowCustomization,
} from "@/lib/home-customization";
import { StreamingRail } from "@/components/streaming-rail";
import { useViewActions } from "@/lib/view";
import type { HomeRow } from "./home-types";
import { RowControls } from "./row-controls";
import type { WatchedSet } from "@/lib/playback-history";
import { collapseWatchedKeys, isTitleWatched } from "@/lib/watched-title";
import { useSettings } from "@/lib/settings";
import { HARBOR_CHART_MIN, HarborRankCard } from "@/themes/harbor/harbor-rank-card";
import { useHarborHomeRow, withHomeSpotlight } from "@/themes/harbor/home-rows";

type Translate = (key: string, vars?: Record<string, string | number>) => string;

const BUILT_IN_HOME_ROW_TITLES: Readonly<Record<string, string>> = {
  "library-groups": "My Groups",
  streaming: "Your Streaming",
  collections: "Collections",
  "christmas-picks": "Christmas Picks",
  "tmdb-trending-movies": "Trending This Week",
  "tmdb-now-playing": "In Theaters Now",
  "tmdb-popular-movies": "Popular Movies",
  "tmdb-trending-tv": "Trending Series",
  "tmdb-on-the-air": "On The Air",
  "tmdb-popular-tv": "Popular Series",
  "tmdb-top-rated-tv": "Top Rated Series",
  "tmdb-top-rated-movies": "Top Rated Movies",
  "cm-top-movies": "Top 10 on Stremio",
  "cm-popular": "Popular Movies",
  "cm-drama": "Top 10 Drama",
  "cm-trending-tv": "Trending Series",
  "cm-comedy": "Top 10 Comedy",
  "cm-action": "Action Hits",
  "cm-scifi": "Sci-Fi & Fantasy",
  "cm-thriller": "Thrillers",
  "cm-animation": "Animated Movies",
  "cm-horror": "Horror",
  "cm-romance": "Romance",
  "cm-adventure": "Adventure",
  "cm-documentary": "Documentaries",
  "cm-mystery": "Mystery",
  "cm-fantasy": "Fantasy",
  "cm-drama-tv": "Drama Series",
  "cm-comedy-tv": "Comedy Series",
  "cm-crime-tv": "Crime Series",
  "anime-airing": "Trending Anime",
  "anime-new": "New Anime Releases",
  "anime-popular": "Popular Anime",
  "anime-upcoming": "Upcoming Anime",
  "harbor-favorites": "Favorites",
  "harbor-watchlist": "My Watchlist",
  "trakt-watchlist": "Your Trakt Watchlist",
  "trakt-upcoming": "Up Next on Trakt",
  "trakt-recs-movies": "Trakt Recommends: Movies",
  "trakt-recs-shows": "Trakt Recommends: Series",
  "simkl-watching-shows": "Watching TV Shows on Simkl",
  "simkl-watching-anime": "Watching Anime on Simkl",
  "simkl-plantowatch-movies": "Plan to Watch Movies on Simkl",
  "simkl-plantowatch-shows": "Plan to Watch TV Shows on Simkl",
  "simkl-plantowatch-anime": "Plan to Watch Anime on Simkl",
  "simkl-upcoming": "Up Next on Simkl",
  "simkl-trending": "Simkl Trending Today",
};

export function displayRowTitle(row: HomeRow, renamed: boolean, t: Translate): string {
  if (renamed) return row.name;
  return BUILT_IN_HOME_ROW_TITLES[row.key] === row.name ? t(row.name) : row.name;
}

function isUnreleased(m: { releaseDate?: string; releaseInfo?: string }): boolean {
  if (m.releaseDate) {
    const t = Date.parse(m.releaseDate);
    if (!Number.isNaN(t)) return t > Date.now();
  }
  const yr = releaseYear(m.releaseInfo);
  if (!Number.isNaN(yr)) return yr > new Date().getFullYear();
  return false;
}

export function visibleHomeMetas(
  row: HomeRow,
  languages: string[] | undefined,
  hideUnreleased: boolean,
  watched?: (meta: HomeRow["metas"][number]) => boolean,
) {
  return row.metas.filter(
    (m) =>
      typeof m.id === "string" &&
      (!languages?.length || !m.originalLanguage || languages.includes(m.originalLanguage)) &&
      !watched?.(m) &&
      (!hideUnreleased || !isUnreleased(m)),
  );
}

/** The faint addon name beside a Home row's title. `spaced` is for a title with no gap of its own. */
export function RowAddonTag({ label, spaced }: { label: string | null; spaced?: boolean }) {
  if (!label) return null;
  return (
    <span
      data-row-addon=""
      className={`inline-block max-w-[16rem] truncate rounded-full bg-elevated px-2 py-[2px] align-middle text-[11px] font-medium tracking-normal text-ink-subtle ${spaced ? "ms-1.5" : ""}`}
    >
      {label}
    </span>
  );
}

function RowTitle({
  row,
  title,
  addonLabel,
}: {
  row: HomeRow;
  title: string;
  addonLabel: string | null;
}) {
  const t = useT();
  const { openGrid } = useViewActions();

  if (!row.fetcher)
    return (
      <>
        {title}
        <RowAddonTag label={addonLabel} spaced />
      </>
    );
  return (
    <button
      onClick={() => openGrid({ title, fetcher: row.fetcher!, initial: row.metas, initialPage: 0 })}
      className="group/see inline-flex items-center gap-1.5 text-ink transition-colors hover:text-ink-muted"
    >
      {title}
      <RowAddonTag label={addonLabel} />
      <span className="inline-flex items-center gap-0.5 text-[12px] font-medium text-ink-subtle opacity-0 transition-opacity duration-200 group-hover/see:opacity-100">
        {t("See all")}
        <ChevronRight size={14} strokeWidth={2.4} className="dir-icon" />
      </span>
    </button>
  );
}

// Memoized on purpose: Home re-renders often while its rows load, and without this every one of
// those re-renders rebuilt the whole row tree and cascaded into the cards (measured as a single
// 184ms render). Its props are all stable — useCallback handlers, memoized row arrays, primitives.
type CustomizableRowsProps = {
  rows: HomeRow[];
  editMode: boolean;
  customization: HomeRowCustomization;
  orderKeys: string[];
  /** Pinned blocks still in their own spot above the rows. */
  unmoved: string[];
  onMove: (key: string, delta: -1 | 1) => void;
  onToggleHidden: (key: string) => void;
  onRename: (key: string, label: string) => void;
  onToggleNumerals: (key: string) => void;
  onToggleHero?: (key: string) => void;
  onLoadMore: (key: string) => void | Promise<unknown>;
  onDeleteCustomSource?: (key: string) => void;
  onEditFolderImages?: (
    sourceId: string,
    folderId: string,
    cover: string,
    gif: string,
    layout?: "CLASSIC" | "GRID",
  ) => void;
  hideWatched?: boolean;
  watchedSet?: Set<string>;
  localWatched?: WatchedSet;
  stremioWatched?: Set<string>;
  homeLanguages?: string[];
};

export const CustomizableRows = memo(function CustomizableRows({
  rows,
  ...props
}: CustomizableRowsProps) {
  if (!props.editMode && isTvBuild() && sceneHomeEnabled())
    return <HomeCatalog rows={rows} {...props} />;
  return <NativeRows rows={rows} {...props} />;
});

function NativeRows({ rows, ...props }: CustomizableRowsProps) {
  return (
    <>
      {rows.map((row, rowIndex) => (
        <Profiled key={row.key} id={`home.row-position.${rowIndex}`}>
          <CustomizableRow {...props} row={row} eager={rowIndex < 2} />
        </Profiled>
      ))}
    </>
  );
}

function useRowView({
  editMode,
  customization,
  hideWatched,
  watchedSet,
  localWatched,
  stremioWatched,
  homeLanguages,
}: Omit<CustomizableRowsProps, "rows">) {
  const { openGrid } = useViewActions();
  const t = useT();
  const mobilePreview = isMobilePhoneLayout();
  const { settings } = useSettings();
  const hideUnreleased = settings.hideUnreleased;
  const traktKeys = useMemo(
    () => collapseWatchedKeys(watchedSet ?? new Set<string>()),
    [watchedSet],
  );
  const isWatched = (m: { id: string; name?: string }) =>
    isTitleWatched(m, { traktKeys, localWatched, stremioWatched });
  return (row: HomeRow) => {
    const hidden = customization.hidden.includes(row.key);
    if (hidden && !editMode) return null;
    const metas = visibleHomeMetas(
      row,
      homeLanguages,
      hideUnreleased,
      hideWatched ? isWatched : undefined,
    );
    if (
      (hideWatched || hideUnreleased || (homeLanguages && homeLanguages.length > 0)) &&
      metas.length === 0 &&
      !row.sourceRow &&
      !row.libraryGroups &&
      !isPinnedRow(row.key)
    )
      return null;
    const title = displayRowTitle(row, row.key in customization.renamed, t);
    const addonLabel = homeRowAddonLabel(row, title, editMode || !!customization.addonNames);
    const viewAll = row.fetcher
      ? () => openGrid({ title, fetcher: row.fetcher!, initial: row.metas, initialPage: 0 })
      : mobilePreview && metas.length > 0
        ? () => openGrid({ title, fetcher: async () => [], initial: metas })
        : undefined;
    const ranked = (customization.numerals ?? []).includes(row.key) && metas.length >= 10;
    return { hidden, metas, title, addonLabel, viewAll, ranked };
  };
}

// Keep source folders and library groups at their original positions. Only
// contiguous poster shelves share a virtual range and its artwork budget.
function HomeCatalog({ rows, ...props }: CustomizableRowsProps) {
  const viewFor = useRowView(props);
  const parts: React.ReactNode[] = [];
  let group: React.ComponentProps<typeof CatalogScene>["rows"] = [];
  let native: HomeRow[] = [];
  let after = "";
  function flush() {
    if (!group.length) return;
    const fallbackRows = native;
    parts.push(
      <CatalogScene
        key={"catalog:" + after}
        catalog="standard-home"
        rows={group}
        fallback={() => <NativeRows {...props} rows={fallbackRows} />}
      />,
    );
    native = [];
    group = [];
  }
  for (const row of rows) {
    const view = viewFor(row);
    if (!view) continue;
    const { metas, title, ranked, addonLabel, viewAll } = view;
    if (row.sourceRow || row.libraryGroups || !metas.length) {
      flush();
      parts.push(<CustomizableRow {...props} key={"custom:" + row.key} row={row} eager />);
      after = row.key;
      continue;
    }
    native.push(row);
    group.push({
      row: { key: row.key, title, metas, variant: ranked ? "rank" : undefined },
      title,
      header: (
        <>
          <RowTitle row={row} title={title} addonLabel={addonLabel} />
        </>
      ),
      viewAll,
      onEndReached: !ranked && row.hasMore ? () => props.onLoadMore(row.key) : undefined,
    });
  }
  flush();
  return <>{parts}</>;
}

const CustomizableRow = memo(function CustomizableRow(
  props: Omit<CustomizableRowsProps, "rows"> & { row: HomeRow; eager: boolean },
) {
  const {
    row,
    eager,
    editMode,
    customization,
    orderKeys,
    unmoved,
    onMove,
    onToggleHidden,
    onRename,
    onToggleNumerals,
    onToggleHero,
    onLoadMore,
    onDeleteCustomSource,
    onEditFolderImages,
  } = props;
  const mobilePreview = isMobilePhoneLayout();
  const compactLookahead = mobilePreview && isAndroid() && !editMode;
  const posterRow = usePosterRow();
  const harbor = useHarborHomeRow(row.key, (customization.numerals ?? []).includes(row.key));
  const view = useRowView(props)(row);
  if (!view) return null;
  const { hidden, metas, title, addonLabel, viewAll, ranked } = view;
  const idx = orderKeys.indexOf(row.key);
  const pinned = isPinnedRow(row.key);
  const moves = pinned
    ? pinnedRowMoves(orderKeys, row.key, pinnedSpot(row.key, mobilePreview), unmoved)
    : { up: idx > 0, down: idx >= 0 && idx < orderKeys.length - 1 };
  const renderRow = () => {
    let rowEl;
    if (row.services) {
      rowEl = <StreamingRail title={title} services={row.services} />;
    } else if (row.block) {
      rowEl = row.block(title, addonLabel);
    } else if (row.libraryGroups) {
      rowEl = <HomeGroups title={title} groups={row.libraryGroups} />;
    } else if (row.sourceRow) {
      rowEl = (
        <CustomSourcesRow
          sourceRow={row.sourceRow}
          editMode={editMode}
          onEditFolderImages={onEditFolderImages}
        />
      );
    } else if (ranked) {
      rowEl = (
        <Row
          title={<RowTitle row={row} title={title} addonLabel={addonLabel} />}
          min={mobilePreview ? 118 : harbor.numberCard ? HARBOR_CHART_MIN : 180}
          shape="rank"
          compactLookahead={compactLookahead}
          scrollKey={`home:${row.key}`}
          onViewAll={viewAll}
        >
          {metas
            .slice(0, 10)
            .map((m, i) =>
              harbor.numberCard ? (
                <HarborRankCard key={m.id} meta={m} place={i + 1} />
              ) : (
                <TopRankCard key={m.id} meta={m} rank={i + 1} />
              ),
            )}
        </Row>
      );
    } else {
      rowEl = (
        <Row
          {...posterRow}
          title={<RowTitle row={row} title={title} addonLabel={addonLabel} />}
          compactLookahead={compactLookahead}
          scrollKey={`home:${row.key}`}
          onEndReached={row.hasMore ? () => onLoadMore(row.key) : undefined}
          onViewAll={viewAll}
        >
          {withHomeSpotlight(harbor.spotlight, metas, (m, i) => (
            <PickCard key={`${m.id}-${i}`} meta={m} />
          ))}
        </Row>
      );
    }
    return rowEl;
  };
  return (
    <div key={row.key} data-scroll-anchor={`row:${row.key}`}>
      {editMode && (
        <RowControls
          name={title}
          hidden={hidden}
          canMoveUp={moves.up}
          canMoveDown={moves.down}
          onMoveUp={() => onMove(row.key, -1)}
          onMoveDown={() => onMove(row.key, 1)}
          onToggleHidden={() => onToggleHidden(row.key)}
          onRename={(label) => onRename(row.key, label)}
          onResetName={() => onRename(row.key, "")}
          isRenamed={row.key in customization.renamed}
          numeralsActive={(customization.numerals ?? []).includes(row.key)}
          canNumerals={row.metas.length >= 10}
          onToggleNumerals={pinned ? undefined : () => onToggleNumerals(row.key)}
          heroActive={customization.heroSource === row.key}
          canHero={row.metas.some((m) => m.background || m.poster)}
          onToggleHero={pinned ? undefined : () => onToggleHero?.(row.key)}
          onDelete={row.sourceRow ? () => onDeleteCustomSource?.(row.key) : undefined}
        />
      )}
      {!hidden &&
        (eager || pinned ? (
          renderRow()
        ) : (
          <LazyMount
            minHeight={340}
            rootMargin={compactLookahead ? "600px 0px" : isTvBuild() ? "8000px 0px" : undefined}
          >
            <HomeRowContent render={renderRow} />
          </LazyMount>
        ))}
    </div>
  );
});

function HomeRowContent({ render }: { render: () => React.ReactNode }) {
  return render();
}
