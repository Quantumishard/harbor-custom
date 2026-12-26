import type { HomeRow } from "@/views/home/home-types";
import type { SourceRow } from "./custom-sources";

export type HomeRowCustomization = {
  order: string[];
  hidden: string[];
  renamed: Record<string, string>;
  numerals: string[];
  heroSource: string | null;
  customSources: SourceRow[];
  listRows?: string[];
  playButtonSquare?: boolean;
  secondaryMoreInfo?: boolean;
  cwTop?: boolean;
  addonNames?: boolean;
};

export function applyHomeRowCustomization(
  rows: HomeRow[],
  custom: HomeRowCustomization,
  includeHidden = false,
): HomeRow[] {
  const renamed = rows
    .filter((r) => includeHidden || !custom.hidden.includes(r.key))
    .map((r) => ({
      ...r,
      name: custom.renamed[r.key] ?? r.name,
    }));
  if (custom.order.length === 0) return renamed;
  const byKey = new Map(renamed.map((r) => [r.key, r]));
  const ordered: HomeRow[] = [];
  for (const k of custom.order) {
    const r = byKey.get(k);
    if (r) ordered.push(r);
  }
  const orderedKeys = new Set(custom.order);
  for (const r of renamed) {
    if (!orderedKeys.has(r.key)) ordered.push(r);
  }
  return ordered;
}

/** Rows on Home for a while lead a saved order that does not name them, for display only. */
export function leadWithUnplacedRows(
  custom: HomeRowCustomization,
  rows: HomeRow[],
): HomeRowCustomization {
  if (custom.order.length === 0) return custom;
  const unplaced = rows.map((row) => row.key).filter((key) => !custom.order.includes(key));
  return unplaced.length > 0 ? { ...custom, order: [...unplaced, ...custom.order] } : custom;
}

export function isRowHidden(custom: HomeRowCustomization, key: string): boolean {
  return custom.hidden.includes(key);
}

export function effectiveOrder(rows: HomeRow[], custom: HomeRowCustomization): string[] {
  const live = rows.map((r) => r.key);
  const liveSet = new Set(live);
  const out: string[] = [];
  for (const k of custom.order) {
    if (liveSet.has(k)) out.push(k);
  }
  const seen = new Set(out);
  for (const k of live) {
    if (!seen.has(k)) out.push(k);
  }
  return out;
}

export function moveRow(
  custom: HomeRowCustomization,
  rows: HomeRow[],
  key: string,
  delta: -1 | 1,
): HomeRowCustomization {
  const order = effectiveOrder(rows, custom);
  const idx = order.indexOf(key);
  if (idx < 0) return custom;
  const target = idx + delta;
  if (target < 0 || target >= order.length) return custom;
  const next = order.slice();
  [next[idx], next[target]] = [next[target], next[idx]];
  return { ...custom, order: next };
}

/** Moves a row as Home shows it; a leading row is saved only once a move reaches it. */
export function moveShownRow(
  saved: HomeRowCustomization,
  leadRows: HomeRow[],
  rows: HomeRow[],
  key: string,
  delta: -1 | 1,
): HomeRowCustomization {
  const shown = leadWithUnplacedRows(saved, leadRows);
  const moved = moveRow(shown, rows, key, delta);
  if (moved === shown) return saved;
  const neighbour = moved.order[moved.order.indexOf(key) - delta];
  const leading = shown.order.filter(
    (k) => !saved.order.includes(k) && k !== key && k !== neighbour,
  );
  return { ...saved, order: moved.order.filter((k) => !leading.includes(k)) };
}

/** Home's "Your Streaming" row. */
export const STREAMING_ROW = "streaming";
export const TOP10_ROW = "top10";
export const COLLECTIONS_ROW = "collections";
const PINNED_ROWS = [STREAMING_ROW, TOP10_ROW, COLLECTIONS_ROW];

/** Blocks with a spot of their own on Home until they are moved among the rows. */
export function isPinnedRow(key: string): boolean {
  return PINNED_ROWS.includes(key);
}

/** That spot is above all the rows; phones show "Your Streaming" below them. */
export type PinnedSpot = "above" | "below";

export function pinnedSpot(key: string, phone: boolean): PinnedSpot {
  return phone && key === STREAMING_ROW ? "below" : "above";
}

/** True while a block still in its own spot comes after this one there, for a move to pass. */
function passesPinned(key: string, spot: PinnedSpot, unmoved: string[]): boolean {
  const at = PINNED_ROWS.indexOf(key);
  return spot === "above" && unmoved.some((other) => PINNED_ROWS.indexOf(other) > at);
}

