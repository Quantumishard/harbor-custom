import type { Meta } from "@/lib/cinemeta";
import type { GridTracks } from "@/lib/scene/css-grid";
import type { HomeRow } from "./home-types";

export type SceneItem = {
  focus?: () => void;
  paintKey?: string;
  pressed?: boolean;
  icons?: readonly HTMLImageElement[];
  layers?: readonly (HTMLImageElement | null)[];
  originalArt?: string;
  artWidth?: number;
  onArtError?: () => void;
  artwork?: (signal: AbortSignal) => Promise<string[]>;
  resolveMarks?: (meta: Meta) => SceneItem["marks"];
  marks?: {
    label: string;
    bookmark: "off" | "topStart" | "topEnd" | "bottomStart" | "bottomEnd";
    watched?: "topEnd" | "bottomEnd";
    local: boolean;
    ribbon?: { image: HTMLImageElement; side: "left" | "right" };
  };
  template?: (item: SceneItem, loaded: boolean) => import("react").ReactElement;
  episode?: {
    tag: string;
    number: number;
    facts: string;
    synopsis?: string;
    rating?: number;
    imdb?: boolean;
    watched: boolean;
    next?: string;
    filler?: string;
    airDate?: string;
    countdown?: string;
    alternatives: string[];
  };
  rank?: number;
  meta: Meta;
  resumeItem?: import("@/lib/stremio").LibraryItem;
  progress?: number;
  activate: () => void;
  contextMenu?: (event: MouseEvent) => void;
  seeAll?: boolean;
};
// A catalog can contain thousands of posters. Resolve badges only for
// cards in the preparation window, once per immutable catalog snapshot.
export function scenePaintItems() {
  const normal = new WeakMap<SceneItem, SceneItem>();
  const ranks = new WeakMap<SceneItem, SceneItem>();
  return (item: SceneItem, ranked: boolean): SceneItem => {
    if (!item.resolveMarks) return item;
    const ready = ranked ? ranks : normal;
    const cached = ready.get(item);
    if (cached) return cached;
    const marks = item.resolveMarks(item.meta);
    const paint = {
      ...item,
      marks: ranked && marks?.ribbon ? { ...marks, ribbon: undefined } : marks,
    };
    ready.set(item, paint);
    return paint;
  };
}

export type SearchShape = "hero" | "wide" | "people" | "card" | "poster" | "banner";
export type SceneRow = {
  stageRefresh?: boolean;
  trackClass?: string;
  trackHeading?: boolean;
  focusOverlay?: import("react").ReactElement;
  cell?: import("@/lib/scene/card-template").TrackSize;
  autofocus?: boolean;
  template?: SceneItem["template"];
  episodes?: { anime: boolean; start: number };
  cast?: boolean;
  searchShape?: SearchShape;
  searchFailure?: string;
  key: string;
  title: string;
  wide: boolean;
  ranked: boolean;
  itemCount?: number;
  catalogSource?: CatalogSource;
  items: SceneItem[];
  onEndReached?: () => void;
  viewAll?: () => void;
  capacity?: number;
  gridColumns?: number;
  gridTracks?: GridTracks;
  gridHeading?: string;
  header?: import("react").ReactNode;
};

export type GridSection = {
  key: string;
  heading?: string;
  wide?: boolean;
  items: SceneItem[];
};

export function gridSceneRows(
  title: string,
  sections: GridSection[],
  tracks: GridTracks,
  more?: () => void,
): SceneRow[] {
  const rows: SceneRow[] = [];
  const { columns } = tracks;
  if (!Number.isSafeInteger(columns) || columns < 1) return rows;
  for (const section of sections) {
    for (let i = 0; i < section.items.length; i += columns) {
      rows.push({
        key: section.key + "-" + i,
        title,
        gridColumns: columns,
        gridTracks: tracks,
        gridHeading: i === 0 ? section.heading : undefined,
        wide: !!section.wide,
        ranked: false,
        items: section.items.slice(i, i + columns),
      });
    }
  }
  if (more) for (const row of rows.slice(-4)) row.onEndReached = more;
  return rows;
}

export function posterGridRows(
  title: string,
  items: SceneItem[],
  columns: number,
  more?: () => void,
): SceneRow[] {
  return gridSceneRows(title, [{ key: "grid", items }], { columns, gap: 18, rowGap: 20 }, more);
}

export function cardPaintKey(
  row: SceneRow,
  item: SceneItem,
  shelf: Pick<Shelf, "w" | "h" | "pad" | "caption">,
) {
  const search = !!row.searchShape;
  const parts = [
    item.meta.id,
    item.meta.poster,
    item.meta.background,
    item.meta.name,
    item.paintKey,
    item.pressed,
    item.meta.imdbRating,
    item.marks?.label,
    item.marks?.bookmark,
    item.marks?.local,
    item.marks?.watched,
    item.marks?.ribbon?.side,
    item.progress,
    item.episode && JSON.stringify(item.episode),
    row.searchShape,
    search && !!item.template,
    search || row.cast || item.template ? item.meta.description : undefined,
    item.rank,
    shelf.pad,
    shelf.caption,
    item.seeAll,
    shelf.w,
    shelf.h,
  ];
  // Search and painted catalogs can revisit a texture after the source
  // changes. Provider strings can contain delimiters and an award can
  // change without moving to another corner of the card.
  if (search || (item.template && item.paintKey != null)) {
    parts.push(item.meta.type, item.marks?.ribbon?.image.src);
    return JSON.stringify(parts);
  }
  return parts.join("|");
}

