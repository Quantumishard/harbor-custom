import {
  CONTROL_META,
  CONTROL_STATES,
  DEFAULT_DEFAULT_CONFIG,
  DEFAULT_STREMIO_CONFIG,
  PANELS,
  PANEL_CORNERS,
  PANEL_META,
  type CustomIconMap,
  type PanelConfig,
  type PanelCorner,
  type PanelId,
  type PlayerChromeConfig,
  type PlayerControlConfig,
  type PlayerControlId,
  type ThemeId,
} from "./player-chrome";
import { t } from "@/lib/i18n";
import { setItemWithRecovery } from "@/lib/storage-recovery";
import { LOCAL_STORAGE_CHARS } from "@/lib/storage-quota";

export type LayoutProfile = {
  id: string;
  name: string;
  themeId: ThemeId;
  config: PlayerChromeConfig;
  createdAt: number;
  modifiedAt: number;
};

export type ProfileDb = {
  profiles: LayoutProfile[];
  active: Partial<Record<ThemeId, string>>;
};

export const PROFILE_DB_KEY = "harbor.player.chrome.profiles.v1";
const LEGACY_KEY_DEFAULT = "harbor.player.chrome.default.v1";
const LEGACY_KEY_STREMIO = "harbor.player.chrome.stremio.v1";

// A list that would leave under a tenth of the store for everything else is refused before trying.
const MAX_LIST_CHARS = Math.floor(LOCAL_STORAGE_CHARS * 0.9);

export type SaveResult = { ok: true } | { ok: false; error: string };

let migratedThisSession = false;
// Only the first try of the move may spend caches and frames; retries on later reads write plainly.
let legacyMoveTried = false;
// A failed move is retried on the next read, under the same id, so the active profile stays put.
const legacyIds: Partial<Record<ThemeId, string>> = {};
// Old keys whose layout so far lives only in the in-memory list. Every list read carries the moved
// profiles, so the first write that lands, the move's own or the user's next save, makes them safe
// to drop.
let pendingLegacyKeys: string[] = [];

function dropPendingLegacyKeys(): void {
  for (const key of pendingLegacyKeys) {
    try {
      localStorage.removeItem(key);
    } catch {}
  }
  pendingLegacyKeys = [];
}

function emptyDb(): ProfileDb {
  return { profiles: [], active: {} };
}

function isValidIconDataUrl(s: unknown): s is string {
  return typeof s === "string" && /^data:image\/(png|jpe?g|webp|gif|svg\+xml)(?:;[^,]*)?,/i.test(s);
}

function baselineFor(theme: ThemeId): PlayerChromeConfig {
  return theme === "stremio" ? DEFAULT_STREMIO_CONFIG : DEFAULT_DEFAULT_CONFIG;
}

function newId(): string {
  return `p_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 9)}`;
}

export function sanitizeConfig(input: unknown, theme: ThemeId): PlayerChromeConfig {
  const baseline = baselineFor(theme);
  if (!input || typeof input !== "object") return baseline;
  const partial = input as Partial<PlayerChromeConfig>;
  const incoming = (partial.controls ?? []).filter(
    (c): c is PlayerControlConfig => !!c && typeof c.id === "string" && c.id in CONTROL_META,
  );
  const present = new Set(incoming.map((c) => c.id));
  const merged: PlayerControlConfig[] = [...incoming];
  for (const base of baseline.controls) {
    if (!present.has(base.id)) merged.push(base);
  }
  const customIcons: CustomIconMap = {};
  if (partial.customIcons && typeof partial.customIcons === "object") {
    for (const [k, v] of Object.entries(partial.customIcons)) {
      if (!isValidIconDataUrl(v)) continue;
      const [controlId, state] = k.split(":");
      if (!controlId || !(controlId in CONTROL_META)) continue;
      if (state) {
        const validStates = CONTROL_STATES[controlId as PlayerControlId] ?? [];
        if (!validStates.includes(state)) continue;
      }
      customIcons[k] = v;
    }
  }
  const panels: Partial<Record<PanelId, PanelConfig>> = {};
  for (const pid of PANELS) {
    const stored = partial.panels?.[pid];
    const corner: PanelCorner =
      stored && PANEL_CORNERS.includes(stored.corner)
        ? stored.corner
        : PANEL_META[pid].defaultCorner;
    panels[pid] = { corner, hidden: !!stored?.hidden };
  }
  return {
    ...(partial.phoneLayout === true ? { phoneLayout: true } : {}),
    controls: merged,
    customIcons,
    panels,
    options: {
      volumeStyle: partial.options?.volumeStyle ?? baseline.options.volumeStyle,
      timeFormat: partial.options?.timeFormat ?? baseline.options.timeFormat,
    },
  };
}

