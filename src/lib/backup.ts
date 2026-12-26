import { downloadText } from "@/lib/download-text";
import { buildSyncBackup, type SyncBackup } from "@/lib/profile-sync/backup-payload";
import { loadBgImage, saveBgImage } from "@/lib/theme-storage";
import { backupCustomThemes, restoreCustomThemes } from "@/lib/custom-themes";
import { loadAllFontData, loadFontData, saveFontData } from "@/lib/font-storage";
import { readAllProfilesIdentity } from "@/lib/profiles";
import { activeProfileId } from "@/lib/active-profile-id";
import {
  DEVICE_PAIRING_KEY,
  flushSecrets,
  getAllSecrets,
  isMusicSignInKey,
  isSecretKey,
  readMusicSignIns,
  restoreMusicSignIns,
  secretKeyForProfile,
  setSecret,
  STREMIO_SESSION_SECRET_PREFIX,
  SYNC_BASE_KEYS_PREFIX,
} from "@/lib/secret-store";
import { isRebuildable, setItemWithRecovery } from "@/lib/storage-recovery";
import {
  DURABLE_STORE_OWN,
  durableRemoveItem,
  durableSnapshot,
  flushDurableStore,
  owedDurableKeys,
  readDurableItem,
} from "@/lib/durable-store";
import {
  isSettingsBackupBlob,
  isSettingsKey,
  posterServicesHere,
  withoutNewCode,
  restoreSettingsBackup,
  settingsCodeHere,
} from "@/lib/settings/backup-restore";
import { isSettingsSecretsKey, stripSecrets } from "@/lib/settings/secret-fields";
import { THEME_JS_CONSENT_KEY } from "@/lib/theme-js-consent";
import { URL_SECRET_PLACEHOLDER, hasUrlSecrets as urlHasSecrets } from "@/lib/iptv/url-credentials";
import { localLibraryReady, readLocalLibrary, restoreLocalLibrary } from "@/lib/local-library";

declare const __APP_VERSION__: string;

const FORMAT = "harbor-backup";
const VERSION = 1;
// Stored in IndexedDB. The key is from when they were in localStorage, so older versions of Harbor
// can restore them as well.
const THEMES_KEY = "harbor.custom-themes.v1";

export type BackupSectionKey =
  | "theme"
  | "homeLayout"
  | "settings"
  | "addons"
  | "profiles"
  | "sessions"
  | "watchlist"
  | "watchProgress"
  | "searchHistory"
  | "playerLayouts"
  | "feedDiscover"
  | "iptv"
  | "iptvCredentials"
  | "manga"
  | "miscState"
  | "other";

type BackupSection = {
  key: BackupSectionKey;
  /** English source strings; the UI passes them through t() for translation. */
  label: string;
  description: string;
  /** Flags the section in the UI (e.g. it contains login credentials). */
  warning?: boolean;
  patterns: string[];
};

