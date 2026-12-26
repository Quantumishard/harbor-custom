import {
  episodeFileMatch,
  isSeriesHint,
  sameTorrentFile,
  type EpisodeHint,
} from "@/lib/streams/episode-file";
import type { ParsedStream, ScoredStream } from "@/lib/streams/types";
import {
  compareFileIdentity,
  hasUsableFileIdentity,
  normalizedIdentityPath,
  type SelectionContext,
} from "@/lib/streams/selection";
import { magnetFromHash, type DebridStore, type DirectLink } from "./types";

const PREPARED_LINK_TTL_MS = 2 * 60 * 1000;
const MAX_PREPARES_PER_MINUTE = 6;
const MAX_PREPARES_PER_HOUR = 30;
const MAX_CACHE_ENTRIES = 64;
const CONFIRMED_SIZE_TOLERANCE = 0.05;

type PreparedEntry = {
  data: DirectLink;
  expiresAt: number;
};

type PreparationCandidate = {
  stream: ParsedStream | ScoredStream;
  debrid: DebridStore;
  selection?: SelectionContext;
};

type PreparationSelection =
  | SelectionContext
  | ((stream: ParsedStream | ScoredStream) => SelectionContext | undefined);

function selectionFor(
  selection: PreparationSelection | undefined,
  stream: ParsedStream | ScoredStream,
): SelectionContext | undefined {
  return typeof selection === "function" ? selection(stream) : selection;
}

const prepared = new Map<string, PreparedEntry>();
const inFlight = new Map<string, Promise<DirectLink | null>>();
const activeProviders = new Set<DebridStore["slug"]>();
const prepareStarts: number[] = [];
const clientIds = new WeakMap<DebridStore, number>();
let nextClientId = 0;

function clientId(debrid: DebridStore): number {
  const existing = clientIds.get(debrid);
  if (existing != null) return existing;
  const id = ++nextClientId;
  clientIds.set(debrid, id);
  return id;
}

function normalizedHash(stream: ParsedStream | ScoredStream): string | null {
  const hash = stream.infoHash?.trim().toLowerCase();
  return hash || null;
}

function declaredFileName(stream: ParsedStream | ScoredStream): string | undefined {
  const name = stream.behaviorHints?.filename ?? stream.behaviorHints?.fileName;
  return name != null && name.trim().length > 0 ? name : undefined;
}

function declaredFileSize(stream: ParsedStream | ScoredStream): number | null {
  const videoSize = stream.behaviorHints?.videoSize;
  if (videoSize != null && videoSize > 0) return videoSize;
  // A season pack's `size` is the whole torrent; it is never one file's size.
  if (stream.seasonPack === true) return null;
  const size = stream.size;
  return size != null && size > 0 ? size : null;
}

// Without a declared name or size, no confirmed file can be checked against the row.
function canBindFile(stream: ParsedStream | ScoredStream): boolean {
  return declaredFileName(stream) != null || declaredFileSize(stream) != null;
}

// The link serves only the file the provider confirmed when preparing it: the row's declared name, else its declared size.
function confirmsRequestedFile(stream: ParsedStream | ScoredStream, link: DirectLink): boolean {
  const identity = link.fileIdentity;
  const name = declaredFileName(stream);
  if (name) {
    const linkedName = identity?.torrentPath ?? identity?.name ?? link.filename;
    return linkedName != null && sameTorrentFile(linkedName, name);
  }
  const size = declaredFileSize(stream);
  const linkedSize = identity?.sizeBytes ?? link.filesize;
  if (size == null || linkedSize == null || linkedSize <= 0) return false;
  return Math.abs(linkedSize - size) <= size * CONFIRMED_SIZE_TOLERANCE;
}

function preparationKey(
  stream: ParsedStream | ScoredStream,
  debrid: DebridStore,
  hint?: EpisodeHint,
  selection?: SelectionContext,
): string | null {
  const hash = normalizedHash(stream);
  if (!hash) return null;
  return [
    debrid.slug,
    clientId(debrid),
    hash,
    stream.fileIdx ?? "",
    declaredFileName(stream) ?? "",
    declaredFileSize(stream) ?? "",
    selection?.scope ?? "",
    selection?.mediaKind ?? "",
    selection?.expected?.season ?? "",
    selection?.expected?.episode ?? "",
    selection?.expected?.episodeEnd ?? "",
    selection?.file?.provider ?? "",
    selection?.file?.providerFileId ?? "",
    normalizedIdentityPath(selection?.file?.torrentPath) ?? "",
    hint?.season ?? "",
    hint?.episode ?? "",
  ].join("|");
}

