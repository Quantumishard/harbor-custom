import type { EpisodeHint } from "./episode-file";
import type { DebridSlug, ParsedStream, ScoredStream } from "./types";

export type MediaKind = "movie" | "series";
/**
 * How the request identifies what to play:
 * - `title`: the title's main file; movie rules may still pick the largest.
 * - `file`: one exact file; never substitute another.
 * - `episode`: an episode inside the torrent, matched by its file.
 *
 * Unconstrained movie selection is `title`, not `file`: a source row can be
 * just a hash, and claiming exact-file intent there would fail closed later.
 */
export type SelectionScope = "title" | "file" | "episode";
export type SelectionProvenance = "manual" | "verified" | "addon-index" | "pack" | "fallback";
export type ExpectedEpisode = { season: number; episode: number; episodeEnd?: number | null };
export type FileIdentity = {
  infoHash: string;
  /** The provider that supplied this verified identity, when one did. */
  provider?: DebridSlug;
  providerFileId?: string;
  torrentPath?: string;
  fileIdx?: number;
  sizeBytes?: number;
  name?: string;
};
export type SelectionContext = {
  mediaKind: MediaKind;
  scope: SelectionScope;
  provenance: SelectionProvenance;
  expected?: ExpectedEpisode;
  file?: FileIdentity;
};

export type IdentityMatch = "match" | "mismatch" | "unknown";
export type IdentityInput = {
  infoHash?: string;
  provider?: DebridSlug;
  providerFileId?: string;
  torrentPath?: string;
  fileIdx?: number;
  sizeBytes?: number;
  name?: string;
};
export type IdentityCompareOptions = {
  /** The provider whose listing the candidate came from. */
  provider?: DebridSlug;
  /** Normalized torrent paths of the whole listing, for basename uniqueness. */
  listingPaths?: string[];
};

function identityText(value?: string): string | undefined {
  if (typeof value !== "string") return undefined;
  const text = value.trim();
  return text ? text : undefined;
}

function identitySize(value?: number): number | undefined {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : undefined;
}