/** How localStorage and secret keys map to user-facing export sections; the longest matching pattern wins. */
export const BACKUP_SECTIONS: readonly BackupSection[] = [
  {
    key: "theme",
    label: "Theme & backgrounds",
    description: "Your chosen theme, custom themes, uploaded fonts, and the background image.",
    patterns: ["harbor.theme", THEMES_KEY, "harbor.theme-client-id", "harbor.theme-unseen.v1"],
  },
  {
    key: "homeLayout",
    label: "Home layout",
    description: "Home and detail view layout, page rows, pinned catalogs, and scroll memory.",
    patterns: [
      "harbor.pageRows.",
      "harbor.pagecollrows.v1",
      "harbor.pinnedcatalogs.v1",
      "harbor.discover.libImported",
      "harbor.detailLayout",
      "harbor.library.tab",
      "harbor.scroll.v1",
    ],
  },
  {
    key: "settings",
    label: "Settings",
    description: "App settings and preferences, including parental controls.",
    patterns: ["harbor.settings", "harbor.settingsNew.v1", "harbor.parental"],
  },
  {
    key: "addons",
    label: "Addons",
    description: "Your installed addons, their order, and which ones are disabled.",
    // The address of an addon carries what somebody typed in for it, debrid keys as well.
    warning: true,
    patterns: [
      "harbor.installed-addons",
      "harbor.addons.",
      "harbor.catalogs.local.",
      "harbor.addon_origins.",
      "harbor.nuvio.addons.",
      "harbor.nuvio.manifest_cache.",
      "harbor.addonOrder",
      "harbor.addonOrderBackups",
      "harbor.sa.v1.",
    ],
  },
  {
    key: "profiles",
    label: "Profiles",
    description: "Your profiles, the active profile, and the profile picker.",
    patterns: ["harbor.profiles.v1", "harbor.profile.lastSelectAt", "harbor.pickerShown"],
  },
  {
    key: "sessions",
    label: "Service sign-ins",
    description:
      "Your logins for Harbor, Nuvio, trackers, music and media servers, and your API and debrid keys.",
    warning: true,
    // What the secret store keeps belongs here as well, see sectionOf.
    patterns: [
      // Older versions left one behind, and older files still have it.
      "harbor.letterboxd.session.v1",
      "harbor.spotify.",
      "harbor.subsonic.",
      "harbor.theme-session",
      // With what is in there an uploaded theme or bundle can be changed and deleted.
      "harbor.theme-uploads.v1",
      "harbor.bundle-uploads.v1",
      "harbor.nuvio.state",
      "harbor.nuvio.pin_cache.",
      "harbor.mal.authorization.v1",
      "harbor.lan.trust.v1",
      "harbor.lan.hosttrust.v1",
      "harbor.remote.key.v1",
      "harbor.tvdb.token.v1",
      "harbor.ebook.google-books-key",
      "harbor.manga.suwayomi.servers.v1",
    ],
  },
  {
    key: "watchlist",
    label: "Watchlist & favorites",
    description: "Your watchlist, local library, custom lists, collections, and favorites.",
    patterns: [
      "harbor.watchlist.",
      "harbor.localwatchlist.",
      "harbor.localcw.",
      "harbor.favorites.",
      "harbor.charfavorites.",
      "harbor.library.local.v1",
      "harbor.library.local.removed.v1",
      "harbor.customlists",
      "harbor.collections",
    ],
  },
  {
    key: "watchProgress",
    label: "Watch progress & history",
    description: "Resume positions, watched flags, playback history, and manual watch marks.",
    patterns: [
      "harbor.resume",
      "harbor.watchedFlag.v1",
      "harbor.watchedby.v1",
      "harbor.watchevents.v1",
      "harbor.moviewatched.v1",
      "harbor.manualwatched",
      "harbor.manualunwatched",
      "harbor.hiddenepisodes.v1",
      "harbor.lastseason.v1",
      "harbor.playback-history.v1",
    ],
  },
  {
    key: "searchHistory",
    label: "Search history",
    description: "Your recent search queries.",
    patterns: ["harbor.search.recent"],
  },
  {
    key: "playerLayouts",
    label: "Player layouts & prefs",
    description: "Player UI layout, volume, subtitle presets, and player preferences.",
    patterns: ["harbor.player.", "harbor.sub.presets.v1"],
  },
  {
    key: "iptv",
    label: "Live TV",
    description: "M3U URLs, favorites, the EPG guide style, and stats.",
    patterns: ["harbor.iptv.", "harbor.guide.style"],
  },
  {
    key: "iptvCredentials",
    label: "Xtream credentials",
    description: "Usernames and passwords for Xtream playlists.",
    warning: true,
    patterns: ["harbor.iptv.credentials.v1"],
  },
  {
    key: "feedDiscover",
    label: "Feed & Discover",
    description: "Feed preferences and Discover row state.",
    patterns: ["harbor.feed", "harbor.discover."],
  },
  {
    key: "manga",
    label: "Manga",
    description: "Manga library, reading progress, favorites, bookmarks, and reader prefs.",
    patterns: ["harbor.manga.", "harbor.mangaread.", "harbor.mangafav.", "harbor.mangabookmarks."],
  },
  {
    key: "miscState",
    label: "Onboarding & interface state",
    description:
      "Onboarding flags, dismissed tips, reminders, the discovery queue, and watch party name.",
    patterns: [
      "harbor.onboarding",
      "harbor.hero-muted.v1",
      "harbor.hero-known-audio.v1",
      "harbor.surprise.recent.v1",
      "harbor.voyage.v1",
      "harbor.reminders.",
      "harbor.auto-download.v1",
      "harbor.queue.",
      "harbor.custom-hover.v1",
      "harbor.awardpacks.v1",
      "harbor.cw.dismissed",
      "harbor.advisory.ignored",
      "harbor.calendar.filtersOpen",
      "harbor.multiview.",
      "harbor.memoryHud.open",
      "harbor.webhook.lastTick",
      "harbor.relayBannerDismissed",
      "harbor.presence.status",
      "harbor.kids.learn.v1",
      "harbor.curfew.",
      "harbor.avatar-synced.",
      "harbor.libraryNameRepair.v1.",
      "harbor.together.name",
      "harbor.together.followHostExit",
    ],
  },
  {
    key: "other",
    label: "Cached lookups & misc",
    description: "Recomputable caches like IMDb/TMDB ID maps and award data, plus small UI flags.",
    patterns: [],
  },
];

export const ALL_SECTION_KEYS: readonly BackupSectionKey[] = BACKUP_SECTIONS.map((s) => s.key);

export function isSectionKey(value: unknown): value is BackupSectionKey {
  return typeof value === "string" && (ALL_SECTION_KEYS as readonly string[]).includes(value);
}

/** The section a localStorage or secret key belongs to; "other" is the catch-all. */
export function sectionOf(key: string): BackupSectionKey {
  let best: BackupSectionKey = "other";
  let bestLength = 0;
  for (const section of BACKUP_SECTIONS) {
    for (const p of section.patterns) {
      if (p.length > bestLength && key.startsWith(p)) {
        best = section.key;
        bestLength = p.length;
      }
    }
  }
  // A new sign-in must not end up in a section without the warning because nobody listed it.
  return best !== "iptvCredentials" && isSecretKey(key) ? "sessions" : best;
}

