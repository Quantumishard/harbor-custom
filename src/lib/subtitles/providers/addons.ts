import { addonBaseUrl, addonResourceUrl } from "@/lib/addon-url";
import { addonAccepts, type Addon } from "@/lib/addons";
import { isLocalNetworkUrl } from "@/lib/local-network";
import { safeFetch as fetch, safeFetchLocal } from "@/lib/safe-fetch";
import { dlog } from "@/lib/debug";
import type { SubResult, SubSearchQuery } from "../types";
import { isPlausibleLang, langScore, normalizeLang } from "../language";
import { withSubtitleTimeout } from "../autoload";
import {
  classifyProviderSubtitleMetadata,
  type ProviderSubtitleFlags,
} from "../provider-classification";
import { isLocalAddonSubtitleUrl, isSafeProviderSubtitleUrl } from "../provider-url";
import {
  inferSubtitleUpstreamProvider,
  subtitleContextTitle,
  subtitleFpsFromMetadata,
  subtitleRowFps,
  subtitleRowRelease,
} from "../provider-label";

type RawAddonSub = ProviderSubtitleFlags & {
  id?: string;
  url: string;
  lang: string;
  m?: string;
  subtitleFileName?: string;
  SubFormat?: string;
  encoding?: string;
  fps?: number | string;
  fpsMilli?: number;
  author?: string;
  uploader?: string;
  provider?: string;
  source?: string;
  name?: string;
  label?: string;
  addon?: string;
};

function transportBase(transportUrl: string): string {
  return addonBaseUrl(transportUrl);
}

function contentId(q: SubSearchQuery): string | null {
  const base =
    q.stremioId?.trim() ||
    (q.imdbId ? (q.imdbId.startsWith("tt") ? q.imdbId : `tt${q.imdbId}`) : "");
  if (!base) return null;
  const isEpisode = q.season != null && q.episode != null;
  if (isEpisode && !/:\d+:\d+$/.test(base)) {
    return `${base}:${q.season}:${q.episode}`;
  }
  return base;
}

const PREFIX_PRIORITY = ["kitsu", "mal", "anidb", "anilist", "tt", "tmdb"];

function idPriority(id: string): number {
  for (let i = 0; i < PREFIX_PRIORITY.length; i++) {
    if (id.startsWith(PREFIX_PRIORITY[i])) return i;
  }
  return 999;
}

function declaresSubtitles(addon: Addon): boolean {
  const resources = addon.manifest?.resources ?? [];
  return resources.some((r) =>
    typeof r === "string" ? r === "subtitles" : r.name === "subtitles",
  );
}

function pickAddonId(
  addon: Addon,
  type: string,
  q: SubSearchQuery,
  fallback: string | null,
): string | null {
  const candidates = [...(q.candidateIds ?? [])].sort((a, b) => idPriority(a) - idPriority(b));
  for (const id of candidates) {
    if (addonAccepts(addon, "subtitles", type, id)) return id;
  }
  if (fallback && addonAccepts(addon, "subtitles", type, fallback)) return fallback;
  if (!declaresSubtitles(addon)) return null;
  const best = candidates.find((id) => id.startsWith("tt")) ?? fallback ?? candidates[0] ?? null;
  if (best) {
    dlog(
      `[addons] ${addon.manifest.name} manifest does not advertise ${type}/${best}, asking anyway`,
    );
  }
  return best;
}

/** The Stremio subtitles extra for the playing file: `/videoHash=…&videoSize=…&filename=…`, or "". */
export function extraSegment(q: SubSearchQuery): string {
  const parts: string[] = [];
  if (q.videoHash) parts.push(`videoHash=${encodeURIComponent(q.videoHash)}`);
  if (q.videoSize != null) parts.push(`videoSize=${q.videoSize}`);
  if (q.filename) parts.push(`filename=${encodeURIComponent(q.filename)}`);
  return parts.length > 0 ? `/${parts.join("&")}` : "";
}

async function fetchAddonSubtitles(
  url: string,
  addonName: string,
  doFetch: typeof fetch = fetch,
): Promise<RawAddonSub[]> {
  dlog(`[addons] Fetching subtitles from ${addonName}`);
  const res = await doFetch(url, { headers: { Accept: "application/json" } });
  if (!res.ok) {
    dlog(`[addons] ${addonName} returned ${res.status}`);
    return [];
  }
  const data = (await res.json()) as { subtitles?: RawAddonSub[] };
  const subtitles = Array.isArray(data?.subtitles) ? data.subtitles : [];
  dlog(`[addons] ${addonName} returned ${subtitles.length} subtitles`);
  return subtitles;
}

