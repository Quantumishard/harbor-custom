import type { SubResult, SubSearchQuery, SubtitleLoadMetadata } from "./types";
import { isGeneratedLangLabel } from "./language";
import { subtitleReleaseLabel } from "./release-label.ts";

function meaningfulRelease(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  if (!trimmed || trimmed.length <= 3 || !/[a-z0-9]{2}/i.test(trimmed)) return undefined;
  return trimmed;
}

const UPSTREAM_PROVIDERS: Array<[RegExp, string]> = [
  [/(?:^|[^a-z])sub[ ._-]*dl(?:[^a-z]|$)|subdl\.com|subdl\.strem\./i, "SubDL"],
  [/(?:^|[^a-z])sub[ ._-]*source(?:[^a-z]|$)|subsource\.(?:net|strem\.)/i, "Subsource"],
];

export function inferSubtitleUpstreamProvider(
  ...values: Array<string | null | undefined>
): string | undefined {
  for (const value of values) {
    if (!value) continue;
    for (const [pattern, label] of UPSTREAM_PROVIDERS) {
      if (pattern.test(value)) return label;
    }
  }
  return undefined;
}

export function subtitleFpsFromMetadata(
  explicit: number | string | null | undefined,
  ...labels: Array<string | null | undefined>
): number | undefined {
  const numeric = typeof explicit === "number" ? explicit : Number(explicit);
  if (Number.isFinite(numeric) && numeric >= 10 && numeric <= 120) return numeric;

  for (const label of labels) {
    const match = label?.match(
      /(?:^|[^\d])((?:1[0-9]|[2-9][0-9]|1[01][0-9])(?:\.\d{1,3})?)\s*fps\b/i,
    );
    const fps = Number(match?.[1]);
    if (Number.isFinite(fps) && fps >= 10 && fps <= 120) return fps;
  }
  return undefined;
}

/** A Stremio subtitle row's release: OpenSubtitles' `subtitleFileName`, else `m` (OpenSubtitles' is a match letter). */
export function subtitleRowRelease(row: {
  m?: string;
  subtitleFileName?: string;
}): string | undefined {
  return row.subtitleFileName?.trim() || row.m || undefined;
}

/** A Stremio subtitle row's frame rate: `fps`, else OpenSubtitles' `fpsMilli` in thousandths. */
export function subtitleRowFps(row: {
  fps?: number | string;
  fpsMilli?: number;
}): number | string | undefined {
  if (row.fps != null) return row.fps;
  return typeof row.fpsMilli === "number" && row.fpsMilli > 0 ? row.fpsMilli / 1000 : undefined;
}

export function providerLabel(r: Pick<SubResult, "source" | "title" | "upstreamProvider">): string {
  switch (r.source) {
    case "opensubtitles":
      return "OpenSubtitles";
    case "wyzie":
      return "Wyzie";
    case "subdl":
      return "SubDL";
    case "subsource":
      return "SubSource";
    case "podnapisi":
      return "Podnapisi";
    case "gestdown":
      return "Gestdown";
    case "jimaku":
      return "Jimaku";
    case "addon":
      if (r.upstreamProvider && r.title && r.upstreamProvider !== r.title) {
        return `${r.upstreamProvider} · ${r.title}`;
      }
      return r.upstreamProvider || r.title || "Addon";
    default:
      return r.source;
  }
}

export function releaseOf(r: Pick<SubResult, "source" | "title" | "release">): string | undefined {
  const rel = meaningfulRelease(r.release);
  if (rel) return rel;
  if (r.source === "addon") return undefined;
  const title = meaningfulRelease(r.title);
  return title || undefined;
}

