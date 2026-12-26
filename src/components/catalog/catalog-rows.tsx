import { FeedFaces, useCatalogFaces, type ShelfBadge } from "./catalog-faces";
import { catalogRuns } from "./catalog-runs";
import { ChevronRight } from "lucide-react";
import { memo, useContext, useMemo } from "react";
import { LazyMount } from "@/components/lazy-mount";
import { PickCard } from "@/components/pick-card";
import { TopRankCard } from "@/components/top-rank-card";
import { Row, usePosterRow } from "@/components/row";
import { RowControls } from "@/views/home/row-controls";
import { useHideAnimeRows } from "@/lib/anime-hide";
import type { Meta } from "@/lib/cinemeta";
import { useT } from "@/lib/i18n";
import {
  applyPageRows,
  movePageRow,
  orderedRowKeys,
  renamePageRow,
  togglePageRowHidden,
  type PageRowCustomization,
} from "@/lib/page-rows";
import { SceneHome, sceneHomeEnabled } from "@/views/home/scene-home";
import { catalogItems, catalogShelf, type SceneItem } from "@/views/home/scene-model";
import { useContextMenuActions } from "@/lib/context-menu";
import { isCardAnimeId } from "@/lib/card-anime";
import { useViewActions } from "@/lib/view";
import { HARBOR_CHART_MIN, HarborRankCard } from "@/themes/harbor/harbor-rank-card";
import { useHarborRows } from "@/themes/harbor/use-harbor-rows";

export const MAX_PER_ROW = 30;

export type CatalogRow = {
  key: string;
  title: string;
  metas: Meta[];
  fetcher?: (page: number) => Promise<Meta[]>;
  hasMore?: boolean;
  variant?: "rank";
  /** A block that is not a strip of posters, such as Continue Watching. It moves and hides like the rest. */
  node?: (title: string) => React.ReactNode;
  /** The block shows its own name, which a new one would not reach. */
  fixedName?: boolean;
};

const BUILT_IN_CATALOG_ROW_KEYS: Readonly<Record<string, true>> = {
  trending: true,
  "in-theaters": true,
  "critics-acclaim": true,
  "all-time-greats": true,
  "hidden-gems": true,
  "under-90": true,
  "coming-soon": true,
  "decade-2010": true,
  "decade-90": true,
  "decade-80": true,
  "decade-70": true,
  "black-and-white": true,
  "lang-jp": true,
  "lang-kr": true,
  "lang-fr": true,
  doc: true,
  "on-the-air": true,
  fresh: true,
  "net-hbo": true,
  "net-netflix": true,
  "net-apple": true,
  "net-amc": true,
  "net-fx": true,
  "net-disney": true,
  "net-amazon": true,
  limited: true,
  "prestige-drama": true,
  comedy: true,
  crime: true,
  scifi: true,
  "doc-series": true,
  "all-time": true,
  "long-runners": true,
  kdrama: true,
  british: true,
  top10: true,
  "cinemeta-top": true,
  "cinemeta-animation": true,
  "cinemeta-family": true,
  "trending-kids": true,
  "animated-movies": true,
  "g-pg-picks": true,
  "kids-tv": true,
  "family-tv": true,
  "adventures-kids": true,
  "sing-along-kids": true,
  continueWatching: true,
  "kids-worlds": true,
  "kids-play-zone": true,
};

function isBuiltInCatalogRow(key: string): boolean {
  return (
    BUILT_IN_CATALOG_ROW_KEYS[key] === true ||
    key.startsWith("mood-") ||
    key.startsWith("cinemeta-genre-")
  );
}

function RowTitle({
  row,
  title,
  kids = false,
}: {
  row: CatalogRow;
  title: string;
  kids?: boolean;
}) {
  const t = useT();
  const { openGrid } = useViewActions();
  if (!row.fetcher) return <>{title}</>;
  return (
    <button
      onClick={() => openGrid({ title, fetcher: row.fetcher!, initial: row.metas, initialPage: 0 })}
      className={`group/see inline-flex items-center gap-1.5 transition-colors ${
        kids ? "text-[#0e3a43] hover:text-[#1f8f88]" : "text-ink hover:text-ink-muted"
      }`}
    >
      {title}
      <span className="inline-flex items-center gap-0.5 text-[12px] font-medium text-ink-subtle opacity-0 transition-opacity duration-200 group-hover/see:opacity-100">
        {t("See all")}
        <ChevronRight size={14} strokeWidth={2.4} className="dir-icon" />
      </span>
    </button>
  );
}

