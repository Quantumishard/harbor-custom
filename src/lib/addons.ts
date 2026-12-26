import { addonBaseUrl, addonResourceUrl } from "@/lib/addon-url";
import { cachedCatalogRow, type CatalogLoad } from "@/lib/addon-catalog-cache";
import { runLanes } from "@/lib/run-lanes";
import { addonConfigurationKey } from "@/lib/addon-configuration-key";
import { allowDirectHost, safeFetch as fetch } from "@/lib/safe-fetch";
import type { AddonOrigin, Meta } from "./cinemeta";
import { fetchManifestAt, filterEnabled, loadInstalled } from "./addon-store";
import { isNuvioProviderActive } from "@/lib/active-profile-id";
import { resolveEffectiveStremioAuthKey } from "@/lib/auth";
import { readSettingsMirror } from "@/lib/metadata-policy";
import {
  adultContentHidden,
  adultMetaVisible,
  filterAdultAddons,
  isAdultCatalog,
  isAdultCategory,
  isAdultInstallation,
  isAdultTransport,
} from "./addons-store/adult-filter";

import { activeProfileId } from "./active-profile-id";
import { catalogAccountAddons, catalogSource, rememberCatalogAddons } from "./local-catalogs";

const STREMIO_API = "https://api.strem.io/api";
const MAX_ROWS = 24;
const CATALOG_LANES = 6;

export type CatalogDef = {
  id: string;
  type: string;
  name: string;
  extra?: Array<{ name: string; isRequired?: boolean; options?: string[] }>;
  // The older manifest form. An addon may declare search through either this or
  // `extra`, and reading only `extra` left those addons never queried at all.
  extraSupported?: string[];
};

export type AddonResource = string | { name: string; types?: string[]; idPrefixes?: string[] };

export type Addon = {
  manifest: {
    id: string;
    name: string;
    version?: string;
    adult?: boolean;
    description?: string;
    logo?: string;
    background?: string;
    contactEmail?: string;
    catalogs?: CatalogDef[];
    resources?: AddonResource[];
    types?: string[];
    idPrefixes?: string[];
    behaviorHints?: {
      adult?: boolean;
      p2p?: boolean;
      configurable?: boolean;
      configurationRequired?: boolean;
    };
  };
  transportUrl: string;
};

export function addonBasesForOrigin(addons: Addon[], origin: AddonOrigin | undefined): string[] {
  if (!origin) return [];
  const bases = new Set<string>();
  if (origin.base) bases.add(addonBaseUrl(origin.base));
  // Catalogue keys do not always equal manifest IDs. Match the original configuration first,
  // without persisting its authenticated URL in library metadata.
  if (origin.configurationKey) {
    for (const addon of addons) {
      if (
        addonConfigurationKey(addon.transportUrl) === origin.configurationKey ||
        addonConfigurationKey(addonBaseUrl(addon.transportUrl)) === origin.configurationKey
      ) {
        bases.add(addonBaseUrl(addon.transportUrl));
      }
    }
  }
  for (const addon of addons) {
    if (addon.manifest.id !== origin.id) continue;
    bases.add(addonBaseUrl(addon.transportUrl));
  }
  return [...bases];
}

export type CatalogExtra = { name: string; value: string };

export type AddonCatalogCursor = {
  base: string;
  type: string;
  id: string;
  extras?: CatalogExtra[];
};

export type AddonRow = {
  key: string;
  type: string;
  name: string;
  metas: Meta[];
  more?: AddonCatalogCursor;
};

const EPISODE_ID_SUFFIX = /:(\d+):(\d+)$/;

function seriesBaseId(m: Meta): string {
  if (m.type !== "series" && m.type !== "anime") return m.id;
  return m.id.replace(EPISODE_ID_SUFFIX, "");
}

