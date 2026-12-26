import { adultContentHidden, isAdultInstallation } from "./addons-store/adult-filter";
import { t } from "./i18n/translate";
import { safeFetch as fetch, safeFetchLocal } from "@/lib/safe-fetch";
import { isLocalNetworkUrl } from "@/lib/local-network";
import { readActiveStremioAuthKey, resolveEffectiveStremioAuthKey } from "./auth";
import {
  addonsOfBothAccounts,
  setUserAddons,
  userAddons,
  type Addon,
  type CatalogDef,
} from "./addons";
import { durableSetItem } from "./durable-store";
import { takingTurns } from "./in-turn";
import {
  applyOrderToItems,
  loadDisplayOrder,
  replaceUrlsInOrder,
  saveDisplayOrder,
} from "./addons-store/reorder";

const PROFILES_KEY = "harbor.profiles.v1";

const STORAGE_KEY_PREFIX = "harbor.installed-addons.";
const LEGACY_STORAGE_KEY = "harbor.installed-addons";
const SEEDED_KEY = "harbor.addons.seeded.v1";
const DISABLED_KEY_PREFIX = "harbor.addons.disabled.";
const LEGACY_DISABLED_KEY = "harbor.addons.disabled";

const DEFAULT_ADDONS: Array<{ id: string; transportUrl: string }> = [];

function isNuvioProviderActive(): boolean {
  try {
    return (
      typeof localStorage !== "undefined" &&
      (localStorage.getItem("harbor.account-provider") === "nuvio" ||
        localStorage.getItem("harbor.settings.shared")?.includes('"accountProvider":"nuvio"') ===
          true)
    );
  } catch {
    return false;
  }
}

function getNuvioSlot(): number {
  try {
    const raw =
      localStorage.getItem("harbor.nuvio.state.v1") || localStorage.getItem("harbor.nuvio.state");
    if (raw) {
      const idx = JSON.parse(raw)?.activeProfileIndex;
      if (typeof idx === "number" && idx >= 1 && idx <= 6) return idx;
    }
  } catch {}
  return 1;
}

/** The profile whose add-ons the open one uses: its own id, or that of the profile it shares with. */
export function installedAddonsOwner(): string {
  if (isNuvioProviderActive()) {
    return `nuvio-${getNuvioSlot()}`;
  }
  try {
    const raw = localStorage.getItem(PROFILES_KEY);
    if (!raw) return "";
    const s = JSON.parse(raw) as {
      activeId?: string;
      profiles?: Array<{ id?: string; isPrimary?: boolean; shareStremioWith?: string | null }>;
    };
    const profiles = Array.isArray(s.profiles) ? s.profiles : [];
    const active = profiles.find((p) => p.id === s.activeId) ?? null;
    const own = active?.id ?? profiles.find((p) => p?.isPrimary)?.id ?? "";
    if (!own) return "";
    if (active && typeof active.shareStremioWith === "string" && active.shareStremioWith) {
      const shared = profiles.find((p) => p.id === active.shareStremioWith);
      if (shared?.id) return shared.id;
    }
    return own;
  } catch {
    return "";
  }
}

function primaryProfileId(): string {
  try {
    const raw = localStorage.getItem(PROFILES_KEY);
    const s = raw
      ? (JSON.parse(raw) as { profiles?: Array<{ id?: string; isPrimary?: boolean }> })
      : null;
    const primary = s?.profiles?.find((p) => p?.isPrimary);
    return (primary && typeof primary.id === "string" && primary.id) || installedAddonsOwner();
  } catch {
    return installedAddonsOwner();
  }
}

function storeKey(kind: "installed" | "disabled", id = installedAddonsOwner()): string {
  if (kind === "installed") return id ? STORAGE_KEY_PREFIX + id : LEGACY_STORAGE_KEY;
  return id ? DISABLED_KEY_PREFIX + id : LEGACY_DISABLED_KEY;
}