// Older versions preserve extra fields on the database and profiles, but may edit or
// delete any profile. Shared pictures therefore live independently of their slots.
type StoredProfile = LayoutProfile & { iconRefs?: Record<string, IconRef> };
type IconRef = string | { profile: string; slot: string };
type StoredDb = ProfileDb & { icons?: Record<string, string> };

function packIcons(db: StoredDb): StoredDb {
  const previous = new Map(Object.entries(db.icons ?? {}).map(([id, url]) => [url, id]));
  const seen = new Set<string>();
  const shared = new Map<string, string>();
  for (const p of db.profiles) {
    for (const url of Object.values(p.config.customIcons ?? {})) {
      if (seen.has(url) && !shared.has(url)) shared.set(url, previous.get(url) ?? newId());
      seen.add(url);
    }
  }
  const icons = Object.fromEntries(Array.from(shared, ([url, id]) => [id, url]));
  const profiles = db.profiles.map((p): StoredProfile => {
    const inline: CustomIconMap = {};
    const iconRefs: Record<string, string> = {};
    for (const [slot, url] of Object.entries(p.config.customIcons ?? {})) {
      const id = shared.get(url);
      if (id) iconRefs[slot] = id;
      else inline[slot] = url;
    }
    if (Object.keys(iconRefs).length === 0) return p;
    return { ...p, config: { ...p.config, customIcons: inline }, iconRefs };
  });
  return { ...db, profiles, icons: shared.size ? icons : undefined };
}

/** Puts the icons that `iconRefs` point at back inline. An icon already inline for a slot wins. */
function unpackIcons(profiles: StoredProfile[], icons?: Record<string, string>): LayoutProfile[] {
  const byId = new Map(profiles.map((p) => [p.id, p]));
  return profiles.map(({ iconRefs, ...p }) => {
    if (!iconRefs || typeof iconRefs !== "object") return p;
    const resolved: Record<string, unknown> = {};
    for (const [slot, ref] of Object.entries(iconRefs)) {
      if (typeof ref === "string") {
        resolved[slot] = icons?.[ref];
        continue;
      }
      // Read the original owner/slot format until the next save.
      const owner = ref && typeof ref === "object" ? byId.get(ref.profile) : undefined;
      const url = owner?.config?.customIcons?.[ref.slot as keyof CustomIconMap];
      if (url !== undefined) resolved[slot] = url;
    }
    const config: Partial<PlayerChromeConfig> =
      p.config && typeof p.config === "object" ? p.config : {};
    const inline =
      config.customIcons && typeof config.customIcons === "object" ? config.customIcons : {};
    const customIcons = { ...resolved, ...inline };
    return { ...p, config: { ...config, customIcons } as PlayerChromeConfig };
  });
}

function readDbRaw(): ProfileDb {
  try {
    const raw = typeof localStorage !== "undefined" ? localStorage.getItem(PROFILE_DB_KEY) : null;
    if (!raw) return emptyDb();
    const parsed = JSON.parse(raw) as StoredDb;
    if (!parsed || !Array.isArray(parsed.profiles)) return emptyDb();
    const stored = parsed.profiles.filter(
      (p): p is StoredProfile => !!p && typeof p.id === "string" && typeof p.name === "string",
    );
    parsed.profiles = unpackIcons(stored, parsed.icons).map((p) => ({
      ...p,
      themeId: p.themeId === "stremio" ? "stremio" : "default",
      config: sanitizeConfig(p.config, p.themeId === "stremio" ? "stremio" : "default"),
    }));
    parsed.active = parsed.active ?? {};
    return parsed;
  } catch {
    return emptyDb();
  }
}