export function backupSectionLabel(key: BackupSectionKey): string {
  return BACKUP_SECTIONS.find((s) => s.key === key)?.label ?? "Cached lookups & misc";
}

export function backupSectionDescription(key: BackupSectionKey): string {
  return BACKUP_SECTIONS.find((s) => s.key === key)?.description ?? "";
}

export type Backup = {
  format: string;
  version: number;
  app: string;
  exportedAt: string;
  data: Record<string, string>;
  /** Which sections this backup contains. Absent on legacy files (= everything). */
  sections?: BackupSectionKey[];
  bgImages?: Record<string, string>;
  /** Uploaded fonts by id: all with the themes, else those that the settings name. */
  fonts?: Record<string, string>;
  /** @deprecated legacy single-image field from before per-profile backgrounds; still read on restore */
  bgImage?: string | null;
  /**
   * A resolved snapshot of everything account sync owns, so the server side never
   * becomes the only copy of a household's customisation. That is the standing wound on
   * the :8799 community sync service and it must not repeat here with higher stakes.
   */
  sync?: SyncBackup;
};

function isPortable(key: string): boolean {
  if (!key.startsWith("harbor.")) return false;
  // Never transfer the obsolete account session, even in the catch-all section.
  if (key === "harbor.letterboxd.session.v1") return false;
  // Without it, what the restore takes away would come back from user-data.json.
  if (key.startsWith(DURABLE_STORE_OWN)) return false;
  // Update enrollment and staged-install state belong to this installation.
  if (key.startsWith("harbor.update.")) return false;
  if (key === DEVICE_PAIRING_KEY || key.startsWith(`${DEVICE_PAIRING_KEY}.`)) return false;
  if (key === "harbor.auth" || key.startsWith("harbor.auth.")) return false;
  if (key.startsWith(`${STREMIO_SESSION_SECRET_PREFIX}.`)) return false;
  // Two Nuvio profiles that are changing places, with their PINs: only this device can finish that.
  if (key.startsWith("harbor.nuvio.exchange.")) return false;
  // What the Stremio account did not know yet. After a restore it would undo there what was marked since.
  if (key.startsWith("harbor.manualwatched.unsent.")) return false;
  // Changes that wait for the Stremio account, each with its sign-in.
  if (key.startsWith("harbor.stremio.write-queue.")) return false;
  // Whoever wrote the file cannot allow a script on this PC.
  if (key === THEME_JS_CONSENT_KEY) return false;
  if (key.startsWith(`${SYNC_BASE_KEYS_PREFIX}.`)) return false;
  if (key === "harbor.together.clientId") return false;
  // A link back to a watch party on this device, not something to restore elsewhere.
  if (key === "harbor.together.lastRoom") return false;
  // The launch animation's switch and its hints describe this device (src/lib/boot-splash/).
  if (key === "harbor.launch-animation.v1" || key === "harbor.boot-hints.v1") return false;
  return true;
}

const isSecretUrl = (v: unknown) =>
  typeof v === "string" && (urlHasSecrets(v) || v.includes(URL_SECRET_PLACEHOLDER));

type Stored = Record<string, unknown>;

/** A whole address with a login in it. Subsonic and Plex have their own names for theirs. */
const isLoginUrl = (text: string) =>
  /^[a-z][a-z0-9+.-]*:\/\/\S+$/i.test(text) &&
  (isSecretUrl(text) || /\/rest\/[^?]*\?(?:.*&)?u=/i.test(text) || /[?&]x-plex-token=/i.test(text));

/** RPDB has the key in the path. The poster that Harbor shows without RPDB takes its place. */
const RPDB = /^https?:\/\/api\.ratingposterdb\.com\/[^/]+\/[a-z]+\/([a-z]+)[^/]*\/(tt\d+)?/i;

function withoutLoginUrls(value: unknown): unknown {
  if (typeof value === "string") {
    const [rated, kind, imdb] = RPDB.exec(value) ?? [];
    if (rated && kind === "poster" && imdb)
      return `https://images.metahub.space/poster/medium/${imdb}/img`;
    return rated || isLoginUrl(value) ? "" : value;
  }
  if (Array.isArray(value)) return value.map(withoutLoginUrls);
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(
    Object.entries(value)
      .filter(([key]) => !isLoginUrl(key))
      .map(([key, inner]) => [key, withoutLoginUrls(inner)]),
  );
}

/** Changes the stored list or set; what cannot be read goes, as nobody knows what is in it. */
function rewrite(data: Record<string, string>, key: string, change: (value: never) => unknown) {
  if (data[key] == null) return;
  try {
    const next = change(JSON.parse(data[key]) as never);
    data[key] = JSON.stringify(next);
  } catch {
    delete data[key];
  }
}