function migrateLegacy(): void {
  try {
    const legacy = localStorage.getItem(LEGACY_STORAGE_KEY);
    const legacyDisabled = localStorage.getItem(LEGACY_DISABLED_KEY);
    if (!legacy && !legacyDisabled) return;
    const pid = primaryProfileId();
    if (!pid) return;
    if (legacy) {
      const perKey = STORAGE_KEY_PREFIX + pid;
      if (!localStorage.getItem(perKey)) localStorage.setItem(perKey, legacy);
      localStorage.removeItem(LEGACY_STORAGE_KEY);
    }
    if (legacyDisabled) {
      const perKey = DISABLED_KEY_PREFIX + pid;
      if (!localStorage.getItem(perKey)) localStorage.setItem(perKey, legacyDisabled);
      localStorage.removeItem(LEGACY_DISABLED_KEY);
    }
  } catch {
    /* noop */
  }
}

export async function seedDefaultAddonsIfFirstRun(): Promise<void> {
  try {
    if (localStorage.getItem(SEEDED_KEY) === "1") return;
    if (loadInstalled().length > 0) {
      localStorage.setItem(SEEDED_KEY, "1");
      return;
    }
    for (const def of DEFAULT_ADDONS) {
      try {
        const manifest = await fetchManifestAt(def.transportUrl);
        const next = loadInstalled().filter((a) => a.transportUrl !== def.transportUrl);
        next.push({
          id: manifest.id || def.id,
          transportUrl: def.transportUrl,
          installedAt: Date.now(),
          manifest,
        });
        saveInstalled(next);
      } catch (e) {
        console.warn(`[addons] failed to seed ${def.id}`, e);
      }
    }
    localStorage.setItem(SEEDED_KEY, "1");
  } catch (e) {
    console.warn("[addons] seed default failed", e);
  }
}

function readAuthKey(): string | null {
  return readActiveStremioAuthKey();
}

// The account takes a new list in place of the whole old one.
const inTurn = takingTurns();

async function pushToStremio(
  addon: Addon,
  mode: "install" | "uninstall",
  replacedUrls: string[] = [],
): Promise<boolean> {
  const authKey = readAuthKey();
  if (!authKey) return true;
  return inTurn(async () => {
    const current = await userAddons(authKey);
    const replaced = new Set(replacedUrls.filter((u) => u !== addon.transportUrl));
    // Match by transport URL only: two installs of one manifest id (Torrentio with
    // two debrid configs, say) are separate addons here and in Stremio. Removing
    // every same-id entry would wipe the user's other instance off their account.
    const insertIndex = current.findIndex(
      (a) => a.transportUrl === addon.transportUrl || replaced.has(a.transportUrl),
    );
    const filtered = current.filter(
      (a) => a.transportUrl !== addon.transportUrl && !replaced.has(a.transportUrl),
    );
    let next: Addon[];
    if (mode === "uninstall") {
      next = filtered;
    } else if (insertIndex === -1) {
      next = [...filtered, addon];
    } else {
      next = filtered.slice(0, insertIndex);
      next.push(addon);
      next.push(...filtered.slice(insertIndex));
    }
    return setUserAddons(authKey, next);
  }).catch(() => false);
}

export type InstalledAddon = {
  id: string;
  transportUrl: string;
  installedAt: number;
  manifest?: Addon["manifest"];
};

const SLIM_MANIFEST_KEYS = [
  "id",
  "name",
  "version",
  "adult",
  "description",
  "logo",
  "background",
  "types",
  "idPrefixes",
  "resources",
  "catalogs",
  "behaviorHints",
] as const;

export function manifestCatalogs(value: unknown): CatalogDef[] {
  if (!Array.isArray(value)) return [];
  const catalogs: CatalogDef[] = [];
  for (const cat of value) {
    if (!cat || typeof cat.id !== "string" || typeof cat.type !== "string") continue;
    if (cat.name != null && typeof cat.name !== "string") continue;
    const extras: CatalogDef["extra"] = cat.extra;
    const extra = Array.isArray(extras)
      ? extras
          .filter((e) => typeof e?.name === "string")
          .map((e) => ({
            ...e,
            options: Array.isArray(e.options)
              ? e.options.filter((option) => typeof option === "string")
              : undefined,
          }))
      : undefined;
    catalogs.push({ ...cat, extra });
  }
  return catalogs;
}

