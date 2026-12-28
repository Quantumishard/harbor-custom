const SENSITIVE_HEADERS = new Set([
  "authorization",
  "proxy-authorization",
  "x-api-key",
  "x-goog-api-key",
  "api-key",
  "simkl-api-key",
  "x-auth-token",
  "x-harbor-auth",
  "x-harbor-subtitle-credential",
  "cookie",
]);

const HARBOR_POLICY_ERROR =
  /blocked internal target|too many redirects|redirect(?: url| bad scheme| from https| cannot| cross-origin)|cross-origin redirect|response size limit exceeded|subtitle credential/i;

export function hasSensitiveRequestHeaders(headers: HeadersInit | undefined): boolean {
  if (!headers) return false;
  try {
    let found = false;
    new Headers(headers).forEach((_value, name) => {
      if (SENSITIVE_HEADERS.has(name.toLowerCase())) found = true;
    });
    return found;
  } catch {
    if (Array.isArray(headers)) {
      return headers.some(([name]) => SENSITIVE_HEADERS.has(String(name).toLowerCase()));
    }
    if (typeof headers === "object") {
      return Object.keys(headers).some((name) => SENSITIVE_HEADERS.has(name.toLowerCase()));
    }
    return true;
  }
}

/** Same check as hasSensitiveRequestHeaders, returning the names for allowlist checks. */
export function sensitiveRequestHeaderNames(headers: HeadersInit | undefined): string[] {
  if (!headers) return [];
  const found: string[] = [];
  try {
    new Headers(headers).forEach((_value, name) => {
      const low = name.toLowerCase();
      if (SENSITIVE_HEADERS.has(low)) found.push(low);
    });
    return [...new Set(found)];
  } catch {
    if (Array.isArray(headers)) {
      for (const [name] of headers) {
        const low = String(name).toLowerCase();
        if (SENSITIVE_HEADERS.has(low)) found.push(low);
      }
      return [...new Set(found)];
    }
    if (typeof headers === "object") {
      for (const name of Object.keys(headers)) {
        const low = name.toLowerCase();
        if (SENSITIVE_HEADERS.has(low)) found.push(low);
      }
      return [...new Set(found)];
    }
    return [...SENSITIVE_HEADERS];
  }
}

export function isHarborFetchPolicyError(error: unknown): boolean {
  let message: string;
  if (error instanceof Error) message = `${error.name}: ${error.message}`;
  else if (typeof error === "string") message = error;
  else {
    try {
      message = JSON.stringify(error) ?? "";
    } catch {
      message = String(error);
    }
  }
  return HARBOR_POLICY_ERROR.test(message);
}

export function shouldFallbackToPluginHttp(error: unknown, init?: RequestInit): boolean {
  return !hasSensitiveRequestHeaders(init?.headers) && !isHarborFetchPolicyError(error);
}