/** Whether each part of the address is a placeholder or one of the usual words, so none is a key. */
function isOpenPosterService(address: unknown): boolean {
  if (!address) return true;
  const [, path, query = ""] =
    /^(?:https?:\/\/)?[^/?#@]+([^?#]*)(?:\?([^#]*))?$/i.exec(String(address)) ?? [];
  const usual =
    /^(?:poster|backdrop|image|img|imdb|tmdb|tvdb|movie|tv|series|api|v\d)?s?(?:\.\w{3,4})?$/i;
  const values = query.split("&").map((pair) => pair.slice(pair.indexOf("=") + 1));
  return (
    path != null &&
    [...path.split("/"), ...values].every((part) => usual.test(part.replace(/\{\w+\}/g, "")))
  );
}

/** Takes the sign-ins out of what is not one itself, for a file without the sign-ins. */
function leaveSignInsOut(data: Record<string, string>, chosen: Set<BackupSectionKey>): void {
  for (const key of Object.keys(data)) {
    if (!isSettingsKey(key)) continue;
    rewrite(data, key, (blob: Stored) => {
      if (!blob || typeof blob !== "object") return blob;
      const { posterBaseUrl, ...rest } = blob;
      return stripSecrets(isOpenPosterService(posterBaseUrl) ? blob : rest, true);
    });
  }
  const openHeader =
    /^(?:accept(?:-.*)?|content-type|origin|referer|user-agent|x-requested-with)$/i;
  const openOnly = (sources: Stored[]) =>
    sources.filter(
      (source) =>
        !Object.values(source).some(isSecretUrl) &&
        Object.keys((source.config as Stored | undefined)?.headers ?? {}).every((name) =>
          openHeader.test(name),
        ),
    );
  rewrite(data, "harbor.manga.sources.v1", openOnly);
  rewrite(data, "harbor.ebook.sources.v1", openOnly);
  rewrite(data, "harbor.novel.sources.v1", openOnly);
  // Where a finished download came from is no longer needed, and the address may be a paid one.
  rewrite(data, "harbor.downloads.v1", (items: Stored[]) =>
    items.map((item) => ({ ...item, url: "" })),
  );
  rewrite(data, "harbor.sports.sources.v1", (kept: Stored) => ({ ...kept, streams: {} }));
  // Covers of music, caches and what else keeps an address as it got it.
  for (const [key, text] of Object.entries(data)) {
    const section = sectionOf(key);
    const warned = BACKUP_SECTIONS.find((one) => one.key === section)?.warning;
    if (warned || (section === "iptv" && chosen.has("iptvCredentials"))) continue;
    if (isLoginUrl(text)) delete data[key];
    else if (text.includes("://") && /^\s*[[{]/.test(text)) rewrite(data, key, withoutLoginUrls);
  }
}

/** Whether the address of an add-on says more than where it is. */
function isConfigured(base: unknown): boolean {
  try {
    const { pathname, search } = new URL(String(base));
    return pathname !== "/" || search !== "";
  } catch {
    return true;
  }
}

/** Rejects when a part does not answer, or leaves it out with `whatAnswers`. */
export async function buildBackup(
  selected?: BackupSectionKey[],
  { whatAnswers = false } = {},
): Promise<Backup> {
  const part = async <T>(read: () => Promise<T>): Promise<T | undefined> => {
    try {
      return await read();
    } catch (error) {
      if (!whatAnswers) throw error;
      console.warn("[backup] a part did not answer and is left out", error);
      return undefined;
    }
  };
  const sectionSet = selected && selected.length > 0 ? new Set<BackupSectionKey>(selected) : null;
  const whole = !sectionSet || ALL_SECTION_KEYS.every((key) => sectionSet.has(key));
  const data: Record<string, string> = {};
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (!key || !isPortable(key) || isMusicSignInKey(key)) continue;
    if (sectionSet && !sectionSet.has(sectionOf(key))) continue;
    const value = localStorage.getItem(key);
    if (value != null) data[key] = value;
  }
  for (const [key, value] of Object.entries(durableSnapshot())) {
    if (!isPortable(key) || (sectionSet && !sectionSet.has(sectionOf(key)))) continue;
    data[key] = value;
  }
  for (const [key, value] of Object.entries(getAllSecrets())) {
    if (!isPortable(key) || isMusicSignInKey(key)) continue;
    if (sectionSet && !sectionSet.has(sectionOf(key))) continue;
    if (data[key] == null) data[key] = value;
  }
  if (!sectionSet || sectionSet.has("sessions")) Object.assign(data, await part(readMusicSignIns));
  if (!sectionSet || sectionSet.has("watchlist")) {
    const library = await part(async () => {
      await localLibraryReady();
      return JSON.stringify(readLocalLibrary());
    });
    // What the browser storage holds under this name is a part of it at best.
    if (library === undefined) delete data["harbor.library.local.v1"];
    else data["harbor.library.local.v1"] = library;
  }
  normalizeMangaHistory(data);
  // Without the credentials section, playlists that need a login (Xtream or a redacted typed URL) are left out entirely.
  if (sectionSet?.has("iptv") && !sectionSet.has("iptvCredentials")) {
    const raw = data["harbor.iptv.playlists.v1"];
    if (raw != null) {
      try {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          const needsLogin = (p: { kind?: string; url?: unknown; epgUrl?: unknown }) =>
            p?.kind === "xtream" || isSecretUrl(p?.url) || isSecretUrl(p?.epgUrl);
          const filtered = parsed.filter(
            (p: { kind?: string; url?: unknown; epgUrl?: unknown }) => !needsLogin(p),
          );
          if (filtered.length === 0) {
            delete data["harbor.iptv.playlists.v1"];
          } else {
            data["harbor.iptv.playlists.v1"] = JSON.stringify(filtered);
          }
        }
      } catch {
        /* leave malformed playlists data untouched */
      }
    }
    let open: Stored[] = [];
    try {
      open = JSON.parse(data["harbor.iptv.playlists.v1"] ?? "[]");
    } catch {
      /* then none counts as open */
    }
    // The address of a channel has the login of its playlist in it. Harbor fills an empty one in
    // again as soon as it has read the playlist.
    rewrite(data, "harbor.iptv.favorites.v2", (favorites: Stored[]) =>
      favorites.map((channel) =>
        open.some(({ id }) => id === channel.sourceId) && !isSecretUrl(channel.url)
          ? channel
          : { ...channel, url: "" },
      ),
    );
    rewrite(data, "harbor.iptv.stats.v1", (stats: Record<string, Stored>) =>
      Object.fromEntries(
        Object.entries(stats).map(([id, stat]) => [
          id,
          open.some((list) => list.id === stat.sourceId) ? stat : { ...stat, url: "" },
        ]),
      ),
    );
  }
  if (sectionSet && !sectionSet.has("sessions")) leaveSignInsOut(data, sectionSet);
  if (sectionSet && !(sectionSet.has("addons") && sectionSet.has("sessions"))) {
    // A subtitle from an addon keeps the address of the addon, with what was typed in for it.
    rewrite(data, "harbor.subtitle.memory.v1", (kept: Record<string, Stored>) =>
      Object.fromEntries(
        Object.entries(kept).map(([key, one]) => [
          key,
          /^https?:/i.test(String(one.source)) ? { ...one, source: "" } : one,
        ]),
      ),
    );
  }
  if (sectionSet && !sectionSet.has("addons")) {
    rewrite(data, "harbor.pinnedcatalogs.v1", (pins: { source: string; params?: Stored }[]) =>
      pins.filter(({ source, params }) => source !== "catalog" || !isConfigured(params?.base)),
    );
  }
  const bgImages: Record<string, string> = {};
  let fonts: Record<string, string> = {};
  if (!sectionSet || sectionSet.has("theme")) {
    const themes = await part(backupCustomThemes);
    if (themes !== undefined) data[THEMES_KEY] = themes;
    fonts = (await part(loadAllFontData)) ?? {};
    for (const { id } of readAllProfilesIdentity()) {
      const image = await part(() => loadBgImage(id));
      if (image) bgImages[id] = image;
    }
  } else if (sectionSet.has("settings")) {
    // The settings list the uploaded fonts by their id. Without the files, what they name is not there.
    fonts = (await part(loadAllFontData)) ?? {};
    const texts = Object.values(data);
    const named = (id: string) => texts.some((text) => text.includes(id));
    fonts = Object.fromEntries(Object.entries(fonts).filter(([id]) => named(id)));
  }
  return {
    format: FORMAT,
    version: VERSION,
    app: typeof __APP_VERSION__ === "string" ? __APP_VERSION__ : "dev",
    exportedAt: new Date().toISOString(),
    data,
    // Names every profile with its settings, which nobody expects in a file with one part.
    ...(whole ? { sync: buildSyncBackup() } : {}),
    sections: sectionSet
      ? (ALL_SECTION_KEYS.filter((k) => sectionSet.has(k)) as BackupSectionKey[])
      : [...ALL_SECTION_KEYS],
    ...(Object.keys(bgImages).length > 0 ? { bgImages } : {}),
    ...(Object.keys(fonts).length > 0 ? { fonts } : {}),
  };
}

/** The native side takes no larger one (`handoff_save_backup`). */
const SAFETY_COPY_MAX_BYTES = 100 * 1024 * 1024;

/**
 * The copy that Harbor keeps before it changes to another version. It must not be the reason that
 * somebody cannot update, so it goes without what does not answer or does not fit: the largest
 * fonts first, then pictures, then the themes.
 */
export async function buildSafetyCopy(most = SAFETY_COPY_MAX_BYTES): Promise<string> {
  const backup = await buildBackup(undefined, { whatAnswers: true });
  const text = JSON.stringify(backup);
  let over = new Blob([text]).size - most;
  if (over <= 0) return text;
  const { fonts = {}, bgImages = {}, data } = backup;
  const bySize = (from: Record<string, string>) =>
    Object.keys(from)
      .sort((a, b) => from[b].length - from[a].length)
      .map((key) => [from, key] as const);
  for (const [from, key] of [...bySize(fonts), ...bySize(bgImages), [data, THEMES_KEY] as const]) {
    if (over <= 0) break;
    over -= from[key]?.length ?? 0;
    delete from[key];
  }
  return JSON.stringify(backup);
}

export async function downloadBackup(selected?: BackupSectionKey[]): Promise<boolean> {
  const backup = await buildBackup(selected);
  const text = JSON.stringify(backup, null, 2);
  const stamp = new Date().toISOString().slice(0, 10);
  return downloadText(`harbor-backup-${stamp}.harbx`, text, ["harbx"], "Harbor backup");
}

/**
 * Opens the native picker and returns the backup file's text, or null when the
 * user cancels. The web `<input type="file">` builds its filter from known MIME
 * types, which hides `.harbx` files in the Linux file chooser, so restoring must
 * use the native dialog with an extension filter.
 */
export async function pickBackupFile(): Promise<string | null> {
  const { open } = await import("@tauri-apps/plugin-dialog");
  const path = await open({
    multiple: false,
    directory: false,
    filters: [{ name: "Harbor backup", extensions: ["harbx", "json"] }],
  });
  if (typeof path !== "string") return null;
  const { readTextFile } = await import("@tauri-apps/plugin-fs");
  return readTextFile(path);
}

export type BackupValidationError =
  | "That file is not valid JSON."
  | "Unrecognized file."
  | "This is not a Harbor backup file."
  | "This backup has no data in it."
  | "This backup contained nothing restorable.";

export type ParsedBackup =
  | { ok: true; backup: Backup }
  | { ok: false; error: BackupValidationError };

export function parseBackup(text: string): ParsedBackup {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return { ok: false, error: "That file is not valid JSON." };
  }
  if (!json || typeof json !== "object") {
    return { ok: false, error: "Unrecognized file." };
  }
  const b = json as Partial<Backup>;
  if (b.format !== FORMAT) {
    return { ok: false, error: "This is not a Harbor backup file." };
  }
  if (!b.data || typeof b.data !== "object") {
    return { ok: false, error: "This backup has no data in it." };
  }
  const data: Record<string, string> = {};
  for (const [k, v] of Object.entries(b.data)) {
    if (typeof v === "string" && isPortable(k)) data[k] = v;
  }
  if (Object.keys(data).length === 0) {
    return { ok: false, error: "This backup contained nothing restorable." };
  }
  const sections = Array.isArray(b.sections)
    ? (b.sections.filter(isSectionKey) as BackupSectionKey[])
    : undefined;
  const texts = (value: unknown): Record<string, string> =>
    Object.fromEntries(
      Object.entries(value && typeof value === "object" ? value : {}).filter(
        ([, text]) => typeof text === "string",
      ),
    );
  const bgImages = texts(b.bgImages);
  const fonts = texts(b.fonts);
  return {
    ok: true,
    backup: {
      format: FORMAT,
      version: typeof b.version === "number" ? b.version : VERSION,
      app: typeof b.app === "string" ? b.app : "unknown",
      exportedAt: typeof b.exportedAt === "string" ? b.exportedAt : "",
      data,
      ...(sections && sections.length > 0 ? { sections } : {}),
      ...(Object.keys(bgImages).length > 0 ? { bgImages } : {}),
      ...(Object.keys(fonts).length > 0 ? { fonts } : {}),
      ...(typeof b.bgImage === "string" || b.bgImage === null ? { bgImage: b.bgImage } : {}),
    },
  };
}