function slimManifest(manifest: Addon["manifest"] | undefined): Addon["manifest"] | undefined {
  if (!manifest) return undefined;
  const src = manifest as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const k of SLIM_MANIFEST_KEYS) {
    const v = src[k];
    if (v === undefined) continue;
    if (k === "description" && typeof v === "string") {
      out[k] = v.slice(0, 400);
      continue;
    }
    if (k === "logo" && typeof v === "string" && v.startsWith("data:")) {
      continue;
    }
    if (k === "background" && typeof v === "string" && v.startsWith("data:")) {
      continue;
    }
    if (k === "catalogs") {
      out[k] = manifestCatalogs(v).map((c) => ({
        id: c.id,
        type: c.type,
        name: c.name,
        extraSupported: Array.isArray(c.extraSupported)
          ? c.extraSupported.filter((name): name is string => typeof name === "string")
          : undefined,
        extra: c.extra?.map(({ name, isRequired, options }) => ({ name, isRequired, options })),
      }));
      continue;
    }
    out[k] = v;
  }
  return out as Addon["manifest"];
}

// Observe both stores for one profile without parsing its manifests. Raw
// snapshots stay local to the cache and never become persisted media keys.
export function addonStoreSnapshot() {
  migrateLegacy();
  const id = installedAddonsOwner();
  return {
    installed: localStorage.getItem(storeKey("installed", id)),
    disabled: localStorage.getItem(storeKey("disabled", id)),
  };
}

export function loadInstalled(): InstalledAddon[] {
  migrateLegacy();
  const raw = localStorage.getItem(storeKey("installed"));
  if (!raw) return [];
  try {
    return JSON.parse(raw) as InstalledAddon[];
  } catch {
    return [];
  }
}

/** Calls back when other add-ons may be installed: one came, went or was switched, or the person or account changed. */
export function subscribeInstalledAddons(onChange: () => void): () => void {
  // Not a constant of this file: other modules subscribe while this one is still loading.
  const events = [
    "harbor:addons-changed",
    "harbor:active-profile-changed",
    // A Nuvio profile says so itself, once its list is there.
    "harbor:nuvio-addons-changed",
    "harbor:account-provider-changed",
    // The account did not answer when it was asked first.
    "harbor:account-addons-arrived",
  ];
  for (const event of events) window.addEventListener(event, onChange);
  return () => {
    for (const event of events) window.removeEventListener(event, onChange);
  };
}

/** Said here, so that no page misses it whichever button brought or removed an add-on. */
function tellAddonChange(id: string, installed?: boolean): void {
  window.dispatchEvent(new CustomEvent("harbor:addons-changed", { detail: { id, installed } }));
}

function saveInstalled(list: InstalledAddon[]) {
  const slim = list.map((a) => ({ ...a, manifest: slimManifest(a.manifest) }));
  try {
    durableSetItem(storeKey("installed"), JSON.stringify(slim));
  } catch (e) {
    if (e instanceof DOMException && (e.name === "QuotaExceededError" || e.code === 22)) {
      const stripped = list.map((a) => ({
        id: a.id,
        transportUrl: a.transportUrl,
        installedAt: a.installedAt,
      }));
      try {
        durableSetItem(storeKey("installed"), JSON.stringify(stripped));
      } catch (e2) {
        console.warn("[addons] localStorage still full after stripping manifests", e2);
      }
    } else {
      throw e;
    }
  }
}

export function reorderInstalled(urlSequence: string[]): void {
  const items = loadInstalled();
  if (items.length < 2) return;
  saveInstalled(applyOrderToItems(items, urlSequence));
}

function preserveOrderOnReplace(oldUrls: string[], newUrl: string): void {
  let order = loadDisplayOrder();
  if (order.length === 0) {
    order = loadInstalled().map((a) => a.transportUrl);
  }
  if (order.length === 0) return;
  saveDisplayOrder(replaceUrlsInOrder(order, oldUrls, newUrl));
}

export function loadDisabledAddons(): Set<string> {
  migrateLegacy();
  try {
    const raw = localStorage.getItem(storeKey("disabled"));
    if (!raw) return new Set();
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return new Set();
    return new Set(parsed.filter((u): u is string => typeof u === "string"));
  } catch {
    return new Set();
  }
}

function saveDisabledAddons(set: Set<string>): void {
  try {
    durableSetItem(storeKey("disabled"), JSON.stringify([...set]));
  } catch (e) {
    console.warn("[addons] couldn't persist disabled addons", e);
  }
}