type SearchCells = readonly { scene?: SceneItem }[];
type SearchSlot<T extends SearchCells> = {
  key: string;
  title: string;
  shape: SearchShape;
  state: string;
  cells: T;
  failure?: { label: string; item: SceneItem };
};

// The provider reader keeps cell arrays stable for unchanged results. Only
// translate a newly arrived shelf, even if earlier results moved down a row.
export function searchSceneReader<T extends SearchCells>(unique: (cells: T) => SearchCells) {
  const cache = new WeakMap<T, SceneRow>();
  return (slots: readonly SearchSlot<T>[]) => {
    const rows: SceneRow[] = [];
    for (const slot of slots) {
      // An unsupported action must remain reachable in the DOM fallback.
      const retry = slot.state === "failed" ? slot.failure : undefined;
      if (slot.state === "failed" && !retry) return [];
      if (!slot.cells.length && !retry) continue;
      const prior = !retry && cache.get(slot.cells);
      if (
        prior &&
        prior.key === slot.key &&
        prior.title === slot.title &&
        prior.searchShape === slot.shape
      ) {
        rows.push(prior);
        continue;
      }
      const items: SceneItem[] = retry ? [retry.item] : [];
      for (const cell of unique(slot.cells)) {
        if (!cell.scene) return [];
        items.push(cell.scene);
      }
      const row = {
        key: slot.key,
        title: slot.title,
        searchShape: slot.shape,
        searchFailure: retry?.label,
        ranked: false,
        wide: ["wide", "hero", "banner"].includes(slot.shape),
        items,
      };
      if (!retry) cache.set(slot.cells, row);
      rows.push(row);
    }
    return rows;
  };
}

// Keep the item identities used by scenePaintItems until the user's badge
// snapshot changes. Never mutate a row shared with the native fallback.
export function markedSearchRows(
  poster: NonNullable<SceneItem["template"]>,
  resolveMarks: SceneItem["resolveMarks"],
) {
  const cache = new WeakMap<SceneRow, SceneRow>();
  return (row: SceneRow) => {
    if (row.items[0]?.template !== poster) return row;
    const prior = cache.get(row);
    if (prior) return prior;
    const marked = { ...row, items: row.items.map((item) => ({ ...item, resolveMarks })) };
    cache.set(row, marked);
    return marked;
  };
}

export type SceneCatalogRow = Pick<
  HomeRow,
  "key" | "name" | "metas" | "sourceRow" | "libraryGroups"
> &
  Partial<Pick<HomeRow, "fetcher" | "page" | "hasMore">> & {
    stageRefresh?: boolean;
    onEndReached?: () => void;
  };
// Keep the same navigation order as the DOM rail when optional feeds arrive late.
export function orderSceneRows(
  order: readonly { key: string }[],
  shelves: readonly (SceneRow | undefined)[],
): SceneRow[] {
  const byKey = new Map<string, SceneRow>();
  for (const shelf of shelves)
    if (shelf && (shelf.itemCount ?? shelf.items.length)) byKey.set(shelf.key, shelf);
  const rows: SceneRow[] = [];
  for (const { key } of order) {
    const row = byKey.get(key);
    if (row) rows.push(row);
  }
  return rows;
}

// Scope closures to the current selection handler and badge snapshot.
// Progressive feeds reuse most of the same Meta records between updates.
export function catalogItems(create: (meta: Meta, lookup?: string) => SceneItem) {
  const cache = new WeakMap<Meta, SceneItem>();
  const aliases = new WeakMap<Meta, { lookup: string; item: SceneItem }>();
  return (meta: Meta, lookup?: string) => {
    if (lookup) {
      const prior = aliases.get(meta);
      if (prior?.lookup === lookup) return prior.item;
      const item = create(meta, lookup);
      aliases.set(meta, { lookup, item });
      return item;
    }
    let item = cache.get(meta);
    if (!item) {
      item = create(meta);
      cache.set(meta, item);
    }
    return item;
  };
}