export function backupKeyCount(backup: Backup): number {
  return Object.keys(backup.data).length;
}

/**
 * Sections this backup actually restores. Legacy files without a sections
 * field restore everything, which keeps old backups working unchanged.
 */
export function backupSections(backup: Backup): BackupSectionKey[] {
  return backup.sections && backup.sections.length > 0 ? backup.sections : [...ALL_SECTION_KEYS];
}

/**
 * Final-segment shape of a stored profile id: the fallback "default", or a
 * generated id like "p_mqxx2agk_ez1zro" (see createProfile in profiles.tsx).
 */
const PROFILE_ID_RE = /^(?:default|p_[a-z0-9]+_[a-z0-9]+)$/;
const PROFILES_STATE_KEY = "harbor.profiles.v1";

// Backups use the original portable history format, not internal bucket keys.
// Flatten before retargeting, including backups produced by earlier builds.
const MANGA_HISTORY_BASE =
  /^harbor\.mangaread\.(?:chapters\.)?v1\.(?:default|p_[a-z0-9]+_[a-z0-9]+)$/;
const MANGA_HISTORY_BUCKET =
  /^(harbor\.mangaread\.(?:chapters\.)?v1\.(?:default|p_[a-z0-9]+_[a-z0-9]+))\.bucket\.([0-9]+)$/;
