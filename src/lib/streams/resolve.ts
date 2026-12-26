import { isEasynewsNzbOption } from "./easynews-nzb-options";
import { safeFetch as fetch } from "@/lib/safe-fetch";
import { invoke } from "@tauri-apps/api/core";
import { dwarn } from "@/lib/debug";
import { completedTorrentDownloadFor } from "@/lib/download/downloads-store";
import { hasUncachedMarker, isP2pStream } from "./cached";
import { prewarmP2pStream } from "./p2p-prewarm";
import { streamSubtitles } from "./stream-subtitles";
import {
  magnetFromHash,
  type DebridResult,
  type DebridStore,
  type DirectLink,
} from "@/lib/debrid/types";
import {
  getPreparedDebridLink,
  invalidatePreparedDebridLink,
} from "@/lib/debrid/playback-preparation";
import {
  beginTorrentPlaybackHandoff,
  lastEngineAddError,
  scheduleAbandonedTorrentRemoval,
  torrentEngineAdd,
  torrentEngineSelect,
  type AddResult,
} from "@/lib/torrent/local-engine";
import {
  buildTorrentStreamUrl,
  createAndListFiles,
  directTorrentEnabled,
  engineP2pEligible,
  isHostedTorrentServerUrl,
  isVideoFileName,
  localTorrentAllowed,
  torrentsDisabled,
  trackersFromSources,
  type TorrentFile,
} from "@/lib/torrent/stremio-stream";
import {
  probeStremioServer,
  remoteStreamServerStrict,
  remoteStreamServerUrl,
} from "@/lib/stremio-server";
import type { ParsedStream, ScoredStream } from "./types";
import {
  compareFileIdentity,
  hasUsableFileIdentity,
  type FileIdentity,
  type SelectionContext,
} from "./selection";
import { isSeriesHint, pickEpisodeFile, type EpisodeHint } from "./episode-file";

export type AttemptStage = "select" | "provider" | "link" | "validate";
export type AttemptDiagnostic = {
  slug: string;
  stage: AttemptStage;
  code: string;
  /** Original provider code when a later stage wrapped it (e.g. a 429 as link-failure). */
  cause?: string;
  status?: number;
  file?: FileIdentity;
  verified: boolean;
};

export type ResolveResult =
  | { ok: true; data: DirectLink; via: string; readiness?: LinkReadiness }
  | {
      ok: false;
      code: string;
      tried: Array<{ slug: string; code: string }>;
      webUrl?: string;
      selection?: SelectionContext;
      diagnostics?: AttemptDiagnostic[];
    };

/**
 * Provider codes that are the real explanation and must not be flattened into
 * the generic provider failure. They are not retryable outages either.
 */
const ACTIONABLE_PROVIDER_CODES = new Set([
  "unauthorized",
  "not-premium",
  "rate-limited",
  "traffic-limit",
]);

/**
 * Codes that describe a service/transport problem rather than one dead or
 * uncached source. Only mixed provider attempts containing at least one of
 * these count as a debrid outage; a mix of source-level failures does not.
 */
const SERVICE_FAILURE_CODES = new Set([
  "all-debrids-failed",
  "delayed-error",
  "error",
  "link-failure",
  "magnet-error",
  "missing",
  "network-error",
  "no-id",
  "no-link",
  "no-result",
  "parse-error",
  "pm-error",
  "provider-failure",
  "rate-limited",
  "still-downloading",
  "stub-or-error-video",
  "timeout",
  "traffic-limit",
  "unauthorized",
  "upstream-unavailable",
  "not-premium",
]);

/**
 * Trusted provider machine codes. Adapter response text is not a code: an
 * arbitrary short token (an opaque credential, a 32-char hash) is not safe to
 * keep. Recognized source/actionable codes and constrained families
 * (`http-NNN`, `status-...`) pass; everything else becomes `provider-error`,
 * which is neither actionable nor part of the picker's debrid-outage set.
 */
const TRUSTED_PROVIDER_CODES = new Set([
  "aborted",
  "ad-error",
  "all-debrids-failed",
  "dead",
  "delayed-error",
  "episode-unconfirmed",
  "error",
  "exact-file-unavailable",
  "link-failure",
  "MAGNET_INVALID_URI",
  "magnet-error",
  "missing",
  "network-error",
  "no-id",
  "no-link",
  "no-result",
  "no-video-file",
  "not-cached",
  "not-premium",
  "parse-error",
  "pm-error",
  "provider-error",
  "provider-failure",
  "rate-limited",
  "stalled",
  "still-downloading",
  "stub-or-error-video",
  "timeout",
  "traffic-limit",
  "unauthorized",
  "upstream-unavailable",
  "virus",
  "web-page",
]);