// Memoized for the same reason as the home rows: these views re-render while their rows load, and
// rebuilding the whole row tree each time cascades into every card. Callers pass stable props
// (memoized rows, useCallback handlers, string prefixes).
export const CatalogRows = memo(function CatalogRows({
  rows,
  editMode,
  custom,
  onPersist,
  scrollPrefix,
  onLoadMore,
  flagRerunKeys,
  kids = false,
}: {
  rows: CatalogRow[];
  editMode: boolean;
  custom: PageRowCustomization;
  onPersist: (next: PageRowCustomization) => void;
  scrollPrefix: string;
  onLoadMore: (key: string) => void | Promise<unknown>;
  flagRerunKeys?: string[];
  kids?: boolean;
}) {
  const t = useT();
  const { openGrid } = useViewActions();
  const shown = useHideAnimeRows(rows);
  const posterRow = usePosterRow(148, kids);
  const harborRows = useHarborRows({ kids });
  const allKeys = useMemo(() => shown.map((r) => r.key), [shown]);
  const display = useMemo(() => applyPageRows(shown, custom, editMode), [shown, custom, editMode]);
  const orderKeys = useMemo(() => orderedRowKeys(allKeys, custom), [allKeys, custom]);
  const titleFor = (row: CatalogRow) =>
    row.key in custom.renamed || !isBuiltInCatalogRow(row.key)
      ? row.title
      : // Mood rows join two headings, "This Afternoon · Date Night".
        row.title
          .split(" · ")
          .map((part) => t(part))
          .join(" · ");
  const viewAllFor = (row: CatalogRow, title: string) =>
    row.fetcher
      ? () => openGrid({ title, fetcher: row.fetcher!, initial: row.metas, initialPage: 0 })
      : undefined;
  const firstStrip = display.findIndex((row) => !row.node);
  const renderRow = (row: CatalogRow, i: number) => {
    const hidden = custom.hidden.includes(row.key);
    if (hidden && !editMode) return null;
    const idx = orderKeys.indexOf(row.key);
    const title = titleFor(row);
    const eager = !!row.node || i < firstStrip + 2;
    const viewAll = viewAllFor(row, title);
    const rowEl = row.node ? (
      row.node(title)
    ) : row.variant === "rank" ? (
      <Row
        title={<RowTitle row={row} title={title} kids={kids} />}
        titleClassName={kids ? "text-[#0e3a43]" : "text-ink"}
        titleScale={kids ? 1.28 : 1}
        min={harborRows ? HARBOR_CHART_MIN : 216}
        shape="rank"
        scrollKey={`${scrollPrefix}:${row.key}`}
        onViewAll={viewAll}
        viewAllClassName={kids ? "text-[#0e3a43]/70 hover:text-[#1f8f88]" : undefined}
      >
        {row.metas
          .slice(0, 10)
          .map((m, ri) =>
            harborRows ? (
              <HarborRankCard key={m.id} meta={m} place={ri + 1} />
            ) : (
              <TopRankCard key={m.id} meta={m} rank={ri + 1} />
            ),
          )}
      </Row>
    ) : (
      <Row
        title={<RowTitle row={row} title={title} kids={kids} />}
        titleClassName={kids ? "text-[#0e3a43]" : "text-ink"}
        titleScale={kids ? 1.28 : 1}
        {...posterRow}
        scrollKey={`${scrollPrefix}:${row.key}`}
        onEndReached={row.hasMore ? () => onLoadMore(row.key) : undefined}
        onViewAll={viewAll}
        viewAllClassName={kids ? "text-[#0e3a43]/70 hover:text-[#1f8f88]" : undefined}
      >
        {row.metas.map((m) => (
          <PickCard key={m.id} meta={m} flagRerun={flagRerunKeys?.includes(row.key)} kids={kids} />
        ))}
      </Row>
    );
    return (
      <div
        key={row.key}
        data-scroll-anchor={`row:${row.key}`}
        className={row.node ? "empty:hidden" : undefined}
      >
        {editMode && (
          <RowControls
            name={title}
            hidden={hidden}
            canMoveUp={idx > 0}
            canMoveDown={idx >= 0 && idx < orderKeys.length - 1}
            onMoveUp={() => onPersist(movePageRow(custom, allKeys, row.key, -1))}
            onMoveDown={() => onPersist(movePageRow(custom, allKeys, row.key, 1))}
            onToggleHidden={() => onPersist(togglePageRowHidden(custom, row.key))}
            onRename={(label) => onPersist(renamePageRow(custom, row.key, label))}
            onResetName={() => onPersist(renamePageRow(custom, row.key, ""))}
            isRenamed={row.key in custom.renamed}
            canRename={!row.fixedName}
            kids={kids}
          />
        )}
        {!hidden && (eager ? rowEl : <LazyMount minHeight={340}>{rowEl}</LazyMount>)}
      </div>
    );
  };
  if (
    !sceneHomeEnabled() ||
    kids ||
    editMode ||
    (scrollPrefix !== "movies" && scrollPrefix !== "shows")
  )
    return <>{display.map(renderRow)}</>;
  const catalog = `standard-${scrollPrefix}` as const;
  const scene = (shelves: CatalogRow[], start: number, scope?: string) => (
    <CatalogScene
      key={`catalog:${scope ?? ""}`}
      catalog={catalog}
      scope={scope && `${catalog}:${scope}`}
      rows={shelves
        .filter((row) => row.metas.length)
        .map((row) => {
          const title = titleFor(row);
          return {
            row,
            title,
            viewAll: viewAllFor(row, title),
            onEndReached:
              row.hasMore && row.variant !== "rank" ? () => onLoadMore(row.key) : undefined,
          };
        })}
      fallback={() => shelves.map((row, i) => renderRow(row, i + start))}
    />
  );
  const runs = catalogRuns(
    display.map((row) => ({ key: row.key, catalog: row.node ? undefined : row })),
  );
  // The shelves keep one surface from the first empty paint, before any row is in.
  if (!runs.length && !display.some((row) => !row.node))
    return [...display.map(renderRow), scene([], display.length)];
  const content: React.ReactNode[] = [];
  let index = 0;
  for (const { start, end, scope } of runs) {
    for (; index < start; index++) content.push(renderRow(display[index], index));
    content.push(scene(display.slice(start, end), start, scope));
    index = end;
  }
  for (; index < display.length; index++) content.push(renderRow(display[index], index));
  return content;
});