function isUsable(row: RawAddonSub, addonBase: string): boolean {
  if (!row.url || !isPlausibleLang(row.lang)) return false;
  return isLocalAddonSubtitleUrl(row.url, addonBase) || isSafeProviderSubtitleUrl(row.url);
}

/** A hash, a name or one of several ids can narrow a reply to other languages, so only rows the user can read count. */
function isEnough(rows: RawAddonSub[], addonBase: string, langs: string[]): boolean {
  return rows.some((row) => isUsable(row, addonBase) && langScore(row.lang, langs) >= 0);
}

/** How long plain rows wait for the file-matched answer once they are in. */
export const HINTED_GRACE_MS = 3_000;
const OTHER_IDS_GRACE_MS = 3_000;

async function callOne(
  addon: Addon,
  type: string,
  id: string,
  extra: string,
  langs: string[],
  timeoutMs: number,
  keepFallback: (rows: RawAddonSub[]) => void,
  plainFallback: boolean,
): Promise<RawAddonSub[]> {
  const base = transportBase(addon.transportUrl);
  const url = addonResourceUrl(base, `subtitles/${type}/${id}${extra}.json`);
  // A self-hosted addon lives on loopback, which the guarded bridge fetch
  // rejects outright ("blocked internal target"). Only a URL the user installed
  // themselves opts into local networking, so public addons keep the
  // DNS-rebinding guard.
  const doFetch = isLocalNetworkUrl(base) ? safeFetchLocal : fetch;
  const startedAt = Date.now();
  const enough = (rows: RawAddonSub[]) => isEnough(rows, base, langs);
  try {
    if (!extra) {
      return await fetchAddonSubtitles(url, addon.manifest.name, doFetch);
    }

    const hinted = fetchAddonSubtitles(url, addon.manifest.name, doFetch).catch(() => []);
    if (!plainFallback) return await hinted;
    const fallbackDelay = Math.min(4_000, Math.max(1_500, Math.floor(timeoutMs / 3)));
    const early = await withSubtitleTimeout(hinted, Math.min(fallbackDelay, timeoutMs), []);
    if (enough(early) || Date.now() - startedAt >= timeoutMs) return early;

    // Bare rows wait HINTED_GRACE_MS for the file-matched answer, which replaces them only if it is enough.
    const bareUrl = addonResourceUrl(base, `subtitles/${type}/${id}.json`);
    dlog(`[addons] ${addon.manifest.name} retrying without stream hints`);
    const bare = fetchAddonSubtitles(bareUrl, addon.manifest.name, doFetch).catch(() => []);
    void hinted.then(keepFallback);
    void bare.then(keepFallback);
    return await Promise.race([
      hinted.then((rows) => {
        if (enough(rows)) return rows;
        const all = bare.then((plain) => [...rows, ...plain]);
        // Rows the user can load must not wait out a plain request that hangs.
        return rows.some((row) => isUsable(row, base))
          ? withSubtitleTimeout(all, HINTED_GRACE_MS, rows)
          : all;
      }),
      bare.then((rows) =>
        rows.length > 0
          ? withSubtitleTimeout(
              hinted.then((matched) => (enough(matched) ? matched : [...matched, ...rows])),
              HINTED_GRACE_MS,
              rows,
            )
          : hinted,
      ),
    ]);
  } catch {
    dlog(`[addons] ${addon.manifest.name} request failed`);
    return [];
  }
}