function knownProviderCode(code: string | undefined): string | undefined {
  if (typeof code !== "string") return undefined;
  const trimmed = code.trim();
  if (TRUSTED_PROVIDER_CODES.has(trimmed)) return trimmed;
  if (/^http-\d{3}$/.test(trimmed)) return trimmed;
  if (/^status-\d{1,3}$/.test(trimmed)) return trimmed;
  return undefined;
}

/** Provider text outside trusted codes is replaced, never kept. */
function safeProviderCode(code: string | undefined): string {
  return knownProviderCode(code) ?? "provider-error";
}

/**
 * Picks the failure code that best describes what actually blocked playback.
 * Stage precedence beats recency: a real verified link outranks an unrelated
 * provider account error, while a rate limit that happened while fetching the
 * link is still the link stage's answer.
 */
export function chooseResolveFailure(
  diagnostics: AttemptDiagnostic[],
  selection?: SelectionContext,
): string {
  const hasValidationStub = diagnostics.some(
    (d) => d.stage === "validate" && d.code === "stub-or-error-video",
  );
  if (hasValidationStub) return "stub-or-error-video";

  const links = diagnostics.filter((d) => d.stage === "link" && d.verified);
  const actionableLink = links.find(
    (d) => d.cause != null && ACTIONABLE_PROVIDER_CODES.has(d.cause),
  );
  const nonActionableLink = links.some(
    (d) => d.cause == null || !ACTIONABLE_PROVIDER_CODES.has(d.cause),
  );
  if (nonActionableLink) return "link-failure";
  if (actionableLink?.cause != null) return actionableLink.cause;

  const hasSelectionFailure = diagnostics.some((d) => d.stage === "select");
  if (selection?.scope === "file" && hasSelectionFailure) return "exact-file-unavailable";
  if (
    selection?.mediaKind === "series" &&
    diagnostics.some((d) => d.stage === "select" && d.code === "episode-unconfirmed")
  ) {
    return "episode-unconfirmed";
  }

  const providerDiagnostics = diagnostics.filter(
    (d) => d.stage === "provider" && d.slug !== "engine",
  );
  for (let i = providerDiagnostics.length - 1; i >= 0; i--) {
    const d = providerDiagnostics[i];
    if (ACTIONABLE_PROVIDER_CODES.has(d.code)) return d.code;
  }

  // A provider's own code is more useful than the generic wrapper when it is
  // the only explanation. Mixed provider codes have no single best answer; a
  // mix made only of source-level failures is not a debrid outage.
  const providerCodes = [...new Set(providerDiagnostics.map((d) => d.code))];
  if (providerCodes.length === 1) return providerCodes[0];
  if (
    providerDiagnostics.length > 0 &&
    providerDiagnostics.every(
      (d) => !ACTIONABLE_PROVIDER_CODES.has(d.code) && !SERVICE_FAILURE_CODES.has(d.code),
    )
  ) {
    return "provider-error";
  }
  return "provider-failure";
}

function providerFailureDiagnostic(
  slug: string,
  failure: { code: string; status?: number; cause?: string },
  selection?: SelectionContext,
): AttemptDiagnostic {
  if (failure.code === "link-failure") {
    const diagnostic: AttemptDiagnostic = {
      slug,
      stage: "link",
      code: failure.code,
      file: selection?.file,
      verified: true,
    };
    // The provider's cause is a code only when it is a known machine code.
    const cause = knownProviderCode(failure.cause);
    if (cause != null) diagnostic.cause = cause;
    if (failure.status != null) diagnostic.status = failure.status;
    return diagnostic;
  }
  if (failure.code === "exact-file-unavailable" || failure.code === "episode-unconfirmed") {
    return {
      slug,
      stage: "select",
      code: failure.code,
      file: selection?.file,
      verified: false,
    };
  }
  const diagnostic: AttemptDiagnostic = {
    slug,
    stage: "provider",
    code: safeProviderCode(failure.code),
    verified: false,
  };
  if (failure.status != null) diagnostic.status = failure.status;
  if (selection?.file) diagnostic.file = selection.file;
  return diagnostic;
}

export type LinkReadiness = {
  exactUrlValidated: boolean;
  method: "provider-size" | "not-checked";
  sizeBytes: number | null;
};

type LinkValidation = { ok: boolean; readiness: LinkReadiness };