function filenameFromUrl(url: string): string | undefined {
  try {
    const name = decodeURIComponent(url.split(/[?#]/)[0].split("/").pop() ?? "")
      .replace(/\.(srt|vtt|ass|ssa|sub|zip)$/i, "")
      .replace(/[._]+/g, " ")
      .trim();
    if (
      name.length > 3 &&
      /[a-z]{2}/i.test(name) &&
      !/^(subtitle|subtitles|download)$/i.test(name)
    ) {
      return name;
    }
  } catch {}
  return undefined;
}

export function subtitleTitleOf(
  r: Pick<
    SubResult,
    "source" | "title" | "displayTitle" | "release" | "url" | "upstreamProvider" | "label"
  >,
): string {
  return (
    releaseOf(r) ?? filenameFromUrl(r.url) ?? r.label?.trim() ?? r.displayTitle ?? providerLabel(r)
  );
}

export function subtitleLoadMetadataOf(result: SubResult): SubtitleLoadMetadata {
  return {
    format: result.format,
    encoding: result.encoding,
    release: releaseOf(result),
    provider: providerLabel(result),
    fps: result.fps,
    downloads: result.downloads,
    author: result.author,
    uploadedAt: result.uploadedAt,
    rating: result.rating,
    productionType: result.productionType,
    releaseType: result.releaseType,
    archive: result.archive,
    rawFilename: result.rawFilename,
    fileSize: result.fileSize,
    checksum: result.checksum,
    season: result.season,
    episode: result.episode,
    langConfirmed: result.langConfirmed,
    episodeConfirmed: result.episodeConfirmed,
    idConfirmed: result.idConfirmed,
    hearingImpaired: result.hearingImpaired,
    forced: result.forced,
    foreignOnly: result.foreignOnly,
    machineTranslated: result.machineTranslated,
    fromTrusted: result.fromTrusted,
    providerMatch: result.providerMatch,
    downloadAuth: result.downloadAuth,
    // A same-origin local-addon subtitle is not provider-downloaded content:
    // it must skip the public-network-only policy and may use local networking.
    ...(result.localTrusted === true ? { providerDerived: false, localTrusted: true } : {}),
    originalUrl: result.url,
    refreshable: result.source === "addon",
    // A generated offer ("Make Hindi") is an on-demand translation, not a file:
    // engines must only start one from an explicit pick.
    ...(result.source === "addon" && isGeneratedLangLabel(result.lang)
      ? { translation: true }
      : {}),
    subId: result.id,
  };
}

export function subtitleContextTitle(
  q: Pick<SubSearchQuery, "title" | "season" | "episode" | "filename">,
): string | undefined {
  const title = meaningfulRelease(q.title);
  const episode =
    q.season != null && q.episode != null
      ? `S${String(q.season).padStart(2, "0")}E${String(q.episode).padStart(2, "0")}`
      : undefined;
  const release = subtitleReleaseLabel(q.filename);
  const parts = [title, episode, release].filter(
    (part, index, all): part is string => Boolean(part) && all.indexOf(part) === index,
  );
  return parts.length > 0 ? parts.join(" · ") : undefined;
}

export function subtitleStreamDescriptor(
  stream:
    | {
        resolvedFilename?: string | null;
        title?: string | null;
        parsedTitle?: string | null;
        source?: string | null;
        resolution?: string | null;
        quality?: string | null;
        releaseGroup?: string | null;
      }
    | null
    | undefined,
): string | undefined {
  if (!stream) return undefined;
  const resolvedFilename = stream.resolvedFilename?.trim();
  if (resolvedFilename) return resolvedFilename;
  const parts = [
    stream.title,
    stream.parsedTitle,
    stream.source === "Other" ? null : stream.source,
    stream.resolution,
    stream.quality,
    stream.releaseGroup,
  ]
    .map((part) => part?.trim())
    .filter((part, index, all): part is string => Boolean(part) && all.indexOf(part) === index);
  return parts.length > 0 ? parts.join(" ") : undefined;
}

const FILE_URL_EXTENSION_RX =
  /\.(?:mkv|mp4|m4v|mov|avi|wmv|webm|ts|m2ts|mts|mpg|mpeg|flv|ogv|3gp|vob|divx|rmvb)$/i;

const PLAYLIST_EXTENSION_RX = /\.(?:m3u8|mpd)$/i;

/** Names a server gives any file or stream segment, so they say nothing about the release. */
const PLACEHOLDER_STEM_RX =
  /^(?:(?:video|stream|movie|file|media|play|playback|playlist|index|main|master|source|download|output|hls|init|proxy)(?:[-_]?(?:\d+[pk]?|[fu]?hd|sd))?|\d+[pk]?|(?:seg|segment|chunk|frag|fragment)\d*(?:[-_][a-z]*\d+)*)?$/i;

/** A JWT starts with "eyJ" in exactly this case; "Eyjafjallajokull" is a title. */
const JWT_PART_RX = /^eyJ/;
const UUID_RX = /[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}/i;
const LONG_HEX_RX = /^(?:0x)?[0-9a-f]{16,}$/i;
const COMPACT_RELEASE_RX = /s\d{2}e\d{2}|(?:480|576|720|1080|1440|2160)[pi]|[xh]26[45]/i;
const WORD_OR_NUMBER_RX = /[A-Z]?[a-z]+|[A-Z]+|\d+/g;

/** A token keeps switching between cases, letters and digits, while "TheLordOfTheRings" is made of words. */
function isGenerated(part: string): boolean {
  if (JWT_PART_RX.test(part) || LONG_HEX_RX.test(part)) return true;
  if (part.length < 20 || COMPACT_RELEASE_RX.test(part)) return false;
  const switches = part.match(/\d+[a-z]+/gi)?.length ?? 0;
  const pieces = part.match(WORD_OR_NUMBER_RX)?.length ?? 1;
  return switches >= 3 || part.length / pieces < 3;
}

/** Ids and tokens say nothing about the release. A token must also never reach the subtitle addons. */
function isOpaqueStem(stem: string): boolean {
  return UUID_RX.test(stem) || stem.split(/[^a-z0-9]+/i).some(isGenerated);
}

const URL_ORIGIN_RX = /^[a-z][a-z0-9+.-]*:\/\/[^/?#]*/i;

function lastPathPart(path: string): string {
  return path.split(/[\\/]/).pop()?.trim() ?? "";
}

/** Decodes each run of escapes on its own, so a stray percent sign leaves the rest readable. */
function decoded(part: string): string {
  return part.replace(/(?:%[0-9a-f]{2})+/gi, (run) => {
    try {
      return decodeURIComponent(run);
    } catch {
      return run;
    }
  });
}

function releaseName(name: string): string | undefined {
  // Only real extensions come off: "1917.x265" is a release name, not a numbered file.
  const stem = name.replace(FILE_URL_EXTENSION_RX, "").replace(PLAYLIST_EXTENSION_RX, "");
  return PLACEHOLDER_STEM_RX.test(stem) || isOpaqueStem(stem) ? undefined : name;
}

function videoNameFromUrl(url: string | null | undefined): string | undefined {
  const path = (url ?? "").replace(URL_ORIGIN_RX, "").split(/[?#]/, 1)[0];
  // Decoding can reveal a query, and a name that is still encoded can hide a private path.
  const plain = decoded(path).split(/[?#]/, 1)[0];
  if (/%[0-9a-f]{2}/i.test(plain)) return undefined;
  const last = lastPathPart(plain);
  return FILE_URL_EXTENSION_RX.test(last) ? releaseName(last) : undefined;
}

/** The playing file's real name for subtitle providers, which treat it as the exact release; never built from labels. */
export function subtitleStreamFilename(src: {
  url?: string | null;
  historyUrl?: string | null;
  streamRef?: { resolvedFilename?: string | null; filenameBuilt?: boolean } | null;
}): string | undefined {
  const built = src.streamRef?.filenameBuilt === true;
  const resolved = built ? null : src.streamRef?.resolvedFilename;
  // A download's path ends in the name Harbor built, while a server's URL still carries its own.
  const fromUrl = (url: string | null | undefined) =>
    built && !/^https?:/i.test(url ?? "") ? undefined : videoNameFromUrl(url);
  return releaseName(lastPathPart(resolved ?? "")) ?? fromUrl(src.historyUrl) ?? fromUrl(src.url);
}