/** `unmoved` names the blocks shown in the spot above the rows. */
export function pinnedRowMoves(
  orderKeys: string[],
  key: string,
  spot: PinnedSpot,
  unmoved: string[],
) {
  const idx = orderKeys.indexOf(key);
  const last = orderKeys.length - 1;
  const passes = passesPinned(key, spot, unmoved);
  if (idx < 0) {
    const others = orderKeys.length > 0;
    return { up: spot === "below" && others, down: spot === "above" && (others || passes) };
  }
  return { up: idx > 0 || passes, down: idx < last };
}

/**
 * Moves a pinned block in or out of the rows, so that each press changes what Home
 * shows. Its own spot is not saved in the order.
 */
export function movePinnedRow(
  saved: HomeRowCustomization,
  leadRows: HomeRow[],
  rows: HomeRow[],
  key: string,
  delta: -1 | 1,
  spot: PinnedSpot,
  unmoved: string[],
): HomeRowCustomization {
  const shown = leadWithUnplacedRows(saved, leadRows);
  const order = effectiveOrder(rows, shown);
  if (!pinnedRowMoves(order, key, spot, unmoved)[delta < 0 ? "up" : "down"]) return saved;
  const idx = order.indexOf(key);
  const edge = passesPinned(key, spot, unmoved) ? 0 : 1;
  const home = spot === "above" ? delta < 0 && idx <= edge : delta > 0 && idx === order.length - 2;
  if (idx >= 0 && home) return { ...saved, order: saved.order.filter((k) => k !== key) };
  if (idx >= 0) return moveShownRow(saved, leadRows, rows, key, delta);
  // Rows that lead for a while stay out of the saved order.
  const leading = shown.order.filter((k) => !saved.order.includes(k));
  const at = spot === "above" ? edge : order.length - 1;
  const next = [...order.slice(0, at), key, ...order.slice(at)];
  return { ...saved, order: next.filter((k) => !leading.includes(k)) };
}

export function toggleRowHidden(custom: HomeRowCustomization, key: string): HomeRowCustomization {
  const has = custom.hidden.includes(key);
  return {
    ...custom,
    hidden: has ? custom.hidden.filter((k) => k !== key) : [...custom.hidden, key],
  };
}

export function renameRow(
  custom: HomeRowCustomization,
  key: string,
  label: string,
): HomeRowCustomization {
  const trimmed = label.trim();
  const renamed = { ...custom.renamed };
  if (!trimmed) {
    delete renamed[key];
  } else {
    renamed[key] = trimmed;
  }
  return { ...custom, renamed };
}

export function toggleRowNumerals(custom: HomeRowCustomization, key: string): HomeRowCustomization {
  const cur = custom.numerals ?? [];
  const has = cur.includes(key);
  return { ...custom, numerals: has ? cur.filter((k) => k !== key) : [...cur, key] };
}

export function toggleHeroSource(custom: HomeRowCustomization, key: string): HomeRowCustomization {
  return { ...custom, heroSource: custom.heroSource === key ? null : key };
}

export function togglePlayButtonSquare(custom: HomeRowCustomization): HomeRowCustomization {
  return { ...custom, playButtonSquare: !custom.playButtonSquare };
}

export function toggleSecondaryMoreInfo(custom: HomeRowCustomization): HomeRowCustomization {
  return { ...custom, secondaryMoreInfo: !custom.secondaryMoreInfo };
}

export function toggleCwTop(custom: HomeRowCustomization): HomeRowCustomization {
  return { ...custom, cwTop: !custom.cwTop };
}

export function toggleAddonNames(custom: HomeRowCustomization): HomeRowCustomization {
  return { ...custom, addonNames: !custom.addonNames };
}

/** The addon name to show beside a row's title, or null when there is nothing to add. */
export function homeRowAddonLabel(
  row: Pick<HomeRow, "addonName">,
  title: string,
  show: boolean,
): string | null {
  const name = row.addonName?.trim();
  if (!show || !name) return null;
  // "Trakt Trending" from the addon "Trakt" already says where it comes from.
  return title.toLowerCase().includes(name.toLowerCase()) ? null : name;
}

export function addListRow(custom: HomeRowCustomization, listId: string): HomeRowCustomization {
  const cur = custom.listRows ?? [];
  if (cur.includes(listId)) return custom;
  return { ...custom, listRows: [...cur, listId] };
}

export function removeListRow(custom: HomeRowCustomization, listId: string): HomeRowCustomization {
  const cur = custom.listRows ?? [];
  return { ...custom, listRows: cur.filter((id) => id !== listId) };
}

export function resetHomeRows(): HomeRowCustomization {
  return {
    order: [],
    hidden: [],
    renamed: {},
    numerals: [],
    heroSource: null,
    customSources: [],
    listRows: [],
    playButtonSquare: false,
    secondaryMoreInfo: false,
    cwTop: false,
    addonNames: false,
  };
}
