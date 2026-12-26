import { getSession, setSession } from "./session";
import { inheritMalSessionOwner } from "./session-owner";
import { ensureRefreshed } from "./auth";

let inflight: Promise<void> | null = null;

async function tauriFetch(input: string, init?: RequestInit): Promise<Response> {
  if ("__TAURI_INTERNALS__" in window) {
    const { fetch: tauriFetchFn } = await import("@tauri-apps/plugin-http");
    return tauriFetchFn(input, init as Record<string, unknown>) as unknown as Response;
  }
  return fetch(input, init);
}

export function validateMalSession(): Promise<void> {
  if (inflight) return inflight;
  inflight = run().finally(() => {
    inflight = null;
  });
  return inflight;
}

async function run(): Promise<void> {
  const session = getSession();
  if (!session) return;
  try {
    const res = await tauriFetch("https://api.myanimelist.net/v2/users/@me", {
      headers: { Authorization: `Bearer ${session.accessToken}` },
    });
    // This signs out by itself when the account does not renew the sign-in any more.
    if (res.status === 401) await ensureRefreshed();
    if (!res.ok) return;
    const { name = session.userName, picture } = (await res.json()) as {
      name?: string;
      picture?: string;
    };
    if (getSession() !== session) return;
    if (name === session.userName && picture === session.avatar) return;
    const next = { ...session, userName: name, avatar: picture };
    inheritMalSessionOwner(session, next);
    setSession(next);
  } catch {
    // Nobody answered. That says nothing about the sign-in.
  }
}