export function isAddonEnabled(transportUrl: string): boolean {
  return !loadDisabledAddons().has(transportUrl);
}

export function setAddonEnabled(transportUrl: string, enabled: boolean): void {
  const set = loadDisabledAddons();
  if (enabled) set.delete(transportUrl);
  else set.add(transportUrl);
  saveDisabledAddons(set);

  if (isNuvioProviderActive()) {
    void inTurn(async () => {
      const { resolveEffectiveNuvioAddonSlot, switchNuvioAddon, announceNuvioAddonsChanged } =
        await import("@/lib/nuvio/nuvio-sync");
      await switchNuvioAddon(resolveEffectiveNuvioAddonSlot(), transportUrl, enabled);
      announceNuvioAddonsChanged();
    }).catch(() => {});
  }
}

export function filterEnabled<T extends { transportUrl: string }>(items: T[]): T[] {
  const disabled = loadDisabledAddons();
  if (disabled.size === 0) return items;
  return items.filter((a) => !disabled.has(a.transportUrl));
}

export function isInstalled(id: string): boolean {
  return loadInstalled().some((a) => a.id === id);
}

export function transportUrlFor(id: string): string | null {
  return loadInstalled().find((a) => a.id === id)?.transportUrl ?? null;
}

// Identifies an addon instance by host + base path, ignoring manifest.json /
// configure suffixes and query strings, so distinct manifests on the same host
// (e.g. /p/1/manifest.json vs /p/2/manifest.json) stay separate addons.
function transportBaseKey(url: string): string | null {
  try {
    const u = new URL(url);
    const path = u.pathname
      .replace(/\/manifest\.json$/i, "")
      .replace(/\/configure$/i, "")
      .replace(/\/+$/, "");
    return `${u.host.toLowerCase()}${path}`;
  } catch {
    return null;
  }
}

export function findHostnameMatch(transportUrl: string): InstalledAddon | null {
  const base = transportBaseKey(transportUrl);
  if (!base) return null;
  return loadInstalled().find((a) => transportBaseKey(a.transportUrl) === base) ?? null;
}

/** The installed add-on that lives where `url`, such as its maker's configure page, does. */
export function installedAtHostOf(url: string): InstalledAddon | null {
  const hostOf = (u: string) => transportBaseKey(u)?.split("/")[0];
  const host = hostOf(url);
  return loadInstalled().find((a) => host && hostOf(a.transportUrl) === host) ?? null;
}

export type AddonUrlParse = { kind: "ok"; url: string } | { kind: "error"; message: string };