function normalizeMangaHistory(data: Record<string, string>): void {
  for (const [base, value] of Object.entries(data)) {
    if (!MANGA_HISTORY_BASE.test(base) || value !== '{"sharded":1}') continue;
    const read = base.startsWith("harbor.mangaread.chapters.");
    const progress: unknown[] = [];
    const chapters: Record<string, unknown> = Object.create(null);
    for (let i = 0; i < 32; i++) {
      const raw = data[`${base}.bucket.${i}`];
      // Do not replace a destination history with an incomplete backup.
      if (raw == null) throw new Error(`Incomplete manga history backup: ${base}`);
      const shard: unknown = JSON.parse(raw);
      if (read) {
        if (!shard || typeof shard !== "object" || Array.isArray(shard))
          throw new Error(`Invalid manga history bucket: ${base}`);
        Object.assign(chapters, shard);
      } else {
        if (!Array.isArray(shard)) throw new Error(`Invalid manga progress bucket: ${base}`);
        for (const entry of shard) progress.push(entry);
      }
    }
    // The legacy array is ordered by most recent reading activity.
    progress.sort((a, b) => {
      const updatedAt = (entry: unknown) =>
        Number((entry as { updatedAt?: number } | null)?.updatedAt) || 0;
      return updatedAt(b) - updatedAt(a);
    });
    data[base] = JSON.stringify(read ? chapters : progress);
  }
  // Ignore obsolete or interrupted migration shards when the base is legacy.
  for (const key of Object.keys(data)) if (MANGA_HISTORY_BUCKET.test(key)) delete data[key];
}

