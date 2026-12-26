import { isNuvioProviderActive } from "@/lib/active-profile-id";
import { HARBOR_API_BASE } from "@/lib/config/endpoints";
import { syncEnabled } from "@/lib/profile-sync/preference";
import { boundAccount } from "@/lib/profile-sync/revs";
import { safeFetch } from "@/lib/safe-fetch";
import { captureSessionScope, currentAuthor, primaryAccountId } from "@/lib/theme-auth";
import { authenticatedFetch } from "./authenticated-fetch";
import { secretsReadable } from "./secret-edits";

export class SecretRequestError extends Error {
  constructor(readonly status: number) {
    super("Account sync unavailable");
  }
}

export function accountHere(): string {
  if (!syncEnabled() || isNuvioProviderActive() || !secretsReadable()) return "";
  const account = primaryAccountId();
  return currentAuthor()?.id === account ? account : "";
}

export type Scope = NonNullable<ReturnType<typeof accountScope>>;

export function accountScope() {
  const unchanged = captureSessionScope();
  const account = accountHere();
  if (!account || account !== boundAccount()) return null;
  const current = () => unchanged() && accountHere() === account && boundAccount() === account;
  return { account, current };
}

export type Store = "stremio/sessions" | "paid-keys" | "trackers";

// The general JSON client includes response excerpts in errors. No part of this reply is diagnostic.
export async function postSecret<T>(
  scope: Scope,
  store: Store,
  action: "read" | "save" | "switch" | "remove" | "claim" | "release",
  body: object,
  match?: number,
): Promise<T> {
  const check = () => {
    if (!scope.current()) throw new SecretRequestError(0);
  };
  check();
  try {
    const response = await authenticatedFetch(
      `${HARBOR_API_BASE}/themes/api/identity/api/${store}/${action}`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(match && { "If-Match": `"${match}"` }),
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(15_000),
        redirect: "error",
        cache: "no-store",
      },
      (url, init) => {
        check();
        return safeFetch(url, init);
      },
    );
    check();
    if (!response.ok) throw new SecretRequestError(response.status);
    const result = await response.json();
    check();
    return result;
  } catch (error) {
    if (error instanceof SecretRequestError) throw error;
    throw new SecretRequestError(0);
  }
}
