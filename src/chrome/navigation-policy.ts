export type NavigationCustomization = {
  order: string[];
  hidden: string[];
  renamed: Record<string, string>;
};

export type NavigationItem = {
  id: string;
  view: string;
  label: string;
  hideKey?: "anime" | "liveTv" | "manga" | "sports";
  parentalKey?: string;
  pinGated?: boolean;
};

export type NavigationPolicy = {
  kid: boolean;
  showPlaylistsTab: boolean;
  hideContent: Partial<Record<"anime" | "liveTv" | "manga" | "sports", boolean>>;
  locked: boolean;
  hiddenTabs: Record<string, boolean>;
};

export const PRIMARY_NAV_IDS = new Set([
  "home",
  "discover",
  "catalogs",
  "movies",
  "shows",
  "kids",
  "anime",
  "live",
  "sports",
  "vod",
]);

export const PHONE_BAR_IDS = ["home", "manga", "ebook", "music"];

/** The phone bar's sections, and the ones behind More. `order` comes from the More menu's Reorder. */
export function splitPhoneNavigation<T extends { item: { id: string } }>(
  entries: T[],
  order: string[],
): { bar: T[]; more: T[] } {
  const byId = new Map(entries.map((entry) => [entry.item.id, entry]));
  const named = [...new Set(order.length ? order : PHONE_BAR_IDS)];
  const first = named.flatMap((id) => (byId.has(id) ? [byId.get(id)!] : []));
  const rest = entries.filter((entry) => !named.includes(entry.item.id));
  if (!order.length) return { bar: first, more: rest };
  const all = first.concat(rest);
  return { bar: all.slice(0, PHONE_BAR_IDS.length), more: all.slice(PHONE_BAR_IDS.length) };
}

/** Moves one visible section a step. Sections that are switched off keep their saved place. */
export function movePhoneSection(
  shown: string[],
  order: string[],
  id: string,
  by: 1 | -1,
): string[] {
  const from = shown.indexOf(id);
  const to = from + by;
  if (from < 0 || to < 0 || to >= shown.length) return order;
  const next = [...shown];
  [next[from], next[to]] = [next[to], next[from]];
  const visible = new Set(shown);
  const queue = [...next];
  const saved = order.map((entry) => (visible.has(entry) ? queue.shift()! : entry));
  return [...new Set(saved.concat(queue))];
}

export function customizeNavigation<T extends NavigationItem>(
  items: T[],
  config: NavigationCustomization,
): T[] {
  const shown = items
    .filter((item) => !config.hidden.includes(item.id))
    .map((item) => (config.renamed[item.id] ? { ...item, label: config.renamed[item.id] } : item));
  if (!config.order.length) return shown;
  const byId = new Map(shown.map((item) => [item.id, item]));
  const ordered = config.order.flatMap((id) => (byId.has(id) ? [byId.get(id)!] : []));
  const inOrder = new Set(config.order);
  return ordered.concat(shown.filter((item) => !inOrder.has(item.id)));
}

export function visibleNavigation<T extends NavigationItem>(
  items: T[],
  policy: NavigationPolicy,
): T[] {
  return items.filter((item) => {
    if (policy.kid) return item.view === "kids";
    if (item.view === "kids") return false;
    if (item.view === "vod" && !policy.showPlaylistsTab) return false;
    if (item.hideKey && policy.hideContent[item.hideKey]) return false;
    if (policy.locked && item.parentalKey && policy.hiddenTabs[item.parentalKey]) return false;
    return true;
  });
}

export function resolveSidebarNavigation<T extends NavigationItem>(
  items: T[],
  config: NavigationCustomization,
  policy: NavigationPolicy,
) {
  const visible = visibleNavigation(customizeNavigation(items, config), policy);
  const grouped = visible
    .filter((item) => PRIMARY_NAV_IDS.has(item.id))
    .concat(visible.filter((item) => !PRIMARY_NAV_IDS.has(item.id)));
  return grouped.map((item) => ({
    item,
    primary: PRIMARY_NAV_IDS.has(item.id),
    gated: !!item.pinGated && policy.locked,
  }));
}

/** Custom chrome chooses shortcuts; access and explicit visibility still come from navigation policy. */
export function resolveContextNavigation<T extends NavigationItem>(
  items: T[],
  config: NavigationCustomization,
  policy: NavigationPolicy,
  chrome?: { items: readonly string[]; labels?: Record<string, string | undefined> },
) {
  const available = resolveSidebarNavigation(items, config, policy);
  if (!chrome) return available;
  const byId = new Map(available.map((entry) => [entry.item.id, entry]));
  const order = [...new Set([...chrome.items, ...available.map((entry) => entry.item.id)])];
  return order.flatMap((id) => {
    const entry = byId.get(id);
    if (!entry) return [];
    const label = chrome.labels?.[id]?.trim();
    return [{ ...entry, item: label ? { ...entry.item, label } : entry.item }];
  });
}