export function catalogPosters(
  select: (meta: Meta) => void,
  resolveMarks: SceneItem["resolveMarks"],
) {
  const item = catalogItems((meta) => ({ meta, resolveMarks, activate: () => select(meta) }));
  // Filters can rebuild the array around unchanged Meta objects. Keep at
  // most one run per leading item, scoped to this handler and badge set.
  const runs = new WeakMap<Meta, SceneItem[]>();
  function cards(metas: Meta[], count: number) {
    if (!count) return [];
    const first = metas[0];
    const prior = runs.get(first);
    if (prior?.length === count) {
      let i = 0;
      while (i < count && prior[i].meta === metas[i]) i++;
      if (i === count) return prior;
    }
    const result: SceneItem[] = [];
    for (let i = 0; i < count; i++) result.push(item(metas[i]));
    runs.set(first, result);
    return result;
  }
  const shelves = new WeakMap<Meta[], SceneRow>();
  return { item, cards, shelves };
}

type CatalogSource = {
  metas: Meta[];
  cards: (metas: Meta[], count: number, lookupNames?: Record<string, string>) => SceneItem[];
  lookupNames?: Record<string, string>;
  moreLabel?: string;
};

// Both layouts can measure and order a whole catalog without creating
// poster handlers until a shelf enters the artwork lookahead window.
export function catalogShelf(
  props: Omit<SceneRow, "items" | "itemCount" | "catalogSource">,
  source: CatalogSource,
): SceneRow {
  const { metas, cards, lookupNames, moreLabel } = source;
  const count = props.ranked ? Math.min(metas.length, 10) : metas.length;
  let items: SceneItem[] | undefined;
  return {
    ...props,
    itemCount: count + (props.viewAll ? 1 : 0),
    catalogSource: source,
    get items() {
      if (items) return items;
      items = cards(metas, count, lookupNames);
      if (props.viewAll)
        items = items.concat({
          meta: { id: "see-all:" + props.key, type: "other", name: moreLabel ?? props.title },
          activate: props.viewAll,
          seeAll: true,
        });
      return items;
    },
  };
}

function sameCatalogSource(a: SceneRow, b: SceneRow) {
  const left = a.catalogSource,
    right = b.catalogSource;
  if (
    !left ||
    !right ||
    left.cards !== right.cards ||
    left.lookupNames !== right.lookupNames ||
    left.moreLabel !== right.moreLabel
  )
    return false;
  if (left.metas === right.metas) return true;
  const count = a.ranked ? Math.min(left.metas.length, 10) : left.metas.length;
  for (let i = 0; i < count; i++) if (left.metas[i] !== right.metas[i]) return false;
  return true;
}

export function sceneRows(
  rows: SceneCatalogRow[],
  ranks: ReadonlySet<string>,
  resume: SceneItem[],
  resumeTitle: string,
  select: ((meta: Meta) => void) | ReturnType<typeof catalogPosters>,
  top?: { title: string; metas: Meta[] },
): SceneRow[] {
  const result: SceneRow[] = [];
  if (resume.length)
    result.push({ key: "cw", title: resumeTitle, wide: true, ranked: false, items: resume });
  const cards = (metas: Meta[], count = metas.length) => {
    if (typeof select !== "function") return select.cards(metas, count);
    const visible = count === metas.length ? metas : metas.slice(0, count);
    return visible.map((meta) => ({ meta, activate: () => select(meta) }));
  };
  if (top && top.metas.length >= 10)
    result.push({
      key: "top10",
      title: top.title,
      wide: false,
      ranked: true,
      items: cards(top.metas, 10),
    });
  for (const row of rows) {
    if (!row.metas.length || row.sourceRow || row.libraryGroups) continue;
    const ranked = ranks.has(row.key) && row.metas.length >= 10;
    const { metas, key, name: title, stageRefresh } = row;
    const count = ranked ? 10 : metas.length;
    const onEndReached = ranked ? undefined : row.onEndReached;
    const prior = typeof select !== "function" ? select.shelves.get(metas) : undefined;
    if (
      prior &&
      prior.key === key &&
      prior.title === title &&
      prior.onEndReached === onEndReached &&
      prior.ranked === ranked &&
      !!prior.stageRefresh === !!stageRefresh &&
      prior.itemCount === count
    ) {
      result.push(prior);
      continue;
    }
    const props = {
      key,
      ...(stageRefresh && { stageRefresh: true }),
      title,
      wide: false,
      ranked,
      ...(onEndReached && { onEndReached, capacity: Math.max(128, count) }),
    };
    if (typeof select === "function") {
      result.push({ ...props, items: cards(metas, count) });
      continue;
    }
    const shelf = catalogShelf(props, { metas, cards: select.cards });
    select.shelves.set(metas, shelf);
    result.push(shelf);
  }
  return result;
}

export type Cursor = { row: number; col: number };
export type SceneSelection = { shelf: string; title: string };

export function findSelection(rows: SceneRow[], selection: SceneSelection): Cursor | undefined {
  const row = rows.findIndex((r) => r.key === selection.shelf);
  const col = rows[row]?.items.findIndex((i) => i.meta.id === selection.title) ?? -1;
  if (col >= 0) return { row, col };
  // Resizing a responsive grid or inserting items can move the saved card.
  if (rows[0]?.gridColumns) {
    for (let i = 0; i < rows.length; i++) {
      const j = rows[i].items.findIndex((item) => item.meta.id === selection.title);
      if (j >= 0) return { row: i, col: j };
    }
  }
  return undefined;
}
export type Direction = "up" | "down" | "left" | "right";

