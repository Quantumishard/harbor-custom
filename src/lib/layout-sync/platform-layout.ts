import {
  loadDetailCustomization,
  saveDetailCustomization,
  type DetailCustomization,
} from "@/lib/detail-customization";
import { loadPageRows, savePageRows, type PageRowCustomization } from "@/lib/page-rows";
import { notifyPlayerChromeChanged, type ThemeId } from "@/lib/player-chrome";
import {
  getActiveProfile,
  sanitizeConfig,
  updateActiveProfileConfig,
} from "@/lib/player-chrome-profiles";

/** Row layouts each platform keeps for itself, next to its settings. */
const PAGES = ["movies", "shows", "kids", "discover"] as const;
const PLAYER_THEMES: readonly ThemeId[] = ["default", "stremio"];

/** Layouts made for one kind of screen: a phone's player bar has no fullscreen button, for one. */
export function isPlatformBound(key: string): boolean {
  return key.startsWith("player.");
}

function same(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

/** Custom button pictures are large image files, so they stay on the device. */
function withoutIcons(config: unknown, theme: ThemeId): object {
  const { customIcons: _icons, ...rest } = sanitizeConfig(config, theme);
  return rest;
}

/** `received` is what the account last held, by the same keys. */
export function readPlatformLayout(
  received: Record<string, unknown> = {},
): Record<string, unknown> {
  const out: Record<string, unknown> = { detail: loadDetailCustomization() };
  for (const page of PAGES) out[`page.${page}`] = loadPageRows(page);
  for (const theme of PLAYER_THEMES) {
    const active = getActiveProfile(theme);
    if (!active) continue;
    const key = `player.${theme}`;
    const mine = withoutIcons(active.config, theme);
    // Another version may know other buttons. Sending an untouched layout back as it came keeps
    // the two versions from correcting each other forever.
    const untouched = key in received && same(withoutIcons(received[key], theme), mine);
    out[key] = untouched ? received[key] : mine;
  }
  return out;
}

function strings(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : [];
}

function applyPlayerLayout(theme: ThemeId, raw: object): void {
  const active = getActiveProfile(theme);
  const next = withoutIcons(raw, theme);
  if (active && same(withoutIcons(active.config, theme), next)) return;
  const config = sanitizeConfig({ ...next, customIcons: active?.config.customIcons ?? {} }, theme);
  if (updateActiveProfileConfig(theme, config).ok) notifyPlayerChromeChanged(theme);
}

export function applyPlatformLayout(layout: Record<string, unknown>): void {
  const current = readPlatformLayout();
  let changed = false;
  for (const [key, raw] of Object.entries(layout)) {
    if (!raw || typeof raw !== "object") continue;
    const player = PLAYER_THEMES.find((theme) => key === `player.${theme}`);
    if (player) {
      applyPlayerLayout(player, raw);
      continue;
    }
    if (!(key in current) || same(current[key], raw)) continue;
    const value = raw as Partial<PageRowCustomization>;
    const order = strings(value.order);
    const hidden = strings(value.hidden);
    if (key === "detail") {
      saveDetailCustomization({ order, hidden } satisfies DetailCustomization);
    } else {
      const renamed = Object.fromEntries(
        Object.entries(value.renamed ?? {}).filter(([, name]) => typeof name === "string"),
      );
      savePageRows(key.slice("page.".length), { order, hidden, renamed });
    }
    changed = true;
  }
  if (changed) window.dispatchEvent(new Event("harbor:page-layout-changed"));
}