function collapseEpisodeMetas(metas: Meta[]): Meta[] {
  const counts = new Map<string, number>();
  for (const m of metas) {
    const base = seriesBaseId(m);
    counts.set(base, (counts.get(base) ?? 0) + 1);
  }
  let collapses = 0;
  for (const n of counts.values()) if (n > 1) collapses += 1;
  if (collapses === 0) return metas;
  const seen = new Set<string>();
  const out: Meta[] = [];
  for (const m of metas) {
    const base = seriesBaseId(m);
    if ((counts.get(base) ?? 0) < 2) {
      out.push(m);
      continue;
    }
    if (seen.has(base)) continue;
    seen.add(base);
    out.push(base === m.id ? m : { ...m, id: base });
  }
  return out;
}
export function addonAccepts(addon: Addon, resource: string, type: string, id: string): boolean {
  const m = addon.manifest;
  if (adultContentHidden() && (isAdultCategory(type) || isAdultInstallation(addon))) return false;
  const resources = m.resources ?? [];
  const specific = resources.filter(
    (r): r is { name: string; types?: string[]; idPrefixes?: string[] } =>
      typeof r === "object" && r.name === resource,
  );
  if (specific.length > 0) {
    return specific.some((r) => {
      const types = r.types ?? m.types ?? [];
      const typeOk = types.includes(type);
      const prefixes = r.idPrefixes ?? m.idPrefixes;
      const idOk = !prefixes || prefixes.length === 0 || prefixes.some((p) => id.startsWith(p));
      return typeOk && idOk;
    });
  }
  if (!resources.some((r) => r === resource)) return false;
  if (!m.types || !m.types.includes(type)) return false;
  if (m.idPrefixes && m.idPrefixes.length > 0 && !m.idPrefixes.some((p) => id.startsWith(p))) {
    return false;
  }
  return true;
}