export function moveInScene(rows: SceneRow[], cursor: Cursor, dir: Direction): Cursor | null {
  if (rows[cursor.row]?.gridColumns && (dir === "left" || dir === "right")) {
    const next = cursor.col + (dir === "left" ? -1 : 1);
    if (next < 0 && cursor.row > 0)
      return { row: cursor.row - 1, col: rows[cursor.row - 1].items.length - 1 };
    if (next === rows[cursor.row].items.length && rows[cursor.row + 1])
      return { row: cursor.row + 1, col: 0 };
  }
  const row = cursor.row + (dir === "up" ? -1 : dir === "down" ? 1 : 0);
  const col = cursor.col + (dir === "left" ? -1 : dir === "right" ? 1 : 0);
  if (!rows[row] || col < 0 || (row === cursor.row && col >= rows[row].items.length)) return null;
  return { row, col: Math.min(col, rows[row].items.length - 1) };
}

function episodeCopyHeight(row: SceneRow) {
  const lines = row.items.some((item) => item.episode?.synopsis);
  const copy = row.episodes?.anime ? (lines ? 195 : 133) : lines ? 154 : 105;
  return copy + (row.items.some((item) => item.episode?.countdown) ? 26 : 0);
}

function sameShelf(a: SceneRow, b: SceneRow) {
  return !(
    a.key !== b.key ||
    a.trackClass !== b.trackClass ||
    a.trackHeading !== b.trackHeading ||
    a.cell?.w !== b.cell?.w ||
    a.cell?.h !== b.cell?.h ||
    a.cell?.gap !== b.cell?.gap ||
    a.cell?.before !== b.cell?.before ||
    a.cell?.after !== b.cell?.after ||
    a.title !== b.title ||
    a.ranked !== b.ranked ||
    a.wide !== b.wide ||
    a.capacity !== b.capacity ||
    a.gridColumns !== b.gridColumns ||
    a.gridTracks?.gap !== b.gridTracks?.gap ||
    a.gridTracks?.rowGap !== b.gridTracks?.rowGap ||
    a.gridTracks?.rowHeight !== b.gridTracks?.rowHeight ||
    a.gridHeading !== b.gridHeading ||
    !!a.header !== !!b.header ||
    a.focusOverlay !== b.focusOverlay ||
    a.cast !== b.cast ||
    a.searchShape !== b.searchShape ||
    a.searchFailure !== b.searchFailure ||
    a.episodes?.start !== b.episodes?.start ||
    a.episodes?.anime !== b.episodes?.anime ||
    (a.episodes && episodeCopyHeight(a) !== episodeCopyHeight(b)) ||
    !!a.template !== !!b.template ||
    !!a.viewAll !== !!b.viewAll ||
    (a.itemCount ?? a.items.length) !== (b.itemCount ?? b.items.length)
  );
}

// Only ordinary catalog posters can use the displaced row's measurements.
// Check the keys without materializing cards for distant shelves.
export function insertedPosterShelf(before: SceneRow[], after: SceneRow[]) {
  if (after.length !== before.length + 1) return -1;
  const index = before.findIndex((row, i) => row.key !== after[i].key);
  if (index < 0) return -1;
  const incoming = after[index];
  for (const row of [before[index], incoming]) {
    if (
      !row.catalogSource ||
      row.wide ||
      row.ranked ||
      row.cell ||
      row.trackClass ||
      row.gridColumns
    )
      return -1;
  }
  for (let i = 0; i < before.length; i++) {
    if (before[i].key === incoming.key || (i >= index && before[i].key !== after[i + 1].key))
      return -1;
  }
  return index;
}

// Badges, queue previews and other late data only replace texture content.
// Reuse the mounted nodes and the active glide when every slot keeps its role.
export function repaintablePrefix(before: SceneRow[], after: SceneRow[], start = 0) {
  let i = start;
  for (; i < before.length && i < after.length; i++) {
    const a = before[i],
      b = after[i];
    if (a === b) continue;
    if (!sameShelf(a, b)) return i;
    if (sameCatalogSource(a, b) || a.items === b.items) continue;
    for (let j = 0; j < a.items.length; j++) {
      const item = a.items[j],
        next = b.items[j];
      if (
        item.meta.id !== next.meta.id ||
        item.seeAll !== next.seeAll ||
        !!item.template !== !!next.template
      )
        return i;
    }
  }
  return i;
}

export function canRepaintShelves(before: SceneRow[], after: SceneRow[], start = 0) {
  return (
    before.length === after.length && repaintablePrefix(before, after, start) === before.length
  );
}