type CatalogProps = {
  scope?: string;
  catalog: "standard-home" | "standard-movies" | "standard-shows" | "standard-anime";
  rows: {
    row: CatalogRow;
    stageRefresh?: boolean;
    title: string;
    header?: React.ReactNode;
    lookupNames?: Record<string, string>;
    viewAll?: () => void;
    onEndReached?: () => void;
  }[];
  fallback: () => React.ReactNode;
};
export function CatalogScene(props: CatalogProps) {
  const faces = useContext(FeedFaces);
  return faces ? <CatalogSurface {...props} faces={faces} /> : <StandaloneCatalog {...props} />;
}

function StandaloneCatalog(props: CatalogProps) {
  const faces = useCatalogFaces(props.catalog === "standard-anime");
  return <CatalogSurface {...props} faces={faces} />;
}
export function CatalogSurface({
  catalog,
  scope,
  badge,
  rows,
  fallback,
  faces,
  feed,
}: Omit<CatalogProps, "catalog"> & {
  catalog: CatalogProps["catalog"] | "standard-feed";
  faces: ReturnType<typeof useCatalogFaces>;
  badge?: ShelfBadge;
  feed?: { width: number; caption: number; scope: string };
}) {
  const { openMeta, openManga } = useViewActions();
  const { open } = useContextMenuActions();
  const t = useT();
  const getItem = useMemo(
    () =>
      catalogItems((meta, lookup) => ({
        meta,
        ...faces(lookup, badge?.(meta)),
        activate: () =>
          meta.type === "manga"
            ? openManga(meta.id)
            : openMeta(meta, isCardAnimeId(meta.id) ? { exact: true } : undefined),
        contextMenu: (event) => open(event, { kind: "meta", meta }),
      })),
    [faces, badge, openManga, openMeta, open],
  );
  const cards = useMemo(
    () => (metas: Meta[], count: number, lookupNames?: Record<string, string>) => {
      const items: SceneItem[] = [];
      for (let i = 0; i < count; i++) {
        const meta = metas[i];
        items.push(getItem(meta, lookupNames?.[meta.id]));
      }
      return items;
    },
    [getItem],
  );
  const scene = rows.map(
    ({ row, title, header, lookupNames, viewAll, onEndReached, stageRefresh }) => {
      const ranked = row.variant === "rank";
      return catalogShelf(
        {
          key: row.key,
          title,
          header,
          wide: false,
          ranked,
          stageRefresh,
          onEndReached,
          viewAll,
          // Reserve track width only. Feed pagination can extend the same
          // fixed sprite strip without rebuilding visible artwork.
          capacity: ranked
            ? undefined
            : Math.max(feed ? 128 : MAX_PER_ROW + 1, row.metas.length + (viewAll ? 1 : 0)),
        },
        { metas: row.metas, cards, lookupNames, moreLabel: viewAll ? t("See all") : undefined },
      );
    },
  );
  return (
    <SceneHome catalog={catalog} scope={scope} feed={feed} picture={false} rows={scene}>
      <CatalogFallback render={fallback} />
    </SceneHome>
  );
}
function CatalogFallback({ render }: { render: () => React.ReactNode }) {
  return render();
}