export function parseAddonUrl(input: string): AddonUrlParse {
  let raw = input.trim();
  if (!raw) return { kind: "error", message: "Paste a manifest URL or stremio:// link." };
  if (raw.startsWith("stremio://")) raw = "https://" + raw.slice("stremio://".length);
  raw = raw.replace(/\/#\/configure\/?$/, "");
  raw = raw.replace(/\/configure\/?$/, "");
  raw = raw.replace(/\/+$/, "");
  if (!/^https?:\/\//i.test(raw)) {
    return { kind: "error", message: "URL must start with https:// or stremio://" };
  }
  if (!/manifest\.json(\?.*)?$/i.test(raw)) {
    raw = raw + "/manifest.json";
  }
  try {
    new URL(raw);
  } catch {
    return { kind: "error", message: "That doesn't look like a valid URL." };
  }
  return { kind: "ok", url: raw };
}

function validateManifest(
  m: unknown,
): { ok: true; manifest: Addon["manifest"] } | { ok: false; error: string } {
  if (!m || typeof m !== "object") return { ok: false, error: "Manifest is not a JSON object." };
  const obj = m as Record<string, unknown>;
  if (typeof obj.id !== "string" || obj.id.length === 0)
    return { ok: false, error: "Manifest is missing an `id`." };
  if (typeof obj.name !== "string" || obj.name.length === 0)
    return { ok: false, error: "Manifest is missing a `name`." };
  if (obj.catalogs != null) obj.catalogs = manifestCatalogs(obj.catalogs);
  return { ok: true, manifest: obj as Addon["manifest"] };
}

const pendingManifests = new Map<string, Promise<Addon["manifest"]>>();

export class ManifestRateLimitError extends Error {
  readonly until: number;

  constructor(until: number) {
    super("Manifest fetch failed (HTTP 429).");
    this.until = until;
  }
}

const manifestCooldowns = new Map<string, ManifestRateLimitError>();

export function fetchManifestAt(transportUrl: string): Promise<Addon["manifest"]> {
  const pending = pendingManifests.get(transportUrl);
  if (pending) return pending;
  const cooldown = manifestCooldowns.get(transportUrl);
  if (cooldown && cooldown.until > Date.now()) return Promise.reject(cooldown);
  manifestCooldowns.delete(transportUrl);
  const request = fetchManifestUncached(transportUrl).finally(() => {
    pendingManifests.delete(transportUrl);
  });
  pendingManifests.set(transportUrl, request);
  return request;
}

async function fetchManifestUncached(transportUrl: string): Promise<Addon["manifest"]> {
  // A self-hosted addon lives on loopback/LAN, which the guarded bridge fetch
  // rejects outright ("blocked internal target"). The URL came from the user, so
  // it may reach the local network — public URLs keep the DNS-rebinding guard.
  const doFetch = isLocalNetworkUrl(transportUrl) ? safeFetchLocal : fetch;
  const res = await doFetch(transportUrl, {
    cache: "no-store",
    headers: { Accept: "application/json", "Cache-Control": "no-cache" },
  });
  if (!res.ok) {
    if (res.status === 429) {
      // Profile switches and picker retries must honor the same server cooldown.
      const retryAfter = res.headers?.get("retry-after")?.trim();
      const seconds = retryAfter ? Number(retryAfter) : NaN;
      const until =
        Number.isFinite(seconds) && seconds >= 0
          ? Date.now() + seconds * 1000
          : retryAfter
            ? Date.parse(retryAfter)
            : NaN;
      const error = new ManifestRateLimitError(
        Number.isFinite(until) && until > Date.now() ? until : Date.now() + 60_000,
      );
      manifestCooldowns.set(transportUrl, error);
      throw error;
    }
    throw new Error(`Manifest fetch failed (HTTP ${res.status}). Check the URL.`);
  }
  let json: unknown;
  try {
    json = await res.json();
  } catch {
    throw new Error("Response wasn't valid JSON. The URL may not be a Stremio manifest.");
  }
  const v = validateManifest(json);
  if (!v.ok) throw new Error(v.error);
  return v.manifest;
}

export type InstallResult = {
  addon: Addon;
  syncedToStremio: boolean;
  replaced: boolean;
};

export function checkAdultAddonInstall(manifest: Addon["manifest"], transportUrl?: string): void {
  if (adultContentHidden() && isAdultInstallation({ manifest, transportUrl })) {
    throw new Error(t("Turn off Hide adult content in Settings to install this addon."));
  }
}

export async function installAddon(id: string, transportUrl: string): Promise<Addon> {
  const manifest = await fetchManifestAt(transportUrl);
  checkAdultAddonInstall(manifest, transportUrl);
  const canonicalId = manifest.id || id;
  const before = loadInstalled();
  // Deduplicate by URL (re-installs) and, for a lone install, by ID (URL changed during
  // an update). With two instances already installed there is no way to tell which one
  // a new configuration is meant to replace, so it is added as another instance.
  const replaceSameId = before.filter((a) => a.id === canonicalId).length <= 1;
  const next = before.filter(
    (a) => a.transportUrl !== transportUrl && (!replaceSameId || a.id !== canonicalId),
  );
  const replaced = before.filter(
    (a) => a.transportUrl === transportUrl || (replaceSameId && a.id === canonicalId),
  );
  const replacedUrls = replaced.map((a) => a.transportUrl);
  if (replaced.length > 0) {
    preserveOrderOnReplace(replacedUrls, transportUrl);
  }
  next.push({ id: canonicalId, transportUrl, installedAt: Date.now(), manifest });
  saveInstalled(next);
  const addon: Addon = { manifest, transportUrl };
  if (isNuvioProviderActive()) {
    const { resolveEffectiveNuvioAddonSlot, addAddonToNuvio, announceNuvioAddonsChanged } =
      await import("@/lib/nuvio/nuvio-sync");
    const slot = resolveEffectiveNuvioAddonSlot();
    const name = manifest.name || canonicalId;
    const item = { url: transportUrl, name, replaces: replacedUrls, manifest };
    await inTurn(() => addAddonToNuvio(slot, item));
    announceNuvioAddonsChanged();
  } else {
    await pushToStremio(addon, "install", replacedUrls);
  }
  tellAddonChange(canonicalId, true);
  return addon;
}

export async function installFromUrl(
  rawUrl: string,
  options: { replaceUrl?: string; newInstance?: boolean } = {},
): Promise<InstallResult> {
  const parsed = parseAddonUrl(rawUrl);
  if (parsed.kind === "error") throw new Error(parsed.message);
  const manifest = await fetchManifestAt(parsed.url);
  checkAdultAddonInstall(manifest, parsed.url);
  const id = manifest.id;
  const before = loadInstalled();
  const replaceUrl = options.replaceUrl !== parsed.url ? options.replaceUrl : undefined;
  // One manifest id can be installed more than once (Torrentio with two debrid
  // configs), so an install only replaces an entry when the caller says which one,
  // or when the exact same URL is being re-installed. A configure page hands back a
  // fresh URL for its existing instance, hence replaceUrl.
  const sameUrl = (a: InstalledAddon) => a.transportUrl === parsed.url;
  const sameReplaceUrl = (a: InstalledAddon) => replaceUrl != null && a.transportUrl === replaceUrl;
  const sameIdCount = before.filter((a) => a.id === id).length;
  // Without a replace context (a deep link, say) the id fallback is safe only when a
  // single instance exists; two copies give no way to tell which one was meant.
  const replaceSameId = options.newInstance !== true && replaceUrl == null && sameIdCount <= 1;
  const next = before.filter(
    (a) => !sameUrl(a) && !sameReplaceUrl(a) && (!replaceSameId || a.id !== id),
  );
  const replaced = before.filter(
    (a) => sameUrl(a) || sameReplaceUrl(a) || (replaceSameId && a.id === id),
  );
  const replacedUrls = replaced.map((a) => a.transportUrl);
  if (replaced.length > 0) {
    preserveOrderOnReplace(replacedUrls, parsed.url);
  }
  next.push({ id, transportUrl: parsed.url, installedAt: Date.now(), manifest });
  saveInstalled(next);
  const addon: Addon = { manifest, transportUrl: parsed.url };
  let synced = false;
  if (isNuvioProviderActive()) {
    const { resolveEffectiveNuvioAddonSlot, addAddonToNuvio, announceNuvioAddonsChanged } =
      await import("@/lib/nuvio/nuvio-sync");
    const slot = resolveEffectiveNuvioAddonSlot();
    // One that was added on another device is not among those installed here.
    const replaces = replaceUrl ? [...replacedUrls, replaceUrl] : replacedUrls;
    const item = { url: parsed.url, name: manifest.name || id, replaces, manifest };
    synced = await inTurn(() => addAddonToNuvio(slot, item));
    announceNuvioAddonsChanged();
  } else {
    synced = await pushToStremio(addon, "install", replacedUrls);
  }
  tellAddonChange(id, true);
  return { addon, syncedToStremio: synced, replaced: replaced.length > 0 };
}

async function removeFromNuvio(url: string): Promise<boolean> {
  const { resolveEffectiveNuvioAddonSlot, deleteAddonFromNuvio } =
    await import("@/lib/nuvio/nuvio-sync");
  return inTurn(() => deleteAddonFromNuvio(resolveEffectiveNuvioAddonSlot(), url));
}

function removeFromStremio(authKey: string, id: string, url?: string): Promise<boolean> {
  return inTurn(async () => {
    const current = await userAddons(authKey);
    const kept = current.filter((a) => (url ? a.transportUrl !== url : a.manifest.id !== id));
    return kept.length === current.length || setUserAddons(authKey, kept);
  }).catch(() => false);
}

/** Rejects when an account whose add-ons are shown still has it: it would come back from there. */
export async function uninstallAddon(id: string, transportUrl?: string): Promise<void> {
  const removed = transportUrl
    ? loadInstalled().filter((a) => a.transportUrl === transportUrl)
    : loadInstalled().filter((a) => a.id === id);
  const next = transportUrl
    ? loadInstalled().filter((a) => a.transportUrl !== transportUrl)
    : loadInstalled().filter((a) => a.id !== id);
  saveInstalled(next);
  if (removed.length > 0) {
    const disabled = loadDisabledAddons();
    let touched = false;
    for (const a of removed) if (disabled.delete(a.transportUrl)) touched = true;
    if (touched) saveDisabledAddons(disabled);
  }
  const targetUrl = transportUrl || (removed[0]?.transportUrl ?? null);
  const nuvio = isNuvioProviderActive();
  const both = addonsOfBothAccounts();
  const authKey = nuvio && both ? resolveEffectiveStremioAuthKey() : readAuthKey();
  const answers = await Promise.all([
    !targetUrl || !(nuvio || both) || removeFromNuvio(targetUrl),
    !authKey || removeFromStremio(authKey, id, transportUrl),
  ]);
  const gone = answers.every(Boolean);
  if (nuvio) (await import("@/lib/nuvio/nuvio-sync")).announceNuvioAddonsChanged();
  tellAddonChange(id, gone ? false : undefined);
  if (!gone) throw new Error("The account still has the add-on.");
}

export async function fetchInstalledAddons(): Promise<Addon[]> {
  if (isNuvioProviderActive()) {
    try {
      const { fetchNuvioAddons } = await import("@/lib/nuvio/nuvio-sync");
      const nuvioList = await fetchNuvioAddons().catch(() => [] as Addon[]);
      if (nuvioList.length > 0) return nuvioList;
    } catch {}
  }
  const list = loadInstalled();
  if (list.length === 0) return [];
  const tasks = list.map(async (entry): Promise<Addon | null> => {
    if (entry.manifest) {
      return { manifest: entry.manifest, transportUrl: entry.transportUrl };
    }
    try {
      const manifest = await fetchManifestAt(entry.transportUrl);
      const updated = loadInstalled().map((e) =>
        e.transportUrl === entry.transportUrl ? { ...e, manifest } : e,
      );
      saveInstalled(updated);
      return { manifest, transportUrl: entry.transportUrl };
    } catch {
      return null;
    }
  });
  const results = await Promise.all(tasks);
  return results.filter((a): a is Addon => a !== null);
}

export function manifestToConfigureUrl(transportUrl: string): string {
  return transportUrl.replace(/manifest\.json(\?.*)?$/i, "configure");
}

export function manifestToShareUrl(
  transportUrl: string,
  scheme: "https" | "stremio" = "https",
): string {
  if (scheme === "stremio") {
    return transportUrl.replace(/^https?:\/\//i, "stremio://");
  }
  return transportUrl;
}

export function cometConfigFor(debridService: string, apiKey: string): string {
  const settings = {
    maxResultsPerResolution: 0,
    maxSize: 0,
    cachedOnly: false,
    sortCachedUncachedTogether: false,
    removeTrash: true,
    resultFormat: ["all"],
    debridServices: [{ service: debridService, apiKey: apiKey.trim() }],
    enableTorrent: true,
    deduplicateStreams: true,
    scrapeDebridAccountTorrents: false,
    debridStreamProxyPassword: "",
    languages: { required: [], allowed: [], exclude: [], preferred: [] },
    resolutions: {},
    options: {
      remove_ranks_under: -10000000000,
      allow_english_in_languages: false,
      remove_unknown_languages: false,
    },
  };
  return btoa(JSON.stringify(settings));
}

export function cometUrlFor(debridService: string, apiKey: string): string {
  const b64 = cometConfigFor(debridService, apiKey);
  return `https://comet.elfhosted.com/${b64}/manifest.json`;
}

export const COMET_ID = "comet.elfhosted.com";

export function cometKeyFromUrl(transportUrl: string): { service: string; apiKey: string } | null {
  const m = transportUrl.match(/comet\.elfhosted\.com\/([^/]+)\/manifest\.json/);
  if (!m) return null;
  try {
    const json = JSON.parse(atob(m[1]));
    const svc = json?.debridServices?.[0];
    if (!svc?.service || !svc?.apiKey) return null;
    return { service: svc.service, apiKey: svc.apiKey };
  } catch {
    return null;
  }
}