// Compare paint inputs in place. Serializing the entire catalog allocated
// a second copy of every artwork URL on each feed update and tab change.
export function stableCatalogRows(before: SceneRow[], after: SceneRow[]) {
  let i = 0;
  for (; i < before.length && i < after.length; i++) {
    const a = before[i],
      b = after[i];
    if (a === b) continue;
    if (!sameShelf(a, b)) break;
    if (sameCatalogSource(a, b) || a.items === b.items) continue;
    for (let j = 0; j < a.items.length; j++) {
      const item = a.items[j],
        next = b.items[j];
      if (item === next) continue;
      if (
        item.resolveMarks !== next.resolveMarks ||
        item.paintKey !== next.paintKey ||
        item.pressed !== next.pressed ||
        item.progress !== next.progress ||
        item.marks?.label !== next.marks?.label ||
        item.marks?.bookmark !== next.marks?.bookmark ||
        item.marks?.watched !== next.marks?.watched ||
        item.marks?.local !== next.marks?.local ||
        item.marks?.ribbon?.side !== next.marks?.ribbon?.side ||
        item.rank !== next.rank ||
        item.seeAll !== next.seeAll ||
        !!item.template !== !!next.template ||
        item.meta.id !== next.meta.id ||
        (a.searchShape && item.meta.type !== next.meta.type) ||
        item.meta.name !== next.meta.name ||
        item.meta.poster !== next.meta.poster ||
        item.meta.background !== next.meta.background ||
        item.meta.imdbRating !== next.meta.imdbRating ||
        ((a.searchShape || a.cast || item.template) &&
          item.meta.description !== next.meta.description) ||
        (item.episode !== next.episode &&
          JSON.stringify(item.episode) !== JSON.stringify(next.episode))
      )
        return i;
    }
  }
  return i;
}

export function isGridAppend(before: SceneRow[], after: SceneRow[]) {
  return (
    !!before[0]?.gridColumns &&
    after.length >= before.length &&
    (after.length > before.length ||
      after[before.length - 1].items.length > before[before.length - 1].items.length) &&
    before.every(
      (r, i) =>
        r.gridColumns === after[i].gridColumns &&
        r.gridHeading === after[i].gridHeading &&
        r.gridTracks?.gap === after[i].gridTracks?.gap &&
        r.gridTracks?.rowGap === after[i].gridTracks?.rowGap &&
        r.gridTracks?.rowHeight === after[i].gridTracks?.rowHeight &&
        r.wide === after[i].wide &&
        r.key === after[i].key &&
        r.items.every((item, col) => {
          const next = after[i].items[col];
          return (
            !!next &&
            !!item.template === !!next.template &&
            (item.meta === next.meta ||
              (item.meta.id === next.meta.id &&
                item.meta.poster === next.meta.poster &&
                item.meta.background === next.meta.background &&
                item.meta.name === next.meta.name &&
                item.meta.description === next.meta.description &&
                item.meta.imdbRating === next.meta.imdbRating)) &&
            item.resolveMarks === next.resolveMarks &&
            item.paintKey === next.paintKey &&
            item.progress === next.progress &&
            item.marks?.label === next.marks?.label &&
            item.marks?.watched === next.marks?.watched &&
            item.marks?.bookmark === next.marks?.bookmark &&
            item.marks?.local === next.marks?.local &&
            item.marks?.ribbon?.side === next.marks?.ribbon?.side
          );
        }),
    )
  );
}

// Keep scrolling through a page boundary without rebuilding Yoga or
// repositioning the recycled cells. A trailing action moves after new cards.
export function canExtendShelves(before: SceneRow[], after: SceneRow[], limits: number[]) {
  return (
    before.length > 0 &&
    before.length === after.length &&
    before.every((old, i) => {
      const next = after[i];
      if (old === next || (sameShelf(old, next) && sameCatalogSource(old, next))) return true;
      if (
        old.key !== next.key ||
        old.title !== next.title ||
        old.ranked !== next.ranked ||
        old.wide !== next.wide ||
        old.searchShape !== next.searchShape ||
        !!old.header !== !!next.header ||
        !!old.viewAll !== !!next.viewAll
      )
        return false;
      if (
        next.items.length !== old.items.length &&
        (!old.onEndReached ||
          next.items.length < old.items.length ||
          next.items.length > (old.capacity ?? 0) ||
          limits[i] >= old.items.length)
      )
        return false;
      return old.items.every((item, j) => item.seeAll || item.meta === next.items[j].meta);
    })
  );
}

// Catalogs resolve independently. A late Continue Watching insertion must
// not switch the title currently selected by the remote.
export function restoreSceneCursor(
  before: SceneRow[],
  after: SceneRow[],
  cursor: Cursor,
  opening = false,
): Cursor {
  // The initial row is provisional until the splash reveals Home.
  if (opening && cursor.row === 0 && cursor.col === 0) return cursor;
  const old = before[cursor.row];
  const id = old?.items[cursor.col]?.meta.id;
  if (old?.gridColumns && id) {
    const match = findSelection(after, { shelf: old.key, title: id });
    if (match) return match;
  }
  const row = Math.max(
    0,
    after.findIndex((r) => r.key === old?.key),
  );
  if (
    old?.items[cursor.col]?.seeAll &&
    old.key === after[row]?.key &&
    after[row].items.length > old.items.length
  )
    return cursor;
  const col = after[row]?.items.findIndex((i) => i.meta.id === id) ?? -1;
  return { row, col: Math.max(0, col) };
}