function profileSuffixOf(key: string): string | null {
  const dot = key.lastIndexOf(".");
  if (dot < 0) return null;
  const id = key.slice(dot + 1);
  return PROFILE_ID_RE.test(id) ? id : null;
}

/** The people of this PC. While Nuvio is in use, `readAllProfilesIdentity` names those of Nuvio. */
function profilesHere(): Set<string> {
  try {
    const { profiles = [] } = JSON.parse(readDurableItem(PROFILES_STATE_KEY) ?? "{}");
    return new Set(profiles.map(({ id }: { id: string }) => id));
  } catch {
    return new Set();
  }
}

/**
 * Rewrites per-profile entries so a backup taken elsewhere lands where this
 * build reads it. Most domains are read back with the active profile id
 * appended, so foreign ids are swapped for it, unless the backup has an entry
 * of the active profile itself; when several source profiles collapse onto one
 * target key, the entry with more data wins instead of whichever came last in
 * key order. Profiles that are on this PC get their own entries back.
 * Legacy watchlists used a bare global key, while current builds store them
 * per profile. A scoped restore maps either shape onto the active profile;
 * full backups retain their original profile layout.
 */
const BARE_BASES = new Set(["harbor.watchlist.v1", "harbor.watchlist.aggregate.v1"]);

function retargetProfileKeys(data: Record<string, string>): Record<string, string> {
  const target = activeProfileId();
  const profilesIncluded = data[PROFILES_STATE_KEY] != null;
  const here = profilesHere();
  const out: Record<string, string> = {};
  const setMerged = (key: string, value: string) => {
    const prev = out[key];
    out[key] = prev != null && prev.length >= value.length ? prev : value;
  };
  for (const [key, value] of Object.entries(data)) {
    const from = profileSuffixOf(key);
    if (!from) {
      if (!profilesIncluded && BARE_BASES.has(key)) {
        setMerged(`${key}.${target}`, value);
      } else {
        out[key] = value;
      }
      continue;
    }
    const base = key.slice(0, key.length - from.length - 1);
    if (profilesIncluded || here.has(from)) {
      out[key] = value;
      continue;
    }
    if (data[`${base}.${target}`] == null) setMerged(`${base}.${target}`, value);
  }
  return out;
}

/** Writes the entries and returns the keys the storage refused; those keep what they had. */
function writeEntries(entries: Array<[string, string]>): string[] {
  let waiting = entries;
  while (waiting.length > 0) {
    const refused = waiting.filter(([key, value]) => {
      try {
        return !setItemWithRecovery(key, value);
      } catch (e) {
        console.warn(`[backup] failed to restore "${key}"`, e);
        return true;
      }
    });
    // Each one replaces its old value in place, so the next round may have more room.
    if (refused.length === waiting.length) break;
    waiting = refused;
  }
  return waiting.map(([key]) => key);
}

/** Rejects when something of the backup could not be restored, after restoring the rest. Scripts and
 *  HTML among the settings come along only `withCode`, unless this PC has them already. */