/**
 * A prepared link carries the provider's own file identity. For an exact-file
 * request that identity must match the request: contradictions reject, and
 * missing evidence never confirms.
 */
function identityConfirmsSelection(
  link: DirectLink,
  debrid: DebridStore,
  selection?: SelectionContext,
  hint?: EpisodeHint,
): boolean {
  if (!selection || selection.scope === "title") return true;
  const identity = link.fileIdentity;
  if (selection.scope === "file") {
    const requested = selection.file;
    if (!hasUsableFileIdentity(requested)) return false;
    if (!identity) return false;
    return compareFileIdentity(requested, identity, { provider: debrid.slug }) === "match";
  }
  // A complete legacy hint wins; the verified selection is the fallback.
  const expected = isSeriesHint(hint) ? hint : selection.expected;
  if (!expected || !identity) return true;
  const path =
    normalizedIdentityPath(identity.torrentPath) ?? normalizedIdentityPath(identity.name);
  if (!path) return true;
  // A link naming another episode is a contradiction; a truly unnumbered file
  // is not, and the row confirmation still applies below.
  return episodeFileMatch(path, expected.season, expected.episode) !== "mismatch";
}

function linkSatisfiesRequest(
  stream: ParsedStream | ScoredStream,
  debrid: DebridStore,
  link: DirectLink,
  selection?: SelectionContext,
  hint?: EpisodeHint,
): boolean {
  return (
    confirmsRequestedFile(stream, link) && identityConfirmsSelection(link, debrid, selection, hint)
  );
}

function isVerifiedFor(stream: ParsedStream | ScoredStream, debrid: DebridStore): boolean {
  return stream.cacheVerified?.[debrid.slug] === true || stream.inLibrary?.[debrid.slug] === true;
}

function prune(now = Date.now()) {
  for (const [key, entry] of prepared) {
    if (entry.expiresAt <= now) prepared.delete(key);
  }
  const hourAgo = now - 60 * 60 * 1000;
  while (prepareStarts.length > 0 && prepareStarts[0] < hourAgo) prepareStarts.shift();
  while (prepared.size > MAX_CACHE_ENTRIES) {
    const oldest = prepared.keys().next().value as string | undefined;
    if (!oldest) break;
    prepared.delete(oldest);
  }
}

function reservePreparation(now = Date.now()): boolean {
  prune(now);
  const minuteAgo = now - 60 * 1000;
  let startsInMinute = 0;
  for (let i = prepareStarts.length - 1; i >= 0; i--) {
    if (prepareStarts[i] < minuteAgo) break;
    startsInMinute += 1;
  }
  if (startsInMinute >= MAX_PREPARES_PER_MINUTE || prepareStarts.length >= MAX_PREPARES_PER_HOUR) {
    return false;
  }
  prepareStarts.push(now);
  return true;
}

function cachedLink(key: string): DirectLink | null {
  prune();
  const entry = prepared.get(key);
  if (!entry) return null;
  prepared.delete(key);
  prepared.set(key, entry);
  return entry.data;
}

function waitForPending(
  pending: Promise<DirectLink | null>,
  signal: AbortSignal,
): Promise<DirectLink | null> {
  if (signal.aborted) return Promise.resolve(null);
  return new Promise((resolve) => {
    let settled = false;
    const finish = (value: DirectLink | null) => {
      if (settled) return;
      settled = true;
      signal.removeEventListener("abort", onAbort);
      resolve(value);
    };
    const onAbort = () => finish(null);
    signal.addEventListener("abort", onAbort, { once: true });
    void pending.then(finish, () => finish(null));
  });
}

