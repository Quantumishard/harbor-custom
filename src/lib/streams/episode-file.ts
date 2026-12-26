export type EpisodeHint = { season: number | null; episode: number | null };
import { compareFileIdentity, type SelectionContext } from "./selection";
import type { DebridSlug } from "./types";
import {
  episodeSpanContains,
  hasRejectedEpisodeSpan,
  parseEpisodeSpan,
  type EpisodeSpan,
} from "@/lib/episode-span";

const VIDEO_EXT_RE = /\.(mkv|mp4|avi|mov|m4v|webm|ts|flv|wmv|m2ts|mpg|mpeg|ogv|3gp)(\?|#|$)/i;
const SEASON_DIR_RE = /^(?:season|s)[ ._-]*0*(\d{1,3})$/i;
const BARE_EPISODE_RE = /^(?:e|ep|episode)?[ ._-]*0*(\d{1,4})(?=$|[ ._-])/i;

function pathSegments(name: string): string[] {
  return name.split(/[\\/]/).filter(Boolean);
}

function baseName(name: string): string {
  return pathSegments(name).pop() ?? name;
}

// A bare `03.mkv` / `E03.mkv` names an episode only directly inside a `Season 2` / `S02` folder.
export function fileEpisodeSpan(name: string): EpisodeSpan | null {
  const segments = pathSegments(name);
  const base = segments.pop() ?? name;
  const span = parseEpisodeSpan(base);
  if (span) return span;
  // A rejected range or multi-token notation must not be rescued by the season
  // folder plus a bare basename.
  if (isRejectedEpisodeNotation(base)) return null;
  const bare = BARE_EPISODE_RE.exec(base.replace(/\.[a-z0-9]{2,4}$/i, ""));
  const seasonDir = SEASON_DIR_RE.exec((segments[segments.length - 1] ?? "").trim());
  if (!bare || !seasonDir) return null;
  const season = Number(seasonDir[1]);
  const episode = Number(bare[1]);
  return season > 0 && episode > 0 ? { season, episode, episodeEnd: episode } : null;
}

export function episodeFileRegex(season: number, episode: number): RegExp {
  const s = String(season).padStart(2, "0");
  const e = String(episode).padStart(2, "0");
  return new RegExp(
    `s0*${season}[^0-9]?e0*${episode}(?![0-9])|(?<![A-Za-z0-9])${s}${e}(?![0-9])|\\b${season}x0*${episode}(?![0-9])`,
    "i",
  );
}

export function episodeVariantMatch(text: string, season: number | null, episode: number): boolean {
  const span = parseEpisodeSpan(text);
  if (span && season != null) return episodeSpanContains(span, season, episode);
  if (isRejectedEpisodeNotation(text)) return false;
  if (season != null && episodeFileRegex(season, episode).test(text)) return true;
  if (
    season != null &&
    new RegExp(`season\\s*0*${season}\\s*(?:episode|ep|e)\\s*0*${episode}(?![0-9])`, "i").test(text)
  ) {
    return true;
  }
  const hasSeasonToken =
    season == null ||
    new RegExp(`(?:^|[^a-z0-9])(?:s0*${season}|season\\s*0*${season})(?![0-9])`, "i").test(text);
  return hasSeasonToken && new RegExp(`(?:^|[^a-z0-9])e0*${episode}(?![0-9])`, "i").test(text);
}

export function matchEpisodeFileIndex(names: string[], hint: EpisodeHint | undefined): number {
  if (!hint || hint.season == null || hint.episode == null) return -1;
  const re = episodeFileRegex(hint.season, hint.episode);
  // A bare "2024" is a year as often as S20E24, so a file that names the episode wins.
  let compact = -1;
  for (let i = 0; i < names.length; i++) {
    const name = names[i] ?? "";
    if (!VIDEO_EXT_RE.test(name)) continue;
    const span = fileEpisodeSpan(name);
    if (span) {
      if (episodeSpanContains(span, hint.season, hint.episode)) return i;
      continue;
    }
    if (compact >= 0 || isRejectedEpisodeNotation(name)) continue;
    if (re.test(baseName(name))) compact = i;
  }
  return compact;
}

export type EpisodeFilePick<T> =
  | { ok: true; file: T }
  | { ok: false; code: "no-video-file" | "episode-unconfirmed" | "exact-file-unavailable" };

export type EpisodeFileFields<T> = {
  name: (file: T) => string;
  size: (file: T) => number;
  isVideo: (name: string) => boolean;
  /** Torrent-relative path when the provider lists one; defaults to `name`. */
  path?: (file: T) => string;
  /** The provider's stable file id, when its listing exposes one. */
  id?: (file: T) => string | undefined;
};

export function isSeriesHint(
  hint: EpisodeHint | undefined,
): hint is { season: number; episode: number } {
  return hint != null && hint.season != null && hint.episode != null;
}

const EXPLICIT_EPISODE_RE = /(?:^|[^a-z0-9])s(\d{1,3})[ ._-]*e(\d{1,4})(?!\d)/i;
const EXPLICIT_EPISODE_TOKEN_RE = /(?:^|[^a-z0-9])s\d{1,3}[ ._-]*e\d{1,4}(?!\d)/gi;

function explicitEpisode(name: string): { season: number; episode: number } | null {
  const match = EXPLICIT_EPISODE_RE.exec(baseName(name));
  if (!match) return null;
  return { season: Number(match[1]), episode: Number(match[2]) };
}

/**
 * A range the span parser rejected (e.g. `S01E01-E04`, `1x02-05`,
 * `S01E01-S02E02`) names no single episode we can trust. Matching it by the
 * loose token regex would play the wrong file, so the notation is treated as
 * evidence for none of them.
 */
function isRejectedEpisodeNotation(name: string): boolean {
  const base = baseName(name);
  if (parseEpisodeSpan(base)) return false;
  if (hasRejectedEpisodeSpan(base)) return true;
  const tokens = base.match(EXPLICIT_EPISODE_TOKEN_RE) ?? [];
  return tokens.length >= 2;
}

/**
 * A valid standalone `S00E..` special is usable evidence for its own file, but
 * it must not make an absolute-numbered batch look numbered. A rejected range
 * (`S00E01-S01E02`) is not a standalone special: it stays a contradiction.
 */
function isStandaloneSpecial(name: string): boolean {
  if (isRejectedEpisodeNotation(name)) return false;
  const explicit = explicitEpisode(name);
  return explicit != null && explicit.season === 0;
}

/**
 * Episode evidence that may make a release "numbered". A valid season-0
 * special (`S00E01`) is still a usable file, but an absolute-numbered batch
 * such as `[Grp] Show - 01..12` plus `Specials/... S00E01` must stay
 * unnumbered so the indexed `- 05` can play as season 1 episode 5.
 */
function hasNumberedEpisodeEvidence(name: string): boolean {
  if (isRejectedEpisodeNotation(name)) return true;
  if (fileEpisodeSpan(name) != null) return true;
  const explicit = explicitEpisode(name);
  return explicit != null && explicit.season > 0;
}

/**
 * Positive absolute-episode evidence for one candidate: a bare episode number
 * (`Show - 05`, `E05`) that may stand in for the requested episode. A season-0
 * special may only be ignored while reading a batch when the candidate itself
 * carries this evidence, so a sibling `Bonus.mkv` cannot borrow its exemption.
 */
function hasAbsoluteEpisodeEvidence(name: string, episode: number): boolean {
  if (!Number.isInteger(episode) || episode <= 0) return false;
  const base = baseName(name).replace(/\.[a-z0-9]{2,4}$/i, "");
  const number = `0*${episode}(?:v\\d{1,2})?`;
  // The whole basename is the episode number (`05`, `E05`, `05v2`).
  if (new RegExp(`^(?:e|ep|episode)?[ ._-]*${number}$`, "i").test(base)) return true;
  // An explicit episode token (`Show.E05.mkv`, `Show Episode 5`, `E05v2`).
  if (new RegExp(`(?:^|[^a-z0-9])(?:e|ep|episode)[ ._-]*${number}(?![0-9a-z])`, "i").test(base))
    return true;
  // A batch's ` - 05` suffix (`[Grp] Show - 05.mkv`, `- 05v2`); a
  // parenthesised or embedded number is not episode syntax.
  if (new RegExp(`(?:^|[ ._])-+[ ._-]*${number}(?![0-9a-z])`, "i").test(base)) return true;
  // A numbered token after `#` (`Show #05`) or whitespace (`Show 05 [1080p]`).
  if (new RegExp(`(?:^|[^a-z0-9])#${number}(?![0-9a-z])`, "i").test(base)) return true;
  // A bare year (`Show 2024`) or a decimal (`Show 5.1 AAC`) is metadata, not
  // episode syntax; the delimiter must be whitespace/bracket, never a dot.
  if (episode >= 1900 && episode <= 2099) return false;
  return new RegExp(` ${number}(?=$|[ _\\[])`, "i").test(base);
}

export type EpisodeFileMatch = "match" | "mismatch" | "unknown";

/**
 * Episode evidence for one listed/identity filename against a request. A
 * rejected range or another explicit episode is a contradiction; a file with
 * no episode evidence at all is merely unknown.
 */
export function episodeFileMatch(
  name: string,
  season: number | null | undefined,
  episode: number | null | undefined,
): EpisodeFileMatch {
  if (season == null || episode == null) return "unknown";
  const span = fileEpisodeSpan(name);
  if (span) return episodeSpanContains(span, season, episode) ? "match" : "mismatch";
  if (isRejectedEpisodeNotation(name)) return "mismatch";
  const explicit = explicitEpisode(name);
  if (explicit) {
    return explicit.season === season && explicit.episode === episode ? "match" : "mismatch";
  }
  return "unknown";
}

/**
 * A restored exact-file selection for a series must prove it covers the
 * episode being opened; a pack hash is shared by every episode. Movies keep
 * their unconstrained restore.
 */
export function restoredSelectionCoversEpisode(
  selection: SelectionContext,
  hint: EpisodeHint | undefined,
): boolean {
  if (!isSeriesHint(hint) || selection.mediaKind !== "series") return true;
  const expected = selection.expected;
  if (expected) {
    const last = expected.episodeEnd ?? expected.episode;
    return (
      expected.season === hint.season && hint.episode >= expected.episode && hint.episode <= last
    );
  }
  const name = selection.file?.torrentPath ?? selection.file?.name ?? "";
  // A provider-id-only series selection proves nothing about which episode its
  // file is, so a request with coordinates must not reuse it.
  if (!name) return false;
  return episodeFileMatch(name, hint.season, hint.episode) === "match";
}

function namesOtherEpisode(name: string, season: number, episode: number): boolean {
  const span = fileEpisodeSpan(name);
  if (span) return !episodeSpanContains(span, season, episode);
  // A rejected range names no trustworthy episode, so it cannot stand in for one.
  if (isRejectedEpisodeNotation(name)) return true;
  // parseEpisodeSpan rejects season 0, but an explicit S00E04 still names a
  // different episode from an S00E03 request.
  const explicit = explicitEpisode(name);
  if (explicit) return explicit.season !== season || explicit.episode !== episode;
  return false;
}

export function pickEpisodeFile<T>(
  files: T[],
  fileIdx: number | undefined,
  hint: EpisodeHint | undefined,
  fields: EpisodeFileFields<T>,
  fileName?: string,
  selection?: SelectionContext,
  /** The provider answering this listing; a stored file id only means something to it. */
  provider?: DebridSlug,
  /** The torrent that owns this listing; an identity from another torrent is invalid. */
  infoHash?: string,
): EpisodeFilePick<T> {
  // The caller's hint wins; the selection context is the verified fallback.
  const effectiveHint = isSeriesHint(hint) ? hint : (selection?.expected ?? hint);
  const series = isSeriesHint(effectiveHint);
  if (files.length === 0) {
    if (selection?.scope === "file") return { ok: false, code: "exact-file-unavailable" };
    if (selection?.mediaKind === "series" || selection?.scope === "episode") {
      return { ok: false, code: "episode-unconfirmed" };
    }
    return { ok: false, code: "no-video-file" };
  }
  const declaredName = fileName || selection?.file?.name;
  const pathOf = (f: T) => (fields.path ?? fields.name)(f);
  const paths = files.map(pathOf);

  // An exact-file request never substitutes another file: no episode match, no largest.
  if (selection?.scope === "file") {
    const requested = selection.file;
    if (!requested) return { ok: false, code: "exact-file-unavailable" };
    const matches = files.filter(
      (file) =>
        compareFileIdentity(
          requested,
          {
            infoHash,
            provider,
            providerFileId: fields.id?.(file),
            torrentPath: pathOf(file),
            name: fields.name(file),
            sizeBytes: fields.size(file),
          },
          { provider, listingPaths: paths },
        ) === "match",
    );
    if (matches.length !== 1) return { ok: false, code: "exact-file-unavailable" };
    const file = matches[0];
    if (!fields.isVideo(fields.name(file))) {
      return { ok: false, code: "exact-file-unavailable" };
    }
    return { ok: true, file };
  }

  // A series with no episode coordinates still has exactly one choice when the
  // listing has a single video: a lone video is safe to play.
  if (selection?.mediaKind === "series" && !series) {
    const videos = files.filter((f) => fields.isVideo(fields.name(f)));
    if (videos.length === 1) {
      return { ok: true, file: videos[0] };
    }
    return { ok: false, code: "episode-unconfirmed" };
  }
  // A movie keeps the addon's index when its name gives no answer; a series is matched by episode instead.
  const idx = providerFileIndex(paths, fileIdx, declaredName) ?? (series ? undefined : fileIdx);
  const indexed = idx != null ? files[idx] : undefined;
  if (indexed) {
    const name = fields.name(indexed);
    const path = pathOf(indexed);
    if (!series || (fields.isVideo(name) && matchEpisodeFileIndex([path], effectiveHint) === 0)) {
      return { ok: true, file: indexed };
    }
  }
  const videos = files.filter((f) => fields.isVideo(fields.name(f)));
  const pool = videos.length > 0 ? videos : files;
  const mi = matchEpisodeFileIndex(pool.map(pathOf), effectiveHint);
  if (mi >= 0) return { ok: true, file: pool[mi] };
  if (!series) {
    return { ok: true, file: pool.slice().sort((a, b) => fields.size(b) - fields.size(a))[0] };
  }
  // Absolute-numbered and single-episode releases name no season, so a lone video or
  // an entirely unnumbered release still counts. A season-0 special may be ignored
  // only when the candidate itself carries absolute-episode evidence; otherwise a
  // sibling `Bonus.mkv` could borrow the special's exemption. An arbitrary unnumbered
  // file inside a pack whose siblings name episodes is not evidence for this episode.
  const numbered = videos.filter((f) => hasNumberedEpisodeEvidence(pathOf(f)));
  const hasSpecial = videos.some((f) => isStandaloneSpecial(pathOf(f)));
  const unnumberedReleaseFor = (file: T) => {
    if (videos.length === 1) return true;
    if (numbered.length > 0) return false;
    return !hasSpecial || hasAbsoluteEpisodeEvidence(pathOf(file), effectiveHint.episode);
  };
  const plausible = (f: T) => {
    const name = fields.name(f);
    const path = pathOf(f);
    return (
      unnumberedReleaseFor(f) &&
      fields.isVideo(name) &&
      !isRejectedEpisodeNotation(path) &&
      !namesOtherEpisode(path, effectiveHint.season, effectiveHint.episode)
    );
  };
  if (indexed && plausible(indexed)) return { ok: true, file: indexed };
  if (videos.length === 1 && plausible(videos[0])) return { ok: true, file: videos[0] };
  return { ok: false, code: "episode-unconfirmed" };
}

/**
 * Addons sometimes send one file index for every episode of a season pack.
 * When the file at `chosen` is named as a different episode and another file
 * names the requested one, use that file. Otherwise keep the addon's choice,
 * unless `failClosed` asks for `-1` when no alternate names the request.
 */
export function correctedEpisodeFileIndex(
  names: string[],
  chosen: number,
  hint: EpisodeHint | undefined,
  failClosed = false,
): number {
  if (!hint || hint.season == null || hint.episode == null) return chosen;
  const span = fileEpisodeSpan(names[chosen] ?? "");
  if (!span || episodeSpanContains(span, hint.season, hint.episode)) return chosen;
  const match = matchEpisodeFileIndex(names, hint);
  if (match >= 0) return match;
  return failClosed ? -1 : chosen;
}

function torrentPath(name: string): string {
  return name.normalize("NFC").replace(/\\/g, "/").replace(/^\/+/, "");
}

/**
 * Coverage for the player and watched state. A release label may describe a
 * range (`S01E01-E04`), but completing one selected file must not mark every
 * episode in that label watched. Only a selected physical file that actually
 * spans episodes widens the coverage.
 */
export function playbackEpisodeSpan(
  season: number | null | undefined,
  episode: number | null | undefined,
  fileName?: string | null,
): EpisodeSpan | undefined {
  if (season == null || episode == null) return undefined;
  const span = fileName ? fileEpisodeSpan(fileName) : null;
  if (span && span.season === season && episode >= span.episode && episode <= span.episodeEnd) {
    return span;
  }
  return { season, episode, episodeEnd: episode };
}

/**
 * Only a path the resolver actually selected proves which episode is playing.
 * A direct addon URL or YouTube result carries an addon-provided label, not a
 * verified file, so neither may widen watched coverage.
 */
export function verifiedPlaybackFileName(
  via: string,
  filename?: string | null,
): string | undefined {
  // Direct and YouTube names are addon labels, not files. A completed download's
  // basename can embed the release label, so it stays display-only until it
  // carries the original selected-file metadata.
  if (via === "direct" || via === "youtube" || via === "local-download") return undefined;
  return filename ?? undefined;
}

/** True when both name the same torrent file: equal, or one is the other's path tail after a `/`. */
export function sameTorrentFile(a: string, b: string): boolean {
  const x = torrentPath(a);
  const y = torrentPath(b);
  if (!x || !y) return false;
  return x === y || x.endsWith(`/${y}`) || y.endsWith(`/${x}`);
}

// fileIdx counts the torrent's files, not this listing's; undefined when the declared name matches no listed file or several.
export function providerFileIndex(
  names: string[],
  fileIdx: number | undefined,
  fileName: string | undefined,
): number | undefined {
  if (!fileName) return fileIdx;
  let found = -1;
  for (let i = 0; i < names.length; i++) {
    if (!sameTorrentFile(names[i] ?? "", fileName)) continue;
    if (found >= 0) return undefined;
    found = i;
  }
  return found >= 0 ? found : undefined;
}