async function call<T>(path: string, body: object): Promise<T | null> {
  try {
    const res = await fetch(`${STREMIO_API}/${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (!res.ok) return null;
    const json = await res.json();
    return (json.result ?? null) as T | null;
  } catch {
    return null;
  }
}

/** Accounts that gave no list when last asked: the pages that wanted it went on without its add-ons. */
const unanswered = new Set<string>();

export const userAddonsMissing = (): boolean => unanswered.size > 0;

const announce = (event: string): void => {
  if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent(event));
};

/** Rejects when the account does not answer: whoever changes the list writes it back whole. */
export async function userAddons(authKey: string): Promise<Addon[]> {
  const list = await getUserAddonsRaw(authKey);
  if (!list) {
    unanswered.add(authKey);
    announce("harbor:account-addons-missing");
    throw new Error("The account did not give its list of add-ons.");
  }

  if (unanswered.delete(authKey)) announce("harbor:account-addons-arrived");
  return list;
}

// Home, the anime page, detail, meta lookups and the play picker each read the
// account's addon list as they mount, so one navigation used to pay several
// identical POSTs to api.strem.io before any catalog or stream request could
// start. Read-only callers share one short-lived result instead. Read-modify-write
// paths keep calling userAddons so they never write back a stale list.
const USER_ADDONS_TTL_MS = 60 * 1000;
const userAddonsMemo = new Map<string, { at: number; list: Addon[] }>();
const userAddonsInflight = new Map<string, Promise<Addon[]>>();
let userAddonsGeneration = 0;
// Reads that settle while a write is pending may return the list from before it,
// so none are remembered until every pending write has finished.
let userAddonsWrites = 0;

export function invalidateUserAddons(): void {
  userAddonsGeneration += 1;
  userAddonsMemo.clear();
  userAddonsInflight.clear();
}

if (typeof window !== "undefined") {
  window.addEventListener("harbor:addons-changed", invalidateUserAddons);
  // Every page asks anew for the next person.
  window.addEventListener("harbor:active-profile-changed", () => unanswered.clear());
}

export function cachedUserAddons(authKey: string): Promise<Addon[]> {
  const hit = userAddonsMemo.get(authKey);
  if (hit && Date.now() - hit.at < USER_ADDONS_TTL_MS) return Promise.resolve(hit.list.slice());
  const pending = userAddonsInflight.get(authKey);
  if (pending) return pending.then((list) => list.slice());
  const generation = userAddonsGeneration;
  const request = userAddons(authKey)
    .then((list) => {
      // A write that landed while this read was in flight makes its result stale.
      if (generation === userAddonsGeneration && userAddonsWrites === 0) {
        userAddonsMemo.set(authKey, { at: Date.now(), list });
      }
      return list;
    })
    .finally(() => {
      if (userAddonsInflight.get(authKey) === request) userAddonsInflight.delete(authKey);
    });
  userAddonsInflight.set(authKey, request);
  return request.then((list) => list.slice());
}

async function writeUserAddons<T>(write: () => Promise<T>): Promise<T> {
  userAddonsWrites += 1;
  invalidateUserAddons();
  try {
    return await write();
  } finally {
    userAddonsWrites -= 1;
    invalidateUserAddons();
  }
}

export async function setUserAddons(authKey: string, addons: Addon[]): Promise<boolean> {
  const result = await writeUserAddons(() =>
    call<{ success?: boolean }>("addonCollectionSet", {
      authKey,
      type: "user",
      addons: addons.map((a) => {
        const raw = a as Record<string, unknown>;
        return {
          transportUrl: a.transportUrl,
          transportName: typeof raw.transportName === "string" ? raw.transportName : "",
          manifest: a.manifest,
          flags: (raw.flags as { official?: boolean; protected?: boolean } | undefined) ?? {
            official: false,
            protected: false,
          },
        };
      }),
    }),
  );
  return result != null;
}

export async function getUserAddonsRaw(authKey: string): Promise<Addon[] | null> {
  const profile = activeProfileId();
  const result = await call<{ addons: Addon[] }>("addonCollectionGet", {
    authKey,
    type: "user",
    update: false,
  });
  if (!result || !Array.isArray(result.addons)) return null;
  try {
    rememberCatalogAddons(result.addons, profile);
  } catch {
    /* Keep account reads available. */
  }
  return result.addons;
}

export async function setUserAddonsRaw(authKey: string, addons: Addon[]): Promise<boolean> {
  if (addons.length === 0) return false;
  const result = await writeUserAddons(() =>
    call<{ success?: boolean }>("addonCollectionSet", {
      authKey,
      type: "user",
      addons,
    }),
  );
  return result != null;
}

const STRIP_WORDS = /\b(?:movies?|series|shows?|tv)\b/g;

export function normalizeName(name: string, type: string): string {
  const n = (name ?? "")
    .toLowerCase()
    .replace(STRIP_WORDS, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
  return `${n}::${type ?? ""}`;
}

// Region-gated addons (Max, Disney+, ...) decide what to serve from the request
// language. On web the browser attaches Accept-Language automatically, but the
// app's harbor_fetch sends none, so those catalogs come back empty until the user
// changes region by hand. Send an Accept-Language built from the region/language
// they actually picked, so the app matches web and honours their choice.
function addonAcceptLanguage(): string | null {
  try {
    const s = readSettingsMirror() ?? {};
    const region = String(s.region ?? "US")
      .trim()
      .toUpperCase();
    const lang = String(s.tmdbLanguage || s.uiLanguage || "en")
      .trim()
      .toLowerCase()
      .split("-")[0];
    if (!/^[a-z]{2,3}$/.test(lang)) return null;
    if (!/^[A-Z]{2}$/.test(region)) return `${lang},en;q=0.8`;
    return lang === "en" ? `en-${region},en;q=0.8` : `${lang}-${region},${lang};q=0.9,en;q=0.8`;
  } catch {
    return null;
  }
}

async function fetchWithTimeout(url: string, timeoutMs = 8000): Promise<Response | null> {
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), timeoutMs);
  try {
    const al = addonAcceptLanguage();
    allowDirectHost(url);
    return await fetch(url, {
      signal: ac.signal,
      cache: "no-store",
      headers: al ? { "Accept-Language": al } : undefined,
    });
  } catch {
    return null;
  } finally {
    clearTimeout(t);
  }
}

// A catalog row holds a catalog lane until it settles, so the body is read under
// the same deadline as the request: a response that stalls mid-body fails the row
// instead of holding the lane. `acceptLanguage` is the one the row's cache key was
// built with, so a queued refresh never stores another language under that key.
// Resolves undefined on any failure.
async function fetchJsonWithTimeout(
  url: string,
  timeoutMs: number,
  acceptLanguage: string | null,
): Promise<unknown> {
  const ac = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<undefined>((resolve) => {
    timer = setTimeout(() => {
      ac.abort();
      resolve(undefined);
    }, timeoutMs);
  });
  const read = (async (): Promise<unknown> => {
    allowDirectHost(url);
    const res = await fetch(url, {
      signal: ac.signal,
      headers: acceptLanguage ? { "Accept-Language": acceptLanguage } : undefined,
    });
    if (!res.ok) return undefined;
    return (await res.json()) as unknown;
  })().catch(() => undefined);
  try {
    return await Promise.race([read, deadline]);
  } finally {
    clearTimeout(timer);
  }
}

export type DebridKeySet = {
  rdKey?: string;
  tbKey?: string;
  adKey?: string;
  pmKey?: string;
  dlKey?: string;
};

export function torrentioConfigFor(keys: DebridKeySet): string {
  const parts: string[] = [];
  if (keys.tbKey) parts.push(`torbox=${keys.tbKey.trim()}`);
  if (keys.rdKey) parts.push(`realdebrid=${keys.rdKey.trim()}`);
  if (keys.adKey) parts.push(`alldebrid=${keys.adKey.trim()}`);
  if (keys.pmKey) parts.push(`premiumize=${keys.pmKey.trim()}`);
  if (keys.dlKey) parts.push(`debridlink=${keys.dlKey.trim()}`);
  return parts.join("|");
}

export function torrentioAddonFor(keys: DebridKeySet): Addon {
  const config = torrentioConfigFor(keys);
  const transport = config
    ? `https://torrentio.strem.fun/${config}/manifest.json`
    : "https://torrentio.strem.fun/manifest.json";
  return {
    transportUrl: transport,
    manifest: {
      id: "com.stremio.torrentio.addon",
      name: "Torrentio",
      logo: "https://torrentio.strem.fun/images/logo_v1.png",
      resources: ["stream"],
      types: ["movie", "series"],
      idPrefixes: ["tt", "kitsu"],
    },
  };
}

export function torrentioBareAddon(): Addon {
  return {
    transportUrl: "https://torrentio.strem.fun/manifest.json",
    manifest: {
      id: "com.stremio.torrentio.bare",
      name: "Torrentio",
      logo: "https://torrentio.strem.fun/images/logo_v1.png",
      resources: ["stream"],
      types: ["movie", "series"],
      idPrefixes: ["tt", "kitsu"],
    },
  };
}

export function withDebridKeys(addons: Addon[], keys: DebridKeySet): Addon[] {
  const config = torrentioConfigFor(keys);
  const torrentioCount = addons.filter(
    (a) => a.manifest.id === "com.stremio.torrentio.addon",
  ).length;
  return addons.map((a) => {
    if (a.manifest.id !== "com.stremio.torrentio.addon") return a;
    if (torrentioCount > 1) return a;
    if (!a.transportUrl.endsWith("torrentio.strem.fun/manifest.json")) return a;
    return {
      ...a,
      transportUrl: config
        ? `https://torrentio.strem.fun/${config}/manifest.json`
        : "https://torrentio.strem.fun/manifest.json",
    };
  });
}

// Most installed addons are stream-only, so they carry no catalogs and every
// gatherCatalogAddons call (home, anime, detail, search, library) re-fetched each
// of their manifests. Only this read-only merge shares the result for a while;
// install, configure and refresh flows keep calling fetchManifestAt directly.
const MANIFEST_TTL_MS = 60 * 1000;
const manifestMemo = new Map<string, { at: number; manifest: Addon["manifest"] }>();
let manifestGeneration = 0;

if (typeof window !== "undefined") {
  window.addEventListener("harbor:addons-changed", () => {
    manifestGeneration += 1;
    manifestMemo.clear();
  });
}

async function cachedManifest(transportUrl: string): Promise<Addon["manifest"]> {
  const hit = manifestMemo.get(transportUrl);
  if (hit && Date.now() - hit.at < MANIFEST_TTL_MS) return hit.manifest;
  const generation = manifestGeneration;
  const manifest = await fetchManifestAt(transportUrl);
  // An addon change that landed while this fetch was pending makes its result stale.
  if (generation === manifestGeneration) {
    manifestMemo.set(transportUrl, { at: Date.now(), manifest });
  }
  return manifest;
}

/** Whether the add-ons of the Stremio and of the Nuvio account are used together. */
export function addonsOfBothAccounts(): boolean {
  try {
    // An empty `harbor.settings` string falls through to the shared mirror, as before.
    const settings = localStorage.getItem("harbor.settings")
      ? readSettingsMirror("harbor.settings")
      : readSettingsMirror("harbor.settings.shared");
    return settings?.nuvioAddonMode === "combined";
  } catch {
    return false;
  }
}

/** Never rejects for a failed account lookup: `onFailure` tells one apart from an empty account. */
export async function gatherCatalogAddons(
  authKey: string | null,
  onFailure?: () => void,
): Promise<Addon[]> {
  const isNuvio = isNuvioProviderActive();
  const source = catalogSource();
  const both = addonsOfBothAccounts();
  const shouldStremio = !isNuvio || both;
  const loadNuvio = async (): Promise<Addon[]> => {
    if (source === "local" || (!isNuvio && !both)) return [];
    try {
      const { isNuvioSignedIn: checkSignedIn } = await import("@/lib/nuvio/nuvio-client");
      const { fetchNuvioAddons: getNuvioAddons } = await import("@/lib/nuvio/nuvio-sync");
      if (checkSignedIn()) return await getNuvioAddons();
    } catch {
      onFailure?.();
    }
    return [];
  };

  const effectiveAuthKey = resolveEffectiveStremioAuthKey(authKey);
  // The two account lists are independent, so neither waits for the other.
  const [nuvioRaw, stremioRaw] = await Promise.all([
    loadNuvio(),
    source === "local" || (shouldStremio && effectiveAuthKey)
      ? catalogAccountAddons(effectiveAuthKey, getUserAddonsRaw)
      : Promise.resolve([] as Addon[]),
  ]);
  // The shared list is empty both for an account without addons and for one that did not answer.
  if (
    onFailure &&
    source !== "local" &&
    shouldStremio &&
    effectiveAuthKey &&
    stremioRaw.length === 0 &&
    !(await getUserAddonsRaw(effectiveAuthKey))
  )
    onFailure();
  const stremio = filterEnabled(stremioRaw);
  const nuvio = filterEnabled(nuvioRaw);
  if (source === "stremio") return [...stremio, ...nuvio];
  const seen = new Set([...stremio, ...nuvio].map((a) => a.transportUrl));
  const localOnly = filterEnabled(loadInstalled()).filter((l) => !seen.has(l.transportUrl));
  const localFull = await Promise.all(
    localOnly.map(async (l): Promise<Addon | null> => {
      const manifest = await cachedManifest(l.transportUrl).catch(() => l.manifest ?? null);
      return manifest ? { manifest, transportUrl: l.transportUrl } : null;
    }),
  );
  return filterAdultAddons([
    ...stremio,
    ...nuvio,
    ...localFull.filter((a): a is Addon => a != null),
  ]);
}

const NON_CONTENT_TYPES = new Set(["addon_catalog"]);

function requiredCatalogExtras(cat: CatalogDef): Array<{ name: string; value: string }> | null {
  const required = (cat.extra ?? []).filter((e) => e.isRequired);
  const out: Array<{ name: string; value: string }> = [];
  for (const e of required) {
    if (e.name === "search") return null;
    const opt = e.options?.[0];
    if (!opt) return null;
    out.push({ name: e.name, value: opt });
  }
  return out;
}

function catalogRequestUrl(base: string, cat: CatalogDef): string | null {
  const extras = requiredCatalogExtras(cat);
  if (extras === null) return null;
  if (extras.length === 0) return addonResourceUrl(base, `catalog/${cat.type}/${cat.id}.json`);
  const parts = extras.map((e) => `${encodeURIComponent(e.name)}=${encodeURIComponent(e.value)}`);
  return addonResourceUrl(base, `catalog/${cat.type}/${cat.id}/${parts.join("&")}.json`);
}

export function isCollectionCatalog(c: { type?: string; id?: string; name?: string }): boolean {
  const hay = `${c.type ?? ""} ${c.id ?? ""} ${c.name ?? ""}`;
  return /\bcollections\b/i.test(hay);
}

export function contentCatalogs(addon: Addon): CatalogDef[] {
  const hideAdult = adultContentHidden();
  if (hideAdult && isAdultInstallation(addon)) return [];
  return (addon.manifest.catalogs ?? []).filter(
    (c) =>
      c &&
      c.name &&
      c.type &&
      c.id &&
      !NON_CONTENT_TYPES.has(c.type.toLowerCase()) &&
      !(hideAdult && isAdultCatalog(c)),
  );
}

export function fetchCatalogRow(
  addon: Addon,
  cat: CatalogDef,
): Promise<CatalogLoad<AddonRow | null>> {
  if (adultContentHidden() && (isAdultInstallation(addon) || isAdultCatalog(cat)))
    return Promise.resolve({ value: null, ok: true });
  // Region-gated addons answer per Accept-Language, so a region or language
  // change must not be served the rows cached for the previous one.
  const lang = addonAcceptLanguage();
  return cachedCatalogRow(`${addon.transportUrl}|${cat.type}|${cat.id}|${lang ?? ""}`, () =>
    loadCatalogRow(addon, cat, lang),
  ).then((result) => {
    if (!result.value || !adultContentHidden()) return result;
    if (isAdultInstallation(addon) || isAdultCatalog(cat)) return { ...result, value: null };
    const metas = result.value.metas.filter(adultMetaVisible);
    return { ...result, value: metas.length ? { ...result.value, metas } : null };
  });
}

async function loadCatalogRow(
  addon: Addon,
  cat: CatalogDef,
  acceptLanguage: string | null,
): Promise<CatalogLoad<AddonRow | null>> {
  const base = addonBaseUrl(addon.transportUrl);
  const url = catalogRequestUrl(base, cat);
  if (!url) return { value: null, ok: true };
  const json = await fetchJsonWithTimeout(url, 8000, acceptLanguage);
  if (json === undefined) return { value: null, ok: false };
  try {
    const raw: Meta[] = (json as { metas?: Meta[] }).metas ?? [];
    if (raw.length === 0) return { value: null, ok: true };
    const origin = {
      id: addon.manifest.id,
      name: addon.manifest.name,
      logo: addon.manifest.logo,
      base,
    };
    const collection = isCollectionCatalog(cat);
    const metas: Meta[] = collapseEpisodeMetas(raw).map((m) => ({
      ...m,
      addonOrigin: origin,
      ...(collection ? { isCollection: true } : null),
    }));
    return {
      value: {
        key: `${addon.manifest.id}-${cat.type}-${cat.id}`,
        type: cat.type,
        name: cat.name,
        metas,
        more: { base, type: cat.type, id: cat.id, extras: requiredCatalogExtras(cat) ?? undefined },
      },
      ok: true,
    };
  } catch {
    return { value: null, ok: false };
  }
}

export function dedupeAddonRows(rows: AddonRow[], cap: number): AddonRow[] {
  const seen = new Set<string>();
  const deduped: AddonRow[] = [];
  for (const r of rows) {
    const key = normalizeName(r.name, r.type);
    if (seen.has(key)) continue;
    seen.add(key);
    deduped.push(r);
  }
  return deduped.slice(0, cap);
}

export async function loadAddonRows(
  authKey: string | null,
  opts: { dedup?: boolean; cap?: number; onFailed?: (failed: number) => void } = {},
): Promise<AddonRow[]> {
  const dedup = opts.dedup ?? true;
  const cap = opts.cap ?? (dedup ? MAX_ROWS : 200);
  const addons = await gatherCatalogAddons(authKey);
  const tasks = addons.flatMap((addon) => contentCatalogs(addon).map((cat) => ({ addon, cat })));
  const failure: CatalogLoad<AddonRow | null> = { value: null, ok: false };
  const results = await runLanes(tasks, CATALOG_LANES, (t) =>
    fetchCatalogRow(t.addon, t.cat).catch(() => failure),
  );
  let failed = 0;
  const rows: AddonRow[] = [];
  for (const result of results) {
    if (!result || !result.ok) {
      failed += 1;
      continue;
    }
    if (result.value) rows.push(result.value);
  }
  opts.onFailed?.(failed);
  return dedup ? dedupeAddonRows(rows, cap) : rows.slice(0, cap);
}

export async function fetchAddonMeta(base: string, type: string, id: string): Promise<Meta | null> {
  if (adultContentHidden() && isAdultTransport(base)) return null;
  const res = await fetchWithTimeout(
    addonResourceUrl(base, `meta/${type}/${encodeURIComponent(id)}.json`),
  );
  if (!res || !res.ok) return null;
  try {
    const json = await res.json();
    const meta = (json.meta ?? null) as Meta | null;
    return meta && adultMetaVisible(meta) ? meta : null;
  } catch {
    return null;
  }
}

export async function fetchAddonCatalogPage(
  base: string,
  type: string,
  id: string,
  skip: number,
  extras?: Array<{ name: string; value: string }>,
  options: { timeoutMs?: number; throwOnNetworkError?: boolean } = {},
): Promise<Meta[]> {
  const page = await loadAddonCatalogPage(base, type, id, skip, extras, options);
  if (page.failed && options.throwOnNetworkError) throw new Error("Catalog request failed");
  return page.metas;
}

/** `failed` tells an add-on that did not answer from one that has nothing to show. */
export async function loadAddonCatalogPage(
  base: string,
  type: string,
  id: string,
  skip: number,
  extras?: Array<{ name: string; value: string }>,
  options: { timeoutMs?: number; throwOnNetworkError?: boolean } = {},
): Promise<{ metas: Meta[]; failed: boolean }> {
  const empty = { metas: [], failed: false };
  if (adultContentHidden()) {
    if (isAdultTransport(base) || isAdultCatalog({ type, id })) return empty;
    const installed = loadInstalled().find((addon) => addonBaseUrl(addon.transportUrl) === base);
    if (installed && isAdultInstallation(installed)) return empty;
  }
  const parts: string[] = [];
  for (const e of extras ?? [])
    parts.push(`${encodeURIComponent(e.name)}=${encodeURIComponent(e.value)}`);
  if (skip > 0) parts.push(`skip=${skip}`);
  const seg = parts.length ? `/${parts.join("&")}` : "";
  const res = await fetchWithTimeout(
    addonResourceUrl(base, `catalog/${type}/${id}${seg}.json`),
    options.timeoutMs,
  );
  const order = extras?.find((e) => e.name === "harborOrder")?.value;
  if (!res?.ok) return { metas: [], failed: !!order || res?.status !== 404 };
  try {
    const json = await res.json();
    if (order) {
      if (json.harborOrder !== order)
        throw Error("The catalog did not confirm the requested order");
      if (res.status === 202)
        throw Object.assign(Error("Preparing catalog order"), {
          rankingProgress: Number(json.checked) || 0,
        });
      if (!Array.isArray(json.metas)) throw Error("Invalid sorted catalog");
    }
    return { metas: ((json.metas ?? []) as Meta[]).filter(adultMetaVisible), failed: false };
  } catch (error) {
    if (order || options.throwOnNetworkError) throw error;
    return { metas: [], failed: true };
  }
}

const DEFAULT_CATALOG_PAGE_SIZE = 20;

export function createAddonCatalogFetcher(
  cursor: AddonCatalogCursor,
  opts: { initialPageSize?: number; mapMeta?: (meta: Meta) => Meta } = {},
): (page: number, loaded?: number) => Promise<Meta[]> {
  let pageSize = opts.initialPageSize && opts.initialPageSize > 0 ? opts.initialPageSize : null;
  return async (page: number, loaded?: number): Promise<Meta[]> => {
    const step = pageSize ?? DEFAULT_CATALOG_PAGE_SIZE;
    const skip = loaded != null && loaded > 0 ? loaded : page <= 1 ? 0 : (page - 1) * step;
    const metas = await fetchAddonCatalogPage(
      cursor.base,
      cursor.type,
      cursor.id,
      skip,
      cursor.extras,
      {
        timeoutMs: cursor.extras?.some((e) => e.name === "harborOrder") ? 90_000 : 20_000,
        throwOnNetworkError: true,
      },
    );
    if (metas.length > 0 && pageSize == null) pageSize = metas.length;
    return opts.mapMeta ? metas.map(opts.mapMeta) : metas;
  };
}

const TMDB_PROVIDER_ID_PATTERNS: RegExp[] = [
  /^com\.aio\.metadata$/i,
  /tmdb/i,
  /^com\.stremio\.streaming-catalogs$/i,
];

export function hasTmdbProviderAddon(addons: Addon[]): boolean {
  return addons.some((a) => {
    const id = a.manifest?.id ?? "";
    const name = a.manifest?.name ?? "";
    return TMDB_PROVIDER_ID_PATTERNS.some((re) => re.test(id) || re.test(name));
  });
}