async function prepareOne(
  stream: ParsedStream | ScoredStream,
  debrid: DebridStore,
  hint: EpisodeHint | undefined,
  signal: AbortSignal,
  selection?: SelectionContext,
): Promise<DirectLink | null> {
  if (signal.aborted || stream.url || !isVerifiedFor(stream, debrid)) return null;
  if (selection?.scope === "file" && !hasUsableFileIdentity(selection.file)) return null;
  const key = preparationKey(stream, debrid, hint, selection);
  if (!key) return null;
  const cached = cachedLink(key);
  if (cached) {
    if (linkSatisfiesRequest(stream, debrid, cached, selection, hint)) return cached;
    // A stale entry for another request must not be served or block a fresh prepare.
    prepared.delete(key);
  }
  const existing = inFlight.get(key);
  if (existing) {
    const pendingLink = await waitForPending(existing, signal);
    if (pendingLink && linkSatisfiesRequest(stream, debrid, pendingLink, selection, hint)) {
      return pendingLink;
    }
    // A pending attempt for another file/request cannot answer this one.
    prepared.delete(key);
  }
  if (signal.aborted) return null;
  if (activeProviders.has(debrid.slug) || !reservePreparation()) return null;

  activeProviders.add(debrid.slug);
  const pending = (async () => {
    try {
      const result = await debrid.playableUrl(
        magnetFromHash(stream.infoHash!),
        stream.fileIdx,
        signal,
        hint,
        declaredFileName(stream),
        selection,
      );
      if (!result.ok || signal.aborted) return null;
      if (!linkSatisfiesRequest(stream, debrid, result.data, selection, hint)) return null;
      prepared.set(key, {
        data: result.data,
        expiresAt: Date.now() + PREPARED_LINK_TTL_MS,
      });
      prune();
      return result.data;
    } catch {
      return null;
    } finally {
      activeProviders.delete(debrid.slug);
      inFlight.delete(key);
    }
  })();
  inFlight.set(key, pending);
  return waitForPending(pending, signal);
}

function selectPreparationCandidates(
  streams: Array<ParsedStream | ScoredStream>,
  debrids: DebridStore[],
  hint?: EpisodeHint,
  selection?: PreparationSelection,
): PreparationCandidate[] {
  const selected: PreparationCandidate[] = [];
  const seen = new Set<string>();
  for (const stream of streams) {
    if (selected.length >= 2) break;
    if (stream.url || !stream.infoHash || !canBindFile(stream)) continue;
    const debrid = debrids.find((candidate) => isVerifiedFor(stream, candidate));
    if (!debrid) continue;
    const request = selectionFor(selection, stream);
    const key = preparationKey(stream, debrid, hint, request);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    selected.push({ stream, debrid, selection: request });
  }
  return selected;
}

export function cachedDebridPreparationSignature(
  streams: Array<ParsedStream | ScoredStream>,
  debrids: DebridStore[],
  hint?: EpisodeHint,
  selection?: PreparationSelection,
): string {
  return selectPreparationCandidates(streams, debrids, hint, selection)
    .map(({ stream, debrid, selection: request }) => preparationKey(stream, debrid, hint, request))
    .filter((key): key is string => Boolean(key))
    .join("||");
}

export async function prepareCachedDebridStreams(
  streams: Array<ParsedStream | ScoredStream>,
  debrids: DebridStore[],
  hint: EpisodeHint | undefined,
  signal: AbortSignal,
  selection?: PreparationSelection,
): Promise<void> {
  const selected = selectPreparationCandidates(streams, debrids, hint, selection);

  const byProvider = new Map<DebridStore["slug"], typeof selected>();
  for (const candidate of selected) {
    const list = byProvider.get(candidate.debrid.slug) ?? [];
    list.push(candidate);
    byProvider.set(candidate.debrid.slug, list);
  }
  await Promise.all(
    [...byProvider.values()].map(async (list) => {
      for (const candidate of list) {
        if (signal.aborted) return;
        await prepareOne(candidate.stream, candidate.debrid, hint, signal, candidate.selection);
      }
    }),
  );
}

export async function getPreparedDebridLink(
  stream: ParsedStream | ScoredStream,
  debrid: DebridStore,
  hint: EpisodeHint | undefined,
  signal: AbortSignal,
  selection?: SelectionContext,
): Promise<DirectLink | null> {
  if (selection?.scope === "file" && !hasUsableFileIdentity(selection.file)) return null;
  const key = preparationKey(stream, debrid, hint, selection);
  if (!key || !canBindFile(stream)) return null;
  let link = cachedLink(key);
  if (link && !linkSatisfiesRequest(stream, debrid, link, selection, hint)) {
    prepared.delete(key);
    link = null;
  }
  if (!link) {
    const pending = inFlight.get(key);
    if (!pending) return null;
    link = await waitForPending(pending, signal);
  }
  if (!link || !linkSatisfiesRequest(stream, debrid, link, selection, hint)) {
    prepared.delete(key);
    return null;
  }
  return link;
}

export function invalidatePreparedDebridLink(
  stream: ParsedStream | ScoredStream,
  debrid: DebridStore,
  hint?: EpisodeHint,
  selection?: SelectionContext,
): void {
  const key = preparationKey(stream, debrid, hint, selection);
  if (key) prepared.delete(key);
}