function setItemPlain(key: string, value: string): boolean {
  try {
    localStorage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}

function writeDb(db: ProfileDb, rescue = true): SaveResult {
  let json: string;
  try {
    json = JSON.stringify(packIcons(db));
  } catch {
    return { ok: false, error: t("Could not serialize profile (a value may be circular).") };
  }
  if (json.length > MAX_LIST_CHARS) {
    // Characters, which is about what the same text takes as a file.
    const mb = (json.length / 1024 / 1024).toFixed(2);
    return {
      ok: false,
      error: t(
        "Profile data is too large ({mb} MB). Remove unused custom icons or delete an old profile, then try again.",
        { mb },
      ),
    };
  }
  try {
    const stored = rescue
      ? setItemWithRecovery(PROFILE_DB_KEY, json)
      : setItemPlain(PROFILE_DB_KEY, json);
    if (stored) {
      dropPendingLegacyKeys();
      return { ok: true };
    }
    return {
      ok: false,
      error: t(
        "Your browser's storage is full. Remove custom icons or delete profiles to free up space, then try again.",
      ),
    };
  } catch (err) {
    return {
      ok: false,
      error:
        err instanceof Error
          ? t("Save failed: {error}", { error: err.message })
          : t("Save failed for an unknown reason."),
    };
  }
}

function migrateLegacyOnce(db: ProfileDb): ProfileDb {
  if (migratedThisSession) return db;
  migratedThisSession = true;
  const now = Date.now();
  const moved: string[] = [];
  for (const [legacyKey, themeId] of [
    [LEGACY_KEY_DEFAULT, "default" as const],
    [LEGACY_KEY_STREMIO, "stremio" as const],
  ] as const) {
    try {
      const raw = localStorage.getItem(legacyKey);
      if (!raw) continue;
      const id = (legacyIds[themeId] ??= newId());
      db.profiles.push({
        id,
        name: t("My layout"),
        themeId,
        config: sanitizeConfig(JSON.parse(raw), themeId),
        createdAt: now,
        modifiedAt: now,
      });
      db.active[themeId] = id;
      moved.push(legacyKey);
    } catch {}
  }
  if (moved.length === 0) return db;
  // The old key is the only copy until the list is stored, so it goes only after a write lands.
  pendingLegacyKeys = moved;
  const rescue = !legacyMoveTried;
  legacyMoveTried = true;
  if (!writeDb(db, rescue).ok) migratedThisSession = false;
  return db;
}

export function readProfileDb(): ProfileDb {
  return migrateLegacyOnce(readDbRaw());
}

export function listProfiles(theme: ThemeId): LayoutProfile[] {
  return readProfileDb().profiles.filter((p) => p.themeId === theme);
}

export function getActiveProfile(theme: ThemeId): LayoutProfile | null {
  const db = readProfileDb();
  const id = db.active[theme];
  if (!id) return null;
  return db.profiles.find((p) => p.id === id) ?? null;
}

export function setActiveProfile(theme: ThemeId, profileId: string): SaveResult {
  const db = readProfileDb();
  const exists = db.profiles.some((p) => p.id === profileId && p.themeId === theme);
  if (!exists) return { ok: false, error: t("Profile not found.") };
  db.active[theme] = profileId;
  return writeDb(db);
}

function dedupeProfileName(
  db: ProfileDb,
  theme: ThemeId,
  baseName: string,
  excludeId?: string,
): string {
  const trimmed = baseName.trim() || t("Untitled");
  const existing = new Set(
    db.profiles
      .filter((p) => p.themeId === theme && p.id !== excludeId)
      .map((p) => p.name.toLowerCase()),
  );
  if (!existing.has(trimmed.toLowerCase())) return trimmed;
  for (let i = 2; i < 1000; i++) {
    const candidate = `${trimmed} (${i})`;
    if (!existing.has(candidate.toLowerCase())) return candidate;
  }
  return `${trimmed} ${Date.now()}`;
}

export function createProfile(
  theme: ThemeId,
  name: string,
  config: PlayerChromeConfig,
): { ok: true; profile: LayoutProfile } | { ok: false; error: string } {
  const db = readProfileDb();
  const now = Date.now();
  const profile: LayoutProfile = {
    id: newId(),
    name: dedupeProfileName(db, theme, name),
    themeId: theme,
    config: sanitizeConfig(config, theme),
    createdAt: now,
    modifiedAt: now,
  };
  db.profiles.push(profile);
  db.active[theme] = profile.id;
  const res = writeDb(db);
  return res.ok ? { ok: true, profile } : res;
}

export function updateActiveProfileConfig(
  theme: ThemeId,
  config: PlayerChromeConfig,
): { ok: true; profile: LayoutProfile } | { ok: false; error: string } {
  const db = readProfileDb();
  const id = db.active[theme];
  const existing = id ? db.profiles.find((p) => p.id === id) : null;
  if (!existing) {
    return createProfile(theme, t("My layout"), config);
  }
  const prevConfig = existing.config;
  const prevModified = existing.modifiedAt;
  existing.config = sanitizeConfig(config, theme);
  existing.modifiedAt = Date.now();
  const res = writeDb(db);
  if (!res.ok) {
    existing.config = prevConfig;
    existing.modifiedAt = prevModified;
    return res;
  }
  return { ok: true, profile: existing };
}

export function renameProfile(profileId: string, newName: string): SaveResult {
  const db = readProfileDb();
  const p = db.profiles.find((x) => x.id === profileId);
  if (!p) return { ok: false, error: t("Profile not found.") };
  p.name = dedupeProfileName(db, p.themeId, newName, p.id);
  p.modifiedAt = Date.now();
  return writeDb(db);
}

export function deleteProfile(profileId: string): SaveResult {
  const db = readProfileDb();
  const idx = db.profiles.findIndex((p) => p.id === profileId);
  if (idx < 0) return { ok: false, error: t("Profile not found.") };
  const removed = db.profiles[idx];
  db.profiles.splice(idx, 1);
  if (db.active[removed.themeId] === profileId) {
    const next = db.profiles.find((p) => p.themeId === removed.themeId);
    if (next) db.active[removed.themeId] = next.id;
    else delete db.active[removed.themeId];
  }
  return writeDb(db);
}

export function exportProfileJson(profileId: string): string | null {
  const db = readProfileDb();
  const p = db.profiles.find((x) => x.id === profileId);
  if (!p) return null;
  return JSON.stringify(
    { harborProfileVersion: 1, name: p.name, themeId: p.themeId, config: p.config },
    null,
    2,
  );
}

export function importProfileJson(
  text: string,
): { ok: true; profile: LayoutProfile } | { ok: false; error: string } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { ok: false, error: t("Not valid JSON. The file may be corrupted.") };
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return { ok: false, error: t("File is not a Harbor layout profile.") };
  }
  const obj = parsed as Record<string, unknown>;
  if (obj.harborProfileVersion !== undefined && obj.harborProfileVersion !== 1) {
    return {
      ok: false,
      error: t("Unsupported profile version ({version}). Update Harbor or use an older profile.", {
        version: String(obj.harborProfileVersion),
      }),
    };
  }
  if (!obj.config || typeof obj.config !== "object") {
    return { ok: false, error: t("Profile file has no chrome config.") };
  }
  const theme: ThemeId = obj.themeId === "stremio" ? "stremio" : "default";
  const name = typeof obj.name === "string" && obj.name.trim() ? obj.name : t("Imported");
  const config = sanitizeConfig(obj.config, theme);
  return createProfile(theme, name, config);
}