const ERROR_VIDEO_MAX_BYTES = 80 * 1024 * 1024;
const VIDEO_EXT_RE =
  /\.(mkv|mp4|avi|mov|m4v|webm|ts|m3u8|mpd|flv|wmv|m2ts|mpg|mpeg|ogv|3gp)(\?|#|$)/i;
const REMOTE_CREATE_TIMEOUT_MS = 15000;

/** Last path segment of a local file path (either separator), or undefined. */
function localFileBasename(path: string | null | undefined): string | undefined {
  if (!path) return undefined;
  const segments = path.split(/[\\/]/).filter(Boolean);
  return segments[segments.length - 1];
}

type EngineFailure =
  | "unreachable"
  | "no-files"
  | "episode-unconfirmed"
  | "exact-file-unavailable"
  | null;

type EngineOutcome = { ok: true; data: DirectLink } | { ok: false; failure: EngineFailure };

function engineAttemptDiagnostic(
  outcome: EngineOutcome,
  selection?: SelectionContext,
): AttemptDiagnostic | null {
  if (outcome.ok) return null;
  const failure = outcome.failure;
  if (failure === "episode-unconfirmed" || failure === "exact-file-unavailable") {
    return {
      slug: "engine",
      stage: "select",
      code: failure,
      file: selection?.file,
      verified: false,
    };
  }
  return {
    slug: "engine",
    stage: "provider",
    code: engineFailureCode(failure),
    verified: false,
  };
}

async function probeIsWebPage(
  url: string,
  headers: Record<string, string> | undefined,
  signal: AbortSignal,
): Promise<boolean> {
  try {
    const ac = new AbortController();
    const onAbort = () => ac.abort();
    signal.addEventListener("abort", onAbort);
    const timer = setTimeout(() => ac.abort(), 3500);
    const res = await fetch(url, {
      method: "HEAD",
      headers: headers ?? {},
      signal: ac.signal,
    }).finally(() => {
      clearTimeout(timer);
      signal.removeEventListener("abort", onAbort);
    });
    if (!res.ok) return false;
    const ct = res.headers.get("content-type") ?? "";
    return /^\s*(?:text\/html|application\/xhtml)/i.test(ct);
  } catch {
    return false;
  }
}

export async function resolveStream(
  stream: ParsedStream | ScoredStream,
  debrids: DebridStore[],
  signal: AbortSignal,
  userCommitted = false,
  forceP2p = false,
  hint?: EpisodeHint,
  allowP2pFallback = true,
  allowCompletedDownload = true,
  selection?: SelectionContext,
): Promise<ResolveResult> {
  if (isEasynewsNzbOption(stream)) {
    if (!userCommitted)
      return { ok: false, code: "Select NZB manually to import it into AIOStreams.", tried: [] };
    try {
      const { playEasynewsNzb } = await import("@/lib/easynews-nzb");
      const result = await playEasynewsNzb(stream.url!, stream.behaviorHints?.easynewsSig, signal);
      return { ok: true, via: "direct", data: { ...result, notWebReady: true } };
    } catch (cause) {
      return {
        ok: false,
        code: signal.aborted ? "aborted" : String(cause instanceof Error ? cause.message : cause),
        tried: [],
      };
    }
  }

  // A series pack's `size` is the whole torrent; only the per-file size is evidence about the link.
  const expectedSize =
    stream.behaviorHints?.videoSize ??
    (selection?.mediaKind === "series" ? null : (stream.size ?? null));
  // Exact-file intent cannot be checked on a completed-download record or an
  // opaque addon URL: neither proves which file it serves. Resolve through a
  // provider that can match the saved identity instead.
  const exactFileIntent = selection?.scope === "file";
  const tried: Array<{ slug: string; code: string }> = [];
  const diagnostics: AttemptDiagnostic[] = [];
  let lastEngineOutcome: EngineOutcome | null = null;
  const recordEngine = (outcome: EngineOutcome): void => {
    if (outcome.ok) return;
    const diagnostic = engineAttemptDiagnostic(outcome, selection);
    if (diagnostic) diagnostics.push(diagnostic);
  };
  const hasDebridDiagnostics = (): boolean => diagnostics.some((d) => d.slug !== "engine");
  if (allowCompletedDownload && stream.infoHash && !exactFileIntent) {
    const completed = await completedTorrentDownloadFor(stream.infoHash, stream.fileIdx, hint);
    if (completed) {
      return {
        ok: true,
        via: "local-download",
        data: {
          url: completed.path,
          fileIdx: completed.torrentFileIdx ?? stream.fileIdx,
          filesize: completed.totalBytes ?? completed.receivedBytes,
          notWebReady: true,
          // The stream label is a display string; only the local file's basename
          // proves which episode is actually on disk.
          filename: localFileBasename(completed.path) ?? completed.streamLabel ?? undefined,
          subtitles: streamSubtitles(stream),
        },
      };
    }
  }

  if (forceP2p && stream.infoHash && engineP2pEligible(stream)) {
    const engine = await tryTorrentEngine(stream, signal, hint, selection);
    if (engine.ok) return { ok: true, data: engine.data, via: "p2p" };
    if (signal.aborted) return { ok: false, code: "aborted", tried, selection, diagnostics };
    lastEngineOutcome = engine;
    recordEngine(engine);
    return {
      ok: false,
      code: engineFailureCode(engine.failure),
      tried,
      selection,
      diagnostics,
    };
  }

  if (stream.infoHash && isHostedTorrentServerUrl(stream.url) && engineP2pEligible(stream)) {
    const engine = await tryTorrentEngine(stream, signal, hint, selection);
    if (engine.ok) return { ok: true, data: engine.data, via: "p2p" };
    if (signal.aborted) return { ok: false, code: "aborted", tried, selection, diagnostics };
    lastEngineOutcome = engine;
    recordEngine(engine);
    if (engine.failure === "episode-unconfirmed" || engine.failure === "exact-file-unavailable") {
      return {
        ok: false,
        code: engineFailureCode(engine.failure),
        tried,
        selection,
        diagnostics,
      };
    }
  }

  if (stream.url && stream.url !== "#" && !exactFileIntent) {
    const headers = stream.behaviorHints?.proxyHeaders?.request ?? stream.behaviorHints?.headers;
    const filename = stream.behaviorHints?.filename ?? stream.behaviorHints?.fileName;
    // A manual source selection is already an explicit playback commitment.
    // Let mpv validate an extensionless media URL instead of delaying it behind
    // a separate HEAD request that many signed/CDN URLs reject. Automatic picks
    // retain the webpage guard because they have no user confirmation step.
    if (!userCommitted && !stream.infoHash && !VIDEO_EXT_RE.test(stream.url)) {
      if (await probeIsWebPage(stream.url, headers, signal)) {
        return { ok: false, code: "web-page", tried: [], webUrl: stream.url };
      }
      if (signal.aborted) return { ok: false, code: "aborted", tried, selection, diagnostics };
    }
    const data: DirectLink = {
      url: stream.url,
      filename,
      filesize: stream.behaviorHints?.videoSize,
      headers,
      notWebReady: stream.behaviorHints?.notWebReady,
      subtitles: streamSubtitles(stream),
    };
    const validation = validateLink(data, expectedSize);
    if (validation.ok) {
      return { ok: true, data, via: "direct", readiness: validation.readiness };
    }
    tried.push({ slug: "direct", code: "stub-or-error-video" });
    diagnostics.push({
      slug: "direct",
      stage: "validate",
      code: "stub-or-error-video",
      file: selection?.file,
      // A size check on an opaque URL is not provider file identity.
      verified: false,
    });
    if (debrids.length === 0 || !stream.infoHash) {
      return { ok: false, code: "stub-or-error-video", tried, selection, diagnostics };
    }
  }
  if (stream.url === "#") {
    return { ok: false, code: "addon-not-configured", tried: [] };
  }
  if (stream.externalUrl) {
    return { ok: false, code: "external-url-only", tried: [] };
  }
  if (stream.ytId && !exactFileIntent) {
    if (signal.aborted) return { ok: false, code: "aborted", tried, selection, diagnostics };
    try {
      const data = await invoke<DirectLink>("resolve_youtube_stream", { videoId: stream.ytId });
      if (signal.aborted) return { ok: false, code: "aborted", tried, selection, diagnostics };
      return { ok: true, data: { ...data, subtitles: streamSubtitles(stream) }, via: "youtube" };
    } catch {
      return {
        ok: false,
        code: signal.aborted ? "aborted" : "youtube-only",
        tried,
        selection,
        diagnostics,
      };
    }
  }
  if (stream.nzbUrl) {
    return { ok: false, code: "nzb-needs-external-player", tried: [] };
  }
  if (!stream.infoHash) {
    return { ok: false, code: "no-source", tried };
  }
  if (debrids.length === 0) {
    if (!allowP2pFallback) return { ok: false, code: "no-debrid-configured", tried, selection };
    const engine = await tryTorrentEngine(stream, signal, hint, selection);
    if (engine.ok) return { ok: true, data: engine.data, via: "p2p" };
    if (signal.aborted) return { ok: false, code: "aborted", tried, selection, diagnostics };
    lastEngineOutcome = engine;
    recordEngine(engine);
    return {
      ok: false,
      code: engineFailureCode(engine.failure),
      tried,
      selection,
      diagnostics,
    };
  }
  const sorted = sortDebridsForStream(stream, debrids);
  if (!userCommitted) {
    const cachedMap = stream.cached ?? {};
    const libMap = (stream as { inLibrary?: Record<string, boolean> }).inLibrary ?? {};
    const anyCached = sorted.some((d) => cachedMap[d.slug] === true || libMap[d.slug] === true);
    if (!anyCached) {
      return { ok: false, code: "uncached-not-committed", tried };
    }
  }
  const cachedMap = stream.cached ?? {};
  const libMap = (stream as { inLibrary?: Record<string, boolean> }).inLibrary ?? {};
  const anyCached = sorted.some((d) => cachedMap[d.slug] === true || libMap[d.slug] === true);
  if (
    allowP2pFallback &&
    userCommitted &&
    !anyCached &&
    hasUncachedMarker(stream) &&
    engineP2pEligible(stream)
  ) {
    const engine = await tryTorrentEngine(stream, signal, hint, selection);
    if (engine.ok) return { ok: true, data: engine.data, via: "p2p" };
    if (signal.aborted) return { ok: false, code: "aborted", tried, selection, diagnostics };
    lastEngineOutcome = engine;
    recordEngine(engine);
  }
  const magnet = magnetFromHash(stream.infoHash);
  const fileName = stream.behaviorHints?.filename ?? stream.behaviorHints?.fileName;
  for (const d of sorted) {
    if (signal.aborted) {
      return { ok: false, code: "aborted", tried, selection, diagnostics };
    }
    const prepared = await getPreparedDebridLink(stream, d, hint, signal, selection);
    const r: DebridResult<DirectLink> = prepared
      ? { ok: true, data: prepared }
      : await d.playableUrl(magnet, stream.fileIdx, signal, hint, fileName, selection);
    if (!r.ok) {
      tried.push({ slug: d.slug, code: safeProviderCode(r.code) });
      if (r.code === "aborted")
        return { ok: false, code: "aborted", tried, selection, diagnostics };
      diagnostics.push(providerFailureDiagnostic(d.slug, r, selection));
      continue;
    }
    const validation = validateLink(r.data, expectedSize);
    if (validation.ok) {
      const attached = streamSubtitles(stream);
      const data = r.data;
      if (!attached?.length)
        return { ok: true, data, via: d.slug, readiness: validation.readiness };
      const subtitles = [...(data.subtitles ?? [])];
      for (const sub of attached) {
        if (subtitles.some((t) => t.url === sub.url)) continue;
        if (sub.id && subtitles.some((t) => t.id === sub.id)) sub.id = undefined;
        subtitles.push(sub);
      }
      return {
        ok: true,
        data: { ...data, subtitles },
        via: d.slug,
        readiness: validation.readiness,
      };
    }
    invalidatePreparedDebridLink(stream, d, hint, selection);
    dwarn(
      `[resolve] ${d.slug} returned suspicious link (likely error/downloading video), trying next debrid`,
    );
    tried.push({ slug: d.slug, code: "stub-or-error-video" });
    diagnostics.push({
      slug: d.slug,
      stage: "validate",
      code: "stub-or-error-video",
      file: selection?.file,
      verified: true,
    });
  }
  if (allowP2pFallback && !anyCached) {
    const engine = await tryTorrentEngine(stream, signal, hint, selection);
    if (engine.ok) return { ok: true, data: engine.data, via: "p2p" };
    if (signal.aborted) return { ok: false, code: "aborted", tried, selection, diagnostics };
    lastEngineOutcome = engine;
    recordEngine(engine);
    if (directTorrentEnabled() && !hasDebridDiagnostics()) {
      return {
        ok: false,
        code: engineFailureCode(engine.failure),
        tried,
        selection,
        diagnostics,
      };
    }
  }
  if (hasDebridDiagnostics()) {
    return {
      ok: false,
      code: chooseResolveFailure(diagnostics, selection),
      tried,
      selection,
      diagnostics,
    };
  }
  if (lastEngineOutcome && !lastEngineOutcome.ok) {
    return {
      ok: false,
      code: engineFailureCode(lastEngineOutcome.failure),
      tried,
      selection,
      diagnostics,
    };
  }
  return {
    ok: false,
    code: tried[tried.length - 1]?.code ?? "all-debrids-failed",
    tried,
    selection,
    diagnostics,
  };
}

export function shouldPreferP2pDownload(stream: ParsedStream | ScoredStream): boolean {
  return isP2pStream(stream) && engineP2pEligible(stream);
}

function validateLink(link: DirectLink, expectedSize: number | null): LinkValidation {
  if (link.filesize != null && link.filesize > 0) {
    if (link.filesize < ERROR_VIDEO_MAX_BYTES) {
      if (expectedSize == null || expectedSize > ERROR_VIDEO_MAX_BYTES) {
        return {
          ok: false,
          readiness: {
            exactUrlValidated: false,
            method: "provider-size",
            sizeBytes: link.filesize,
          },
        };
      }
    }
    if (
      expectedSize != null &&
      link.filesize < expectedSize * 0.4 &&
      expectedSize > 100 * 1024 * 1024
    ) {
      return {
        ok: false,
        readiness: {
          exactUrlValidated: false,
          method: "provider-size",
          sizeBytes: link.filesize,
        },
      };
    }
    return {
      ok: true,
      readiness: {
        exactUrlValidated: true,
        method: "provider-size",
        sizeBytes: link.filesize,
      },
    };
  }
  return {
    ok: true,
    readiness: { exactUrlValidated: false, method: "not-checked", sizeBytes: null },
  };
}

function sortDebridsForStream(
  stream: ParsedStream | ScoredStream,
  debrids: DebridStore[],
): DebridStore[] {
  return debrids.slice().sort((a, b) => {
    const aCached = stream.cached[a.slug] ? 1 : 0;
    const bCached = stream.cached[b.slug] ? 1 : 0;
    return bCached - aCached;
  });
}

export async function resolveViaDebrids(
  hash: string,
  fileIdx: number | undefined,
  cached: Record<string, boolean>,
  debrids: DebridStore[],
  signal: AbortSignal,
  userCommitted = false,
  inLibrary: Record<string, boolean> = {},
  hint?: EpisodeHint,
  /** A previous media-open failed; never retry the same prepared signed link. */
  refreshAfterFailure = false,
  fileName?: string,
  selection?: SelectionContext,
): Promise<ResolveResult> {
  if (!hash || debrids.length === 0) {
    return { ok: false, code: "no-debrid-configured", tried: [], selection, diagnostics: [] };
  }
  // Never fall back to episode matching or a different file for an exact-file retry.
  if (selection?.scope === "file" && !hasUsableFileIdentity(selection.file)) {
    return { ok: false, code: "exact-file-unavailable", tried: [], selection, diagnostics: [] };
  }
  const stream = { infoHash: hash, fileIdx, cached } as unknown as ScoredStream;
  const sorted = sortDebridsForStream(stream, debrids);
  if (
    !userCommitted &&
    !sorted.some((d) => cached[d.slug] === true || inLibrary[d.slug] === true)
  ) {
    return { ok: false, code: "uncached-not-committed", tried: [], selection, diagnostics: [] };
  }
  const magnet = magnetFromHash(hash);
  const tried: Array<{ slug: string; code: string }> = [];
  const diagnostics: AttemptDiagnostic[] = [];
  for (const d of sorted) {
    if (signal.aborted) return { ok: false, code: "aborted", tried, selection, diagnostics };
    if (refreshAfterFailure) invalidatePreparedDebridLink(stream, d, hint, selection);
    const prepared = refreshAfterFailure
      ? null
      : await getPreparedDebridLink(stream, d, hint, signal, selection);
    const r: DebridResult<DirectLink> = prepared
      ? { ok: true, data: prepared }
      : await d.playableUrl(magnet, fileIdx, signal, hint, fileName, selection);
    if (!r.ok) {
      tried.push({ slug: d.slug, code: safeProviderCode(r.code) });
      if (r.code === "aborted")
        return { ok: false, code: "aborted", tried, selection, diagnostics };
      diagnostics.push(providerFailureDiagnostic(d.slug, r, selection));
      continue;
    }
    const validation = validateLink(r.data, null);
    if (validation.ok) {
      return { ok: true, data: r.data, via: d.slug, readiness: validation.readiness };
    }
    invalidatePreparedDebridLink(stream, d, hint, selection);
    tried.push({ slug: d.slug, code: "stub-or-error-video" });
    diagnostics.push({
      slug: d.slug,
      stage: "validate",
      code: "stub-or-error-video",
      file: selection?.file,
      verified: true,
    });
  }
  if (diagnostics.length > 0) {
    return {
      ok: false,
      code: chooseResolveFailure(diagnostics, selection),
      tried,
      selection,
      diagnostics,
    };
  }
  return {
    ok: false,
    code: tried[tried.length - 1]?.code ?? "all-debrids-failed",
    tried,
    selection,
  };
}

function engineFileIdentity(
  infoHash: string,
  fileIdx: number,
  file: TorrentFile | undefined,
): FileIdentity | undefined {
  if (!file) return undefined;
  return {
    infoHash,
    fileIdx,
    torrentPath: file.path,
    name: file.path,
    sizeBytes: file.length,
  };
}

async function tryLocalEngine(
  stream: ParsedStream | ScoredStream,
  signal: AbortSignal,
  hint?: EpisodeHint,
  selection?: SelectionContext,
): Promise<EngineOutcome> {
  if (!stream.infoHash || !localTorrentAllowed() || signal.aborted) {
    return { ok: false, failure: null };
  }
  if (remoteStreamServerStrict()) return { ok: false, failure: null };
  const addIdx =
    typeof stream.fileIdx === "number" && stream.fileIdx >= 0 ? stream.fileIdx : undefined;
  // A hover/focus/consent prewarm may already be adding this exact magnet. Reuse
  // that add instead of starting a second concurrent metadata resolution.
  const prewarmed = prewarmP2pStream(stream);
  const added = prewarmed
    ? await prewarmed
    : await torrentEngineAdd(
        magnetFromHash(stream.infoHash),
        trackersFromSources(stream.sources),
        addIdx,
        "resolve",
      );
  if (!added) return { ok: false, failure: null };
  const releaseAbortCleanup = registerAbortCleanup(added, signal);
  let handedOff = false;
  try {
    if (added.files.length === 0 || signal.aborted) return { ok: false, failure: null };
    const chosenIdx = selectEngineFileIdx(
      added.files,
      hint,
      stream.season,
      stream.episode,
      stream.fileIdx,
      selection,
      stream.infoHash,
    );
    if (chosenIdx == null) {
      return {
        ok: false,
        failure: selection?.scope === "file" ? "exact-file-unavailable" : "episode-unconfirmed",
      };
    }
    if (!(await torrentEngineSelect(added.info_hash, chosenIdx))) {
      return { ok: false, failure: null };
    }
    if (signal.aborted) return { ok: false, failure: null };
    const engineUrl = `${added.stream_base}/${added.info_hash.toLowerCase()}/${chosenIdx}`;
    // The addon hint may describe a whole release/range; the selected listing
    // entry's own path names the file the engine actually plays.
    const selected = added.files.find((f) => f.idx === chosenIdx);
    handedOff = true;
    return {
      ok: true,
      data: {
        url: engineUrl,
        fileIdx: chosenIdx,
        filename: selected?.path,
        notWebReady: stream.behaviorHints?.notWebReady,
        subtitles: streamSubtitles(stream),
        fileIdentity: engineFileIdentity(stream.infoHash, chosenIdx, selected),
      },
    };
  } finally {
    releaseAbortCleanup();
    if (added.already_managed !== true) {
      if (handedOff) beginTorrentPlaybackHandoff(added.info_hash);
      else scheduleAbandonedTorrentRemoval(added.info_hash, 0);
    }
  }
}

async function tryRemoteEngine(
  stream: ParsedStream | ScoredStream,
  signal: AbortSignal,
  base: string,
  hint?: EpisodeHint,
  selection?: SelectionContext,
): Promise<EngineOutcome> {
  if (!stream.infoHash || signal.aborted) return { ok: false, failure: null };
  const trackers = trackersFromSources(stream.sources);
  const effectiveHint = isSeriesHint(hint)
    ? hint
    : (selection?.expected ?? {
        season: hint?.season ?? stream.season ?? null,
        episode: hint?.episode ?? stream.episode ?? null,
      });
  const season = effectiveHint.season ?? null;
  const episode = effectiveHint.episode ?? null;
  const created = await createAndListFiles(
    stream.infoHash,
    trackers,
    { season, episode },
    REMOTE_CREATE_TIMEOUT_MS,
    base,
  );
  if (!created || created.files.length === 0 || signal.aborted) {
    return { ok: false, failure: "no-files" };
  }
  const chosenIdx = selectEngineFileIdx(
    created.files,
    hint,
    stream.season,
    stream.episode,
    stream.fileIdx,
    selection,
    stream.infoHash,
  );
  if (chosenIdx == null) {
    return {
      ok: false,
      failure: selection?.scope === "file" ? "exact-file-unavailable" : "episode-unconfirmed",
    };
  }
  const hintFilename = stream.behaviorHints?.filename ?? stream.behaviorHints?.fileName ?? null;
  // The addon hint may describe a whole release/range; the selected listing
  // entry's own path names the file the server actually serves.
  const selected = created.files.find((f) => f.idx === chosenIdx);
  return {
    ok: true,
    data: {
      url: buildTorrentStreamUrl({
        infoHash: stream.infoHash,
        fileIdx: chosenIdx,
        trackers,
        filename: hintFilename,
        base,
      }),
      fileIdx: chosenIdx,
      filename: selected?.path,
      notWebReady: stream.behaviorHints?.notWebReady,
      subtitles: streamSubtitles(stream),
      fileIdentity: engineFileIdentity(stream.infoHash, chosenIdx, selected),
    },
  };
}

async function tryTorrentEngine(
  stream: ParsedStream | ScoredStream,
  signal: AbortSignal,
  hint?: EpisodeHint,
  selection?: SelectionContext,
): Promise<EngineOutcome> {
  if (torrentsDisabled()) return { ok: false, failure: null };
  let fallback: EngineFailure = null;
  const remoteBase = remoteStreamServerUrl();
  if (remoteBase) {
    if (await probeStremioServer(false, remoteBase)) {
      const remote = await tryRemoteEngine(stream, signal, remoteBase, hint, selection);
      if (remote.ok) return remote;
      // The file list is the torrent's own, so the local engine would find no episode file either.
      if (remote.failure === "episode-unconfirmed" || remote.failure === "exact-file-unavailable") {
        return remote;
      }
      fallback = remote.failure ?? "no-files";
    } else {
      fallback = "unreachable";
    }
  }
  if (remoteStreamServerStrict()) return { ok: false, failure: fallback ?? "unreachable" };
  const local = await tryLocalEngine(stream, signal, hint, selection);
  if (local.ok) return local;
  return local.failure != null ? local : { ok: false, failure: fallback };
}

function registerAbortCleanup(added: AddResult, signal: AbortSignal): () => void {
  if (added.already_managed === true) return () => {};
  const cleanup = () => scheduleAbandonedTorrentRemoval(added.info_hash);
  if (signal.aborted) cleanup();
  else signal.addEventListener("abort", cleanup, { once: true });
  return () => signal.removeEventListener("abort", cleanup);
}

function engineFailureCode(failure: EngineFailure): string {
  if (failure === "unreachable") {
    return remoteStreamServerStrict()
      ? "remote-server-unreachable-strict"
      : "remote-server-unreachable";
  }
  if (failure === "no-files") return "engine-no-peers";
  if (failure === "episode-unconfirmed") return "episode-unconfirmed";
  if (failure === "exact-file-unavailable") return "exact-file-unavailable";
  if (torrentsDisabled() || !localTorrentAllowed()) return "direct-torrent-disabled";
  const err = lastEngineAddError();
  if (err && /metadata timed out|no peers/i.test(err)) return "engine-no-peers";
  return "engine-not-ready";
}

function selectEngineFileIdx(
  files: TorrentFile[],
  hint?: EpisodeHint,
  season?: number | null,
  episode?: number | null,
  addonIdx?: number | null,
  selection?: SelectionContext,
  infoHash?: string,
): number | null {
  // An exact-file request addresses one listed file and never falls back.
  if (selection?.scope === "file") {
    const requested = selection.file;
    if (!requested) return null;
    const listingPaths = files.map((f) => f.path);
    const matches = files.filter(
      (file) =>
        compareFileIdentity(
          requested,
          {
            infoHash,
            torrentPath: file.path,
            name: file.path,
            sizeBytes: file.length,
          },
          { listingPaths },
        ) === "match",
    );
    if (matches.length !== 1) return null;
    const file = matches[0];
    return isVideoFileName(file.path) ? file.idx : null;
  }
  // The request hint is authoritative. A contextual series request may only use
  // request-bound coordinates: never the stream's release guess.
  const contextualSeries = selection?.mediaKind === "series" || selection?.scope === "episode";
  const effectiveHint = isSeriesHint(hint)
    ? hint
    : contextualSeries
      ? (selection?.expected ?? undefined)
      : (selection?.expected ?? {
          season: season ?? null,
          episode: episode ?? null,
        });
  const series = contextualSeries || isSeriesHint(effectiveHint);
  if (series) {
    if (!isSeriesHint(effectiveHint)) {
      // With no request coordinates a lone video is the only choice; more than
      // one file still fails closed rather than guessing from the release.
      const videos = files.filter((f) => isVideoFileName(f.path));
      if (videos.length === 1) return videos[0].idx;
      return null;
    }
    // A missing addon index is a discarded preference, not proof the episode is absent.
    const pick = pickEpisodeFile(
      files,
      addonIdx ?? undefined,
      effectiveHint,
      {
        name: (f) => f.path,
        size: (f) => f.length,
        isVideo: isVideoFileName,
      },
      undefined,
      selection,
    );
    return pick.ok ? pick.file.idx : null;
  }
  if (addonIdx != null && addonIdx >= 0) {
    // An index the torrent does not have would only reach the player as a missing file.
    if (files.some((f) => f.idx === addonIdx)) return addonIdx;
  }
  const pick = pickEpisodeFile(files, undefined, effectiveHint, {
    name: (f) => f.path,
    size: (f) => f.length,
    isVideo: isVideoFileName,
  });
  return pick.ok ? pick.file.idx : null;
}