// Leave an extra screen beyond the preload range. A single reversal at
// the boundary must not repeatedly discard and decode an entire shelf.
export function shelfResidency(
  distance: number,
  height: number,
  navigating: boolean,
  offscreen = false,
  landing = false,
) {
  // Below a native header, keep the first screen ready but let the visible
  // rails finish loading before warming the rest of a long catalog.
  if (offscreen && distance > height * 1.25) return distance <= height * 6 ? "keep" : "release";
  if (distance <= height * 3.25) return "pin";
  if (!navigating && !landing && distance <= height * 5) return "warm";
  return distance <= height * 6 ? "keep" : "release";
}

export const IDLE_CATALOG_LIMIT = 16;

// Grow the lightweight layout independently from the poster window. Bound
// it even on a home page containing hundreds of custom addon shelves.
export function idleCatalogSlots(mounted: number, count: number) {
  return Math.max(mounted, Math.min(count, mounted + 2, IDLE_CATALOG_LIMIT));
}

// Idle uploads may only borrow space already reserved for resident cards.
// Admit complete rows in order so a distant card cannot outrun a nearer one.
export function idleCoverPrefix(
  shelves: readonly Pick<Shelf, "w" | "h" | "caption" | "columns">[],
  limits: readonly number[],
  start: number,
  end: number,
  available: number,
) {
  for (let i = start; i < end; i++) {
    const { w, h, caption, columns } = shelves[i];
    const count = posterLimit(columns, 0, limits[i], 0);
    available -= 4 * Math.ceil(w) * Math.ceil(h + caption) * count;
    if (available < 0) return i;
  }
  return end;
}

// Idle work should end at the last shelf whose artwork can be prepared.
// Opening a tab gets one small batch of GPU-resident rows. A long pause
// further down the catalog can also warm evictable rows.
export function idleShelfPrefix(
  shelves: readonly { top: number }[],
  row: number,
  height: number,
  mounted: number,
  landing: boolean,
) {
  const limit = Math.min(shelves.length, mounted + (landing ? 3 : 2));
  let end = mounted;
  while (end < limit) {
    const state = shelfResidency(shelves[end].top - shelves[row].top, height, false);
    if (state !== "pin" && (landing || state !== "warm")) break;
    end++;
  }
  return end;
}

// A dense group of short shelves can occupy less than a screen. Always
// cover two viewports and at least three presses, including on reversal.
export function inGlideWindow(
  shelves: readonly { top: number }[],
  selected: number,
  row: number,
  height: number,
) {
  return (
    Math.abs(selected - row) <= 3 ||
    Math.abs(shelves[row].top - shelves[selected].top) <= height * 2
  );
}

// Layout can be many rows ahead of artwork. Only speculate on a mounted
// row that the next preparation pass can actually upload.
export function nextGlideShelf(
  shelves: readonly { top: number }[],
  selected: number,
  height: number,
  mounted: number,
  resident: ReadonlySet<number>,
) {
  for (let i = selected + 1; i < mounted && i < shelves.length; i++) {
    if (!inGlideWindow(shelves, selected, i, height)) break;
    if (!resident.has(i)) return i;
  }
}

// A 325 ms timer can land just after a second Down press and leave the
// next two shelves sharing a single preparation pass. Give cold rows a
// head start. Warm glides and reversals keep the full 310 ms for motion.
export function glidePreparationDelay(
  shelves: readonly { top: number }[],
  selected: number,
  height: number,
  resident: ReadonlySet<number>,
  advancing: boolean,
) {
  return advancing &&
    nextGlideShelf(shelves, selected, height, shelves.length, resident) !== undefined
    ? 230
    : 325;
}

// Keep enough real shelves ahead for held input. Reconcile a batch only
// when the edge is getting close, never on every single Down.
export function shelfPrefix(
  shelves: readonly { top: number }[],
  row: number,
  height: number,
  mounted: number,
  entering: false | "catalog" | "search" = false,
) {
  if (mounted >= shelves.length) return shelves.length;
  const top = shelves[row].top;
  if (shelves[mounted].top > top + height * 2.25) return mounted;
  let end = row + 1;
  const edge = top + height * (entering ? 1.5 : 3.75);
  while (end < shelves.length && shelves[end].top <= edge) end++;
  // Prepare one extra catalog shelf while the first artwork is loading.
  // Never grow past the initial texture window or expand a live search.
  if (entering === "catalog" && end < shelves.length && shelves[end].top <= top + height * 2.25)
    end++;
  return end;
}

