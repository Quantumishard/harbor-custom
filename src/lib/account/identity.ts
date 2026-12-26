import {
  applyAuthResult,
  applyServerUser,
  captureSessionScope,
  refreshToken,
  type RawUser,
} from "@/lib/theme-auth";
import { getJson, postJson } from "./client";

type AuthResult = { token: string; refresh: string; user: RawUser };
type AuthResultWithCode = AuthResult & { recoveryCode: string };

export async function registerIdentity(
  username: string,
  password: string,
): Promise<{ recoveryCode: string }> {
  const isCurrent = captureSessionScope();
  const d = await postJson<AuthResultWithCode>("/identity/api/register", { username, password });
  if (!isCurrent()) throw new Error("Account changed");
  applyAuthResult(d);
  return { recoveryCode: d.recoveryCode };
}

export async function loginIdentity(
  username: string,
  password: string,
  stillHere?: () => boolean,
): Promise<void> {
  const isCurrent = captureSessionScope();
  const d = await postJson<AuthResult>("/identity/api/login", { username, password });
  if (!isCurrent() || (stillHere && !stillHere())) throw new Error("Account changed");
  applyAuthResult(d);
}

export async function recoverIdentity(
  username: string,
  recoveryCode: string,
  password: string,
): Promise<{ recoveryCode: string }> {
  const isCurrent = captureSessionScope();
  const d = await postJson<AuthResultWithCode>("/identity/api/recover", {
    username,
    recoveryCode,
    password,
  });
  if (!isCurrent()) throw new Error("Account changed");
  applyAuthResult(d);
  return { recoveryCode: d.recoveryCode };
}

export async function refreshSession(): Promise<void> {
  if (!(await refreshToken())) throw new Error("Session refresh failed.");
}

export async function setAccountPassword(password: string): Promise<void> {
  const d = await postJson<{ user: RawUser }>(
    "/identity/api/password/set",
    { password },
    { bearer: true },
  );
  applyServerUser(d.user);
}

export async function signInWithHandoff(
  token: string,
  refresh: string | null,
  stillHere?: () => boolean,
): Promise<void> {
  if (!token) throw new Error("Missing Harbor session");
  const isCurrent = captureSessionScope();
  const controller = new AbortController();
  // Finish before the handoff host reports its 20-second timeout.
  const timer = setTimeout(() => controller.abort(), 15_000);
  try {
    const { user } = await getJson<{ user: RawUser }>("/identity/api/me", {
      bearer: token,
      signal: controller.signal,
    });
    if (!isCurrent() || controller.signal.aborted || (stillHere && !stillHere()))
      throw new Error("Account changed");
    if (
      typeof user?.id !== "string" ||
      !user.id.trim() ||
      typeof user.username !== "string" ||
      !user.username.trim()
    ) {
      throw new Error("Invalid Harbor account response");
    }
    applyAuthResult({ token, refresh, user });
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchMe(): Promise<void> {
  const d = await getJson<{ user: RawUser }>("/identity/api/me", { bearer: true }).catch(
    () => null,
  );
  if (d?.user) applyServerUser(d.user);
}
