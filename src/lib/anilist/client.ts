import { ANILIST_GRAPHQL_URL } from "./config";
import { getSession } from "./session";
import { safeFetch } from "@/lib/safe-fetch";
import { AnilistApiError } from "./errors";
export { AnilistApiError } from "./errors";

type GraphqlResponse<T> = { data?: T; errors?: Array<{ message: string }> };

// AniList's anonymous bucket is shared by every read-only surface. Once it is
// exhausted, retrying immediately only burns more requests, so reads fail fast
// for the retry window instead of sleeping inside the request.
let anonymousCooldownUntil = 0;
// Authenticated limits are per-token and bursty; one short retry absorbs a
// transient 429 without holding a page for the full Retry-After window.
const AUTH_RETRY_MAX_MS = 5_000;

function rateLimitWaitMs(retryAfter: string | null): number {
  const retry = Number(retryAfter ?? "60");
  const seconds = Number.isFinite(retry) ? Math.min(Math.max(retry, 1), 60) : 60;
  return seconds * 1000;
}

function doFetch(
  query: string,
  variables: Record<string, unknown>,
  token: string | null,
  signal?: AbortSignal,
): Promise<Response> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    Accept: "application/json",
  };
  if (token) headers["Authorization"] = `Bearer ${token}`;
  const deadline = AbortSignal.timeout(15000);
  return safeFetch(ANILIST_GRAPHQL_URL, {
    method: "POST",
    signal: signal ? AbortSignal.any([deadline, signal]) : deadline,
    headers,
    body: JSON.stringify({ query, variables }),
  });
}

export async function anilistRequest<T>(
  query: string,
  variables: Record<string, unknown> = {},
  accessToken?: string,
  skipAuth = false,
  signal?: AbortSignal,
): Promise<T> {
  signal?.throwIfAborted();
  const token = skipAuth ? null : (accessToken ?? getSession()?.accessToken ?? null);
  // The cooldown applies to the anonymous bucket whether the caller opted out
  // of auth explicitly or simply has no token.
  const anonymous = !token;
  const cooldownMs = anonymous ? anonymousCooldownUntil - Date.now() : 0;
  if (cooldownMs > 0) {
    throw new AnilistApiError(429, "anonymous rate limit cooldown", cooldownMs);
  }

  let res = await doFetch(query, variables, token, signal);

  if (res.status === 429) {
    const body = await res.text().catch(() => "");
    if (anonymous) {
      const retryAfterMs = rateLimitWaitMs(res.headers.get("retry-after"));
      anonymousCooldownUntil = Math.max(anonymousCooldownUntil, Date.now() + retryAfterMs);
      throw new AnilistApiError(429, body, retryAfterMs);
    }
    const waitMs = Math.min(rateLimitWaitMs(res.headers.get("retry-after")), AUTH_RETRY_MAX_MS);
    await new Promise((resolve) => setTimeout(resolve, waitMs));
    signal?.throwIfAborted();
    res = await doFetch(query, variables, token, signal);
    if (res.status === 429) {
      throw new AnilistApiError(
        429,
        await res.text().catch(() => ""),
        rateLimitWaitMs(res.headers.get("retry-after")),
      );
    }
  }

  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new AnilistApiError(res.status, body);
  }

  const json = (await res.json()) as GraphqlResponse<T>;
  if (json.errors && json.errors.length > 0) {
    throw new AnilistApiError(200, json.errors.map((e) => e.message).join("; "));
  }
  if (!json.data) throw new AnilistApiError(200, "Missing GraphQL data");
  return json.data as T;
}