export async function searchAddons(
  addons: Addon[],
  q: SubSearchQuery,
  timeoutMs: number,
  plainFallback = true,
): Promise<SubResult[]> {
  dlog(`[addons] searchAddons called with ${addons.length} addons`);

  const fallbackId = contentId(q);
  if (!fallbackId && (q.candidateIds ?? []).length === 0) {
    dlog("[addons] No content ID, returning empty");
    return [];
  }

  const type = q.episode != null ? "series" : (q.type ?? "movie");
  dlog(
    `[addons] Candidate IDs: ${(q.candidateIds ?? []).join(", ") || "(none)"}, fallback: ${fallbackId}, Type: ${type}`,
  );

  const targets = addons
    .map((addon) => ({ addon, id: pickAddonId(addon, type, q, fallbackId) }))
    .filter((t): t is { addon: Addon; id: string } => {
      if (t.id == null) {
        dlog(`[addons] ${t.addon.manifest.name} does NOT accept any id for ${type}`);
      }
      return t.id != null;
    });
  dlog(`[addons] === Filtered subtitle addons: ${targets.length} of ${addons.length} ===`);
  if (targets.length > 0) {
    dlog(
      `[addons] Accepting addons: ${targets.map((t) => `${t.addon.manifest.name}→${t.id}`).join(", ")}`,
    );
  }
  if (targets.length === 0) {
    dlog("[addons] No subtitle addons accept this content");
    return [];
  }

  const extra = extraSegment(q);
  const settled = await Promise.all(
    targets.map(async ({ addon, id }) => {
      // Broad manifests often accept Kitsu ids their server has little or nothing for, so the mapped episode is asked too.
      const alternatives = [...new Set([id, ...(q.candidateIds ?? [])])]
        .filter(
          (candidate) => candidate === id || addonAccepts(addon, "subtitles", type, candidate),
        )
        .sort(
          (a, b) =>
            (a === id ? -1 : a.startsWith("tt") ? 0 : 1) -
            (b === id ? -1 : b.startsWith("tt") ? 0 : 1),
        )
        .slice(0, 3);
      const langs = q.langs ?? [];
      const base = transportBase(addon.transportUrl);
      const result: RawAddonSub[] = [];
      let deadline = Date.now() + timeoutMs;
      for (const candidate of alternatives) {
        const remaining = deadline - Date.now();
        if (remaining <= 0) break;
        const arrived: RawAddonSub[] = [];
        const reply = await withSubtitleTimeout<RawAddonSub[] | null>(
          callOne(
            addon,
            type,
            candidate,
            extra,
            langs,
            remaining,
            (rows) => arrived.push(...rows),
            plainFallback,
          ),
          remaining,
          null,
        );
        result.push(...(reply ?? arrived));
        if (isEnough(result, base, langs)) break;
        // Rows the user can load are held back only OTHER_IDS_GRACE_MS for ids that may have their language.
        if (result.some((row) => isUsable(row, base)))
          deadline = Math.min(deadline, Date.now() + OTHER_IDS_GRACE_MS);
      }
      dlog(`[addons] ${addon.manifest.name}: ${result.length} subtitles`);
      return result;
    }),
  );

  const out: SubResult[] = [];
  const displayTitle = subtitleContextTitle(q);
  settled.forEach((subs, i) => {
    const addonName = targets[i].addon.manifest.name;
    const addonBase = transportBase(targets[i].addon.transportUrl);
    for (let idx = 0; idx < subs.length; idx++) {
      const s = subs[idx];
      if (!isUsable(s, addonBase)) continue;
      const localTrusted = isLocalAddonSubtitleUrl(s.url, addonBase);
      // Include addon name and index to ensure unique IDs across different addons
      const uniqueId = s.id
        ? `${addonName.toLowerCase().replace(/[^a-z0-9]/g, "-")}-${s.id}`
        : `${addonName.toLowerCase().replace(/[^a-z0-9]/g, "-")}-${idx}`;
      const classification = classifyProviderSubtitleMetadata(s, [s.m, s.name, s.id, s.url]);
      out.push({
        id: uniqueId,
        url: s.url,
        lang: normalizeLang(s.lang),
        title: addonName,
        displayTitle,
        label: s.label?.trim() || undefined,
        source: "addon",
        format: (s.SubFormat?.toLowerCase() as SubResult["format"]) || undefined,
        encoding: typeof s.encoding === "string" ? s.encoding.trim() || undefined : undefined,
        release: subtitleRowRelease(s),
        fps: subtitleFpsFromMetadata(subtitleRowFps(s), s.m),
        author: s.author?.trim() || s.uploader?.trim() || undefined,
        ...classification,
        ...(localTrusted ? { localTrusted: true } : {}),
        upstreamProvider: inferSubtitleUpstreamProvider(
          s.provider,
          s.source,
          s.name,
          s.addon,
          s.id,
          s.url,
        ),
      });
    }
  });

  dlog(`[addons] Total addon results: ${out.length}`);
  return out;
}
