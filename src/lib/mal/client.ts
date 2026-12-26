import { MAL_API_BASE } from "./config";
import { getSession } from "./session";
import { sameMalSession } from "./session-owner";
import { activeProfileId } from "@/lib/active-profile-id";
import { resolveMalRequestUrl } from "./url";

export class MalApiError extends Error {
  constructor(
    public status: number,
    public body: string,
  ) {
    super(`MAL HTTP ${status}: ${body.slice(0, 200)}`);
  }
}

async function tauriFetch(input: string, init?: RequestInit): Promise<Response> {
  if ("__TAURI_INTERNALS__" in window) {
    const { fetch: tauriFetchFn } = await import("@tauri-apps/plugin-http");
    return tauriFetchFn(input, init as Record<string, unknown>) as unknown as Response;
  }
  return fetch(input, init);
}

export async function malRequest<T>(
  path: string,
  options: {
    method?: string;
    body?: URLSearchParams;
    accessToken?: string;
    signal?: AbortSignal;
  } = {},
): Promise<T> {
  options.signal?.throwIfAborted();
  const profile = activeProfileId();
  const session = getSession();
  const owned = () => activeProfileId() === profile && sameMalSession(session, getSession());
  const token = options.accessToken ?? session?.accessToken ?? null;
  const headers: Record<string, string> = {
    Accept: "application/json",
  };
  if (token) headers["Authorization"] = `Bearer ${token}`;
  if (options.body) headers["Content-Type"] = "application/x-www-form-urlencoded";

  const requestUrl = resolveMalRequestUrl(MAL_API_BASE, path);

  let res = await tauriFetch(requestUrl, {
    method: options.method ?? "GET",
    headers,
    body: options.body?.toString(),
    signal: options.signal,
  });

  if (res.status === 401 && !options.accessToken && owned()) {
    const { ensureRefreshed } = await import("./auth");
    if (!owned()) throw new DOMException("MAL account changed", "AbortError");
    const refreshed = await ensureRefreshed();
    options.signal?.throwIfAborted();
    if (refreshed && owned() && sameMalSession(session, refreshed)) {
      headers["Authorization"] = `Bearer ${refreshed.accessToken}`;
      res = await tauriFetch(requestUrl, {
        method: options.method ?? "GET",
        headers,
        body: options.body?.toString(),
        signal: options.signal,
      });
    }
  }

  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new MalApiError(res.status, body);
  }

  return (await res.json()) as T;
}