/** A blank path/name and a non-finite size are absent, not evidence. */
export function normalizedIdentityPath(value?: string): string | undefined {
  const text = identityText(value);
  if (!text) return undefined;
  return text
    .normalize("NFC")
    .replace(/\\/g, "/")
    .replace(/^\.?\//, "")
    .replace(/\/+/g, "/")
    .replace(/\/+$/, "");
}

function identityBasename(path: string): string {
  const at = path.lastIndexOf("/");
  return at < 0 ? path : path.slice(at + 1);
}

function hasDirectory(path: string): boolean {
  return path.includes("/");
}

/** Normalize the path field first, then fall back to the name when it is blank. */
function preferredIdentityPath(identity: IdentityInput): string | undefined {
  return normalizedIdentityPath(identity.torrentPath) ?? normalizedIdentityPath(identity.name);
}

function comparePathEvidence(
  requestedPath: string | undefined,
  candidatePath: string | undefined,
  listingPaths: string[] | undefined,
): IdentityMatch {
  const requested = normalizedIdentityPath(requestedPath);
  const candidate = normalizedIdentityPath(candidatePath);
  if (!requested || !candidate) return "unknown";
  if (requested === candidate) return "match";
  const requestedFull = hasDirectory(requested);
  const candidateFull = hasDirectory(candidate);
  if (!requestedFull && !candidateFull) return "mismatch";
  if (requestedFull && candidateFull) return "mismatch";
  const requestedBase = identityBasename(requested);
  const candidateBase = identityBasename(candidate);
  if (requestedBase !== candidateBase) return "mismatch";
  // The requested full path may only trust a basename candidate when that
  // basename names exactly one file in the listing we matched against.
  if (requestedFull && !candidateFull) {
    const matches = (listingPaths ?? [])
      .map(normalizedIdentityPath)
      .filter((path): path is string => Boolean(path))
      .filter((path) => identityBasename(path) === candidateBase);
    return matches.length === 1 ? "match" : "unknown";
  }
  return "match";
}

/**
 * One identity comparison for provider pickers, engine selection and prepared
 * links. Contradictions are `mismatch`; missing evidence is `unknown`, which
 * never confirms an exact file.
 */
export function compareFileIdentity(
  requested: IdentityInput | undefined,
  candidate: IdentityInput | undefined,
  opts: IdentityCompareOptions = {},
): IdentityMatch {
  if (!requested || !candidate) return "unknown";

  const requestedHash = identityText(requested.infoHash)?.toLowerCase();
  const candidateHash = identityText(candidate.infoHash)?.toLowerCase();
  if (requestedHash && candidateHash && requestedHash !== candidateHash) return "mismatch";

  const requestedSize = identitySize(requested.sizeBytes);
  const candidateSize = identitySize(candidate.sizeBytes);
  if (requestedSize != null && candidateSize != null) {
    const tolerance = Math.max(requestedSize, candidateSize) * 0.01;
    if (Math.abs(requestedSize - candidateSize) > tolerance) return "mismatch";
  }

  const candidateProvider = candidate.provider ?? opts.provider;
  const sameProvider =
    requested.provider != null &&
    candidateProvider != null &&
    requested.provider === candidateProvider;
  const requestedId = identityText(requested.providerFileId);
  const candidateId = identityText(candidate.providerFileId);
  let idMatches = false;
  if (sameProvider && requestedId != null && candidateId != null) {
    if (requestedId !== candidateId) return "mismatch";
    idMatches = true;
  }

  const pathMatch = comparePathEvidence(
    preferredIdentityPath(requested),
    preferredIdentityPath(candidate),
    opts.listingPaths,
  );
  if (pathMatch === "mismatch") return "mismatch";
  return idMatches || pathMatch === "match" ? "match" : "unknown";
}

/** An exact-file request needs a portable path/name or its provider's file id. */
export function hasUsableFileIdentity(file: IdentityInput | undefined): boolean {
  if (!file) return false;
  if (identityText(file.providerFileId)) return true;
  return Boolean(normalizedIdentityPath(file.torrentPath) ?? normalizedIdentityPath(file.name));
}

/**
 * Title metadata is the authority on kind. Unsupported kinds (live channels,
 * music, sports) return undefined so callers omit the context instead of
 * mislabeling them as movie or series; a series with no episode coordinates
 * yet still stays a series.
 */
export function mediaKindForMetaType(type?: string | null): MediaKind | undefined {
  if (type === "movie") return "movie";
  if (type === "series" || type === "anime") return "series";
  return undefined;
}

export function expectedEpisodeFromHint(hint?: EpisodeHint): ExpectedEpisode | undefined {
  if (typeof hint?.season !== "number" || typeof hint?.episode !== "number") return undefined;
  return { season: hint.season, episode: hint.episode };
}

export function fileIdentityFromStream(
  stream: ParsedStream | ScoredStream,
): FileIdentity | undefined {
  if (!stream.infoHash) return undefined;
  const file: FileIdentity = { infoHash: stream.infoHash };
  if (stream.fileIdx != null) file.fileIdx = stream.fileIdx;
  const name = stream.behaviorHints?.filename ?? stream.behaviorHints?.fileName;
  const size = stream.behaviorHints?.videoSize ?? stream.size;
  if (name != null) file.name = name;
  if (size != null) file.sizeBytes = size;
  return file;
}

/**
 * Builds the selection context for one resolution attempt. Scope and provenance
 * describe the file choice, not the user's permission to resolve: clicking a
 * source row commits to a torrent, not necessarily to one file, so series stay
 * `episode` and movies stay `title` unless the caller explicitly asks for
 * `file`.
 */
export function selectionContextFor(
  stream: ParsedStream | ScoredStream,
  episode: EpisodeHint | undefined,
  opts: {
    mediaKind: MediaKind;
    provenance?: SelectionProvenance;
    scope?: SelectionScope;
  },
): SelectionContext {
  const expected = expectedEpisodeFromHint(episode);
  return {
    mediaKind: opts.mediaKind,
    scope: opts.scope ?? (opts.mediaKind === "movie" ? "title" : "episode"),
    provenance:
      opts.provenance ??
      (stream.fileIdx != null ? "addon-index" : expected != null ? "pack" : "fallback"),
    expected,
    file: fileIdentityFromStream(stream),
  };
}

/**
 * The usual builder for request metadata: returns no context for kinds that are
 * outside the movie/series contract.
 */
export function selectionContextForMetaType(
  type: string | null | undefined,
  stream: ParsedStream | ScoredStream,
  episode?: EpisodeHint,
  opts?: {
    provenance?: SelectionProvenance;
    scope?: SelectionScope;
  },
): SelectionContext | undefined {
  const mediaKind = mediaKindForMetaType(type);
  if (!mediaKind) return undefined;
  return selectionContextFor(stream, episode, { ...opts, mediaKind });
}

/**
 * A restored torrent may replay the saved exact-file intent, but only against
 * the torrent that issued it: another row's hash keeps its own context. The
 * file scope then fails closed when the provider no longer lists that file.
 */
export function selectionForRestoredStream(
  saved: SelectionContext | undefined,
  stream: ParsedStream | ScoredStream,
  fallback: SelectionContext | undefined,
  episode?: EpisodeHint,
): SelectionContext | undefined {
  const savedHash = saved?.file?.infoHash?.trim().toLowerCase();
  const streamHash = stream.infoHash?.trim().toLowerCase();
  if (!saved || !savedHash || !streamHash || savedHash !== streamHash) return fallback;
  // A season pack has one hash for every episode: the saved selection must
  // also cover the episode being opened.
  const expected = saved.expected;
  if (expected && episode && episode.season != null && episode.episode != null) {
    const last = expected.episodeEnd ?? expected.episode;
    if (
      expected.season !== episode.season ||
      episode.episode < expected.episode ||
      episode.episode > last
    )
      return fallback;
  }
  return saved;
}