// The feed arrows move a viewport at a time. Recycle only slots outside
// both ends of a glide, including when reversing from a partial last page.
export function feedWindow(
  count: number,
  columns: number,
  previous: number,
  selected: number,
  direction = 0,
) {
  const last = Math.max(0, count - columns);
  const left = Math.max(
    0,
    Math.min(
      last,
      direction
        ? previous + direction * columns
        : Math.min(selected, Math.max(previous, selected - columns + 1)),
    ),
  );
  const length = Math.min(count, columns * 2 + 2);
  const first = Math.max(0, Math.min(count - length, Math.min(previous, left) - 1));
  return { left, length, first: Math.max(first, left + Math.min(count, columns) - length) };
}

// Keep the preceding edge visible during the slide and prime the next
// three cards before the remote reaches the right edge.
export function shelfWindow(count: number, columns: number, selected: number, centered = false) {
  const length = Math.min(count, columns + 5);
  const behind = centered ? Math.floor(length / 2) : columns + 1;
  const first = Math.max(0, Math.min(count - length, selected - behind));
  return { first, length };
}

type Shelf = ReturnType<typeof layoutScene>["shelves"][number];

// The first Down moves the second heading to the top of the rail. With
// short service or resume cards this also exposes the next poster row.
// Count the sliver beyond the right gutter as visible, too.
export function openingCard(
  shelves: readonly Pick<Shelf, "top" | "label" | "step" | "pad">[],
  row: number,
  col: number,
  inset: number,
  width: number,
  height: number,
  steps: 1 | 2 = 1,
) {
  const shelf = shelves[row];
  const advance = shelves[Math.min(steps, shelves.length - 1)].top - shelves[0].top;
  return shelf.top + shelf.label < height + advance && inset + shelf.step * col + shelf.pad < width;
}

// Back can land mid-glide. Keep both ends of that motion and one shelf
// beyond each edge so an immediate Up or Down still has artwork.
export function keepParkedShelf(
  shelf: Pick<Shelf, "top" | "label" | "h" | "caption">,
  scroll: number,
  target: number,
  hero: number,
  height: number,
) {
  const span = shelf.label + shelf.h + shelf.caption;
  return (
    shelf.top + span * 2 >= Math.min(scroll, target) + hero &&
    shelf.top <= Math.max(scroll, target) + height + span
  );
}

// Mounting another vertical batch does not move a horizontal shelf toward
// its end. A grid already marks only its final rows with onEndReached.
export function nextScenePage(row: SceneRow | undefined, column: number, columns: number) {
  return row && column >= row.items.length - columns ? row.onEndReached : undefined;
}

// Include the card peeking in at the right edge, plus a head start when
// the user is approaching it. Keep the remaining slots for recycling.
export function posterLimit(columns: number, first: number, length: number, selected: number) {
  return Math.min(first + length, Math.max(first + columns + 1, selected + 4));
}

// A column is relative to its own row. Down from a deeply scrolled
// shelf should land on the card underneath, even across card sizes.
export function nearestColumn(
  source: Shelf,
  sourceX: number,
  col: number,
  dest: Shelf,
  destX: number,
  count: number,
) {
  const center = sourceX + col * source.step + source.pad + source.w / 2;
  return Math.max(
    0,
    Math.min(count - 1, Math.round((center - destX - dest.pad - dest.w / 2) / dest.step)),
  );
}

// Hit the drawn card (including its rank and caption), never the empty
// gutter or the next slot. Tracks can be halfway through a slide on click.
export function sceneHit(
  shelves: readonly Shelf[],
  x: number,
  y: number,
  trackX: (row: number) => number | undefined,
): Cursor | null {
  for (let row = 0; row < shelves.length; row++) {
    const shelf = shelves[row];
    const top = shelf.top + shelf.label;
    if (y < top) break;
    if (y >= top + shelf.h + shelf.caption) continue;
    const left = trackX(row);
    if (left === undefined || x < left) return null;
    const local = x - left;
    const col = Math.floor(local / shelf.step);
    if (local - col * shelf.step >= shelf.w + shelf.pad) return null;
    return { row, col };
  }
  return null;
}

export type CatalogMetrics = {
  inset: number;
  gap: number;
  poster: number;
  wide: number;
  caption?: number;
  label: number;
  after: number;
};