export async function applyBackup(backup: Backup, { withCode = false } = {}): Promise<void> {
  // Now, as an older file clears the settings before it brings its own.
  const codeHere = withCode ? undefined : settingsCodeHere();
  const postersHere = posterServicesHere();
  const portable = Object.fromEntries(
    Object.entries(backup.data).filter(([key]) => !isSettingsBackupBlob(key)),
  );
  normalizeMangaHistory(portable);
  const data = retargetProfileKeys(portable);
  const localLibrary = data["harbor.library.local.v1"];
  if (localLibrary != null) {
    restoreLocalLibrary(localLibrary);
    delete data["harbor.library.local.v1"];
  }
  const customThemes = data[THEMES_KEY];
  delete data[THEMES_KEY];

  // Whole-domain wiping is reserved for legacy full backups (no sections
  // field): there, "restore everything" must also clear items the source
  // install had deleted. Sectioned files replace only the exact entries they
  // carry and never touch anything else, matching the restore dialog's promise.
  let wipeSections: Set<BackupSectionKey> | null = null;
  if (backup.sections == null || backup.sections.length === 0) {
    const filled = new Set<BackupSectionKey>();
    for (const key of Object.keys(backup.data)) {
      if (!isPortable(key)) continue;
      filled.add(sectionOf(key));
    }
    wipeSections = new Set<BackupSectionKey>(
      [...ALL_SECTION_KEYS].filter((key) => filled.has(key)),
    );
    const stale: string[] = [];
    const candidates = new Set<string>();
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key) candidates.add(key);
    }
    // File-only values still owed a restore are part of the store this backup replaces.
    for (const key of owedDurableKeys()) candidates.add(key);
    for (const key of candidates) {
      // Themes made here are not in the way of the restored ones.
      if (!isPortable(key) || key === THEMES_KEY) continue;
      if (!wipeSections.has(sectionOf(key))) continue;
      // What the backup replaces stays until the replacement has been written.
      const historyBase = MANGA_HISTORY_BUCKET.exec(key)?.[1] ?? key;
      if (data[key] != null) continue;
      if (MANGA_HISTORY_BASE.test(historyBase) && data[historyBase] != null) continue;
      stale.push(key);
    }
    for (const key of stale) durableRemoveItem(key);
    for (const key of Object.keys(getAllSecrets())) {
      if (!isPortable(key) || isMusicSignInKey(key)) continue;
      if (!wipeSections.has(sectionOf(key))) continue;
      if (data[key] == null) setSecret(key, null);
    }
  }
  // Restore localStorage-backed entries first so a restored profiles list can
  // change which profile the sign-ins land on. Small personal keys are written
  // before bulky recomputable caches so a full storage degrades by dropping
  // caches instead of user data; recovery prunes quotas and retries.
  const entries = Object.entries(data)
    .filter(([k]) => isPortable(k) && !isSecretKey(k) && !isMusicSignInKey(k))
    .sort(([, a], [, b]) => a.length - b.length);
  // Settings under a name that Harbor does not give go in as they are, but not their code.
  if (codeHere) {
    for (const entry of entries)
      if (isSettingsKey(entry[0])) entry[1] = withoutNewCode(entry[1], entry[0], codeHere);
  }
  const refused = writeEntries(entries);
  for (const [k] of entries) {
    if (!MANGA_HISTORY_BASE.test(k) || refused.includes(k)) continue;
    // The complete portable value is now authoritative. Remove obsolete shards.
    for (let i = 0; i < 32; i++) durableRemoveItem(`${k}.bucket.${i}`);
  }
  if (refused.includes(PROFILES_STATE_KEY)) throw new Error("Could not restore profile roster");
  const history = refused.find((k) => MANGA_HISTORY_BASE.test(k));
  if (history) throw new Error(`Could not restore manga history: ${history}`);
  // Sign-ins are stored per profile. Those of a profile that is here after this restore stay with it,
  // the others go to the active one, unless the backup has one of its own.
  const targetProfile = activeProfileId();
  const roster = profilesHere();
  const nuvio = /^nuvio-\d+$/;
  const isHere = (id: string) =>
    id === targetProfile || roster.has(id) || (nuvio.test(id) && nuvio.test(targetProfile));
  for (const [k, v] of Object.entries(backup.data)) {
    // Settings secrets follow their blob's scope, so restoreSettingsBackup places them.
    if (!isPortable(k) || !isSecretKey(k) || isSettingsSecretsKey(k)) continue;
    const place = secretKeyForProfile(k, targetProfile, isHere);
    if (place !== k && backup.data[place] != null) continue;
    try {
      setSecret(place, v);
    } catch {
      /* keep restoring the rest even if one entry is rejected */
    }
  }
  const lost = refused.filter((k) => !isRebuildable(k));
  await restoreMusicSignIns(backup.data).catch((e: unknown) => {
    console.warn("[backup] failed to restore the music sign-ins", e);
    lost.push(...Object.keys(backup.data).filter(isMusicSignInKey));
  });
  for (const [id, font] of Object.entries(backup.fonts ?? {})) {
    if (await loadFontData(id)) continue;
    await saveFontData(id, font).catch(() => lost.push(`font ${id}`));
  }
  const restoresTheme =
    backup.sections == null || backup.sections.length === 0 || backup.sections.includes("theme");
  if (restoresTheme) {
    if (customThemes != null && !(await restoreCustomThemes(customThemes))) lost.push(THEMES_KEY);
    if (backup.bgImages) {
      for (const [id, image] of Object.entries(backup.bgImages)) {
        try {
          await saveBgImage(image, id);
        } catch {
          /* background restore is best-effort */
        }
      }
    } else if (backup.bgImage !== undefined) {
      try {
        await saveBgImage(backup.bgImage);
      } catch {
        /* background restore is best-effort */
      }
    }
  }
  await flushSecrets();
  const durableFlush = await flushDurableStore();
  await restoreSettingsBackup(backup.data, codeHere, postersHere);
  if (lost.length > 0) throw new Error(`Not restored: ${lost.join(", ")}`);
  if (durableFlush === "failed") throw new Error("Could not write user-data.json");
}
