import type { BridgeOutcome } from "./fetch-bridge-stats";
import { sensitiveRequestHeaderNames } from "./fetch-fallback-policy";

const DIRECT_FAIL_LIMIT = 2;
const DIRECT_FAIL_DECAY_MS = 60000;

const DIRECT_HOSTS = new Set([
  "v3-cinemeta.strem.io",
  "api.ani.zip",
  "anime-kitsu.strem.fun",
  "kitsu.io",
  "api.themoviedb.org",
  "graphql.anilist.co",
  // Simkl's API sits behind a Cloudflare WAF that answers the native client's TLS
  // fingerprint with a 403 "Attention Required!" block page, while the WebView's own
  // fetch passes and the API allows CORS (Authorization and simkl-api-key included).
  "api.simkl.com",
]);

// Direct hosts that may also carry credentials down the WebView path. Simkl is the only
// one: its requests need Authorization, and the native bridge is blocked there. Keep this
// list to hosts whose API has been shown to accept the credentialed CORS preflight, and
// name the exact sensitive headers each one may carry — nothing else goes direct.
const CREDENTIALED_DIRECT_HEADERS: Record<string, ReadonlySet<string>> = {
  "api.simkl.com": new Set(["authorization", "simkl-api-key"]),
};

const directFailures = new Map<string, { count: number; at: number }>();

export function allowDirectHost(url: string): void {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "https:") return;
    DIRECT_HOSTS.add(parsed.hostname);
  } catch {}
}

export function isDirectHostDemoted(host: string, now = Date.now()): boolean {
  const entry = directFailures.get(host);
  if (!entry) return false;
  if (now - entry.at >= DIRECT_FAIL_DECAY_MS) {
    directFailures.delete(host);
    return false;
  }
  return entry.count >= DIRECT_FAIL_LIMIT;
}

export function noteDirectFailure(host: string, now = Date.now()): void {
  const entry = directFailures.get(host);
  const count = entry && now - entry.at < DIRECT_FAIL_DECAY_MS ? entry.count + 1 : 1;
  directFailures.set(host, { count, at: now });
}

export function clearDirectFailures(host: string): void {
  directFailures.delete(host);
}

export function directHostFor(url: string, now = Date.now()): string | null {
  try {
    const host = new URL(url).hostname;
    if (!DIRECT_HOSTS.has(host)) return null;
    if (isDirectHostDemoted(host, now)) return null;
    return host;
  } catch {
    return null;
  }
}

/** Whether a direct host may take a credentialed request down the WebView path. */
export function directHostAllowsSensitive(host: string): boolean {
  return Object.prototype.hasOwnProperty.call(CREDENTIALED_DIRECT_HEADERS, host);
}

/** The direct host for a request. Credentials still force the native bridge, except for the
 *  few hosts (Simkl) whose native requests are blocked before they reach the API. That
 *  exception is pinned to HTTPS on the default port and to the named credentials only. */
export function directHostForRequest(
  url: string,
  headers: HeadersInit | undefined,
  now = Date.now(),
): string | null {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  const host = directHostFor(url, now);
  if (!host) return null;
  const sensitive = sensitiveRequestHeaderNames(headers);
  if (sensitive.length === 0) return host;
  const allowed = CREDENTIALED_DIRECT_HEADERS[host];
  if (!allowed) return null;
  if (parsed.protocol !== "https:" || parsed.port !== "") return null;
  return sensitive.every((name) => allowed.has(name)) ? host : null;
}

export function resetDirectHostPolicy(): void {
  directFailures.clear();
}

export type DirectFailure = {
  callerAborted: boolean;
  timedOut: boolean;
  cancelled: boolean;
  idempotent: boolean;
};

export type DirectFailureVerdict = {
  action: "rethrow" | "fallback" | "giveUp";
  outcome: BridgeOutcome;
  demote: boolean;
};

export function classifyDirectFailure(failure: DirectFailure): DirectFailureVerdict {
  if (failure.callerAborted) return { action: "rethrow", outcome: "abort", demote: false };
  if (failure.timedOut) {
    return failure.idempotent
      ? { action: "fallback", outcome: "timeout", demote: true }
      : { action: "giveUp", outcome: "timeout", demote: true };
  }
  if (failure.cancelled) return { action: "rethrow", outcome: "abort", demote: false };
  return { action: "fallback", outcome: "error", demote: true };
}