export function layoutScene(
  rows: SceneRow[],
  width: number,
  height: number,
  picture: boolean,
  railOnly = false,
  overlap = 0,
  measure?: ReturnType<typeof import("@/lib/scene/card-template").trackMeasure>,
  metrics?: CatalogMetrics,
) {
  const search = !!rows[0]?.searchShape;
  const scale = search || railOnly ? width / 1920 : height / 1080;
  // Leave room for the ring stroke plus the centered focus zoom.
  const inset = rows[0]?.gridColumns
    ? Math.max(14, Math.ceil(6 + (width / rows[0].gridColumns) * 0.0225))
    : (metrics?.inset ?? Math.round((picture ? 110 : 48) * scale));
  const hero = search || railOnly ? overlap : Math.round((picture ? 582 : 600) * scale);
  let y = hero;
  const shelves = rows.map((row) => {
    const shape = row.searchShape;
    if (row.trackClass && !row.cell && measure) {
      const first = row.items[0];
      const template = first.template ?? row.template;
      if (!template) throw new Error("A CSS track needs a cell template");
      const { w, h, gap, before, after } = measure(row.key, row.trackClass, template(first, true));
      const top = y,
        step = w + gap;
      const label = before + (row.trackHeading ? Math.round(40 * scale) : 0);
      y += label + h + after + Math.round(28 * scale);
      return {
        top,
        label,
        w,
        h,
        pad: 0,
        step,
        gap,
        caption: 0,
        columns: Math.ceil((width - inset) / step),
        shape,
      };
    }
    if (row.episodes) {
      const w = Math.max(212, Math.min(340, Math.round(width * 0.175)));
      const gap = Math.round(20 * scale);
      const step = w + gap;
      const label = Math.round(30 * scale);
      const top = y;
      const h = Math.round((w * 9) / 16 + (w / 336) * episodeCopyHeight(row));
      y += label + h + Math.round(24 * scale);
      return {
        top,
        label,
        w,
        h,
        pad: 0,
        step,
        gap,
        caption: 0,
        columns: Math.ceil((width - inset) / step),
        shape,
        episode: true,
        anime: row.episodes.anime,
      };
    }
    if (row.cell) {
      const { w, h, gap, before, after } = row.cell;
      const label = before + Math.round(40 * scale);
      const step = w + gap;
      const top = y;
      y += label + h + after + Math.round(28 * scale);
      return {
        top,
        label,
        w,
        h,
        pad: 0,
        step,
        gap,
        caption: 0,
        columns: Math.ceil((width - inset) / step),
        shape,
      };
    }
    if (row.cast) {
      const w = Math.max(124, Math.min(196, Math.round(width * 0.1)));
      const h = Math.round(w * 1.5 + 72 * scale);
      const gap = Math.round(22 * scale);
      const label = Math.round(68 * scale);
      const step = w + gap;
      const top = y;
      y += label + h + Math.round(42 * scale);
      return {
        top,
        label,
        w,
        h,
        pad: 0,
        step,
        gap,
        caption: 0,
        columns: Math.ceil((width - inset) / step),
        shape,
        cast: true,
      };
    }
    if (row.gridColumns) {
      const columns = row.gridColumns,
        gap = row.gridTracks?.gap ?? (picture ? 18 : 16);
      const w = Math.floor((width - 2 * inset - (columns - 1) * gap) / columns);
      const h = Math.round(row.gridTracks?.rowHeight ?? (row.wide ? (w * 9) / 16 : w * 1.5)),
        caption = picture ? 0 : 48,
        top = y,
        label = row.gridHeading ? 54 : y === 0 ? Math.max(14, Math.ceil(6 + h * 0.0225)) : 14;
      y += label + h + caption + (row.gridTracks?.rowGap ?? (picture ? 20 : 32)) - 14;
      return { top, label, w, h, pad: 0, step: w + gap, gap, caption, columns, shape };
    }
    if (shape) {
      const sizes: Record<SearchShape, [number, number]> = {
        hero: [576, 324],
        wide: [365, 205],
        banner: [340, 191],
        people: [168, 211],
        poster: [204, 306],
        card: [340, 92],
      };
      const [baseW, baseH] = sizes[shape];
      const w = Math.round(baseW * scale),
        h = Math.round(baseH * scale);
      const gap = Math.round(18 * scale),
        step = w + gap,
        top = y,
        label = Math.round(66 * scale);
      const columns = Math.max(1, Math.ceil((width - inset) / step));
      y += label + h + Math.round(57 * scale);
      return { top, label, w, h, pad: 0, step, gap, caption: 0, columns, shape };
    }
    const gap = metrics?.gap ?? Math.round((picture ? 32 : 20) * scale);
    const available = width - inset * 2;
    const fit = row.wide ? 4 : picture ? 7 : 9;
    const w = metrics
      ? row.wide
        ? metrics.wide
        : metrics.poster
      : Math.round((available - gap * (fit - 1)) / fit);
    const h = Math.round(w * (row.wide ? 9 / 16 : 1.5));
    const pad = row.ranked ? Math.round(w / 0.6) - w : 0;
    const step = w + gap + pad;
    const columns = metrics || row.ranked ? Math.max(1, Math.ceil((available + gap) / step)) : fit;
    const top = y;
    const label = metrics?.label ?? Math.round((picture ? 68 : 52) * scale);
    const caption = metrics?.caption ?? (picture ? 0 : Math.round(48 * scale));
    y += label + h + caption + (metrics?.after ?? Math.round((picture ? 42 : 54) * scale));
    return { top, label, w, h, pad, step, gap, caption, columns, shape };
  });
  const captionScale = Math.min(scale, (width - 2 * inset) / 720);
  const heroCaption = {
    left: inset,
    top: Math.round((picture ? 205 : 176) * scale),
    width: Math.round(720 * captionScale),
    height: Math.round(390 * captionScale),
  };
  return { search, inset, hero, overlap, heroCaption, shelves, height: y };
}
