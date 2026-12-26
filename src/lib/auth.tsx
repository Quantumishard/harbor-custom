import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { stremioSourceProfileId, useProfiles, type Profile } from "./profiles";
import { t } from "@/lib/i18n";
import {
  getUser,
  login as apiLogin,
  invalidateLibraryCache,
  StremioRefusal,
  type User,
} from "./stremio";
import { clearStremioFreshWatched } from "./stremio-watched-sync";
import { clearCwCache } from "./continue-watching";
import { clearWatchlistCache } from "./watchlist";
import { isMadeUpAccount, stremioSessionKey, writeStremioSession } from "./stremio-session";
import { noteSignIn, signInOwner } from "./account/secret-edits";
import { changeWatchedAccount } from "./stremio-watched-accounts";

type Session = { authKey: string; user: User };
type AuthValue = {
  user: User | null;
  authKey: string | null;
  signIn: (
    email: string,
    password: string,
    remember?: boolean,
    setup?: () => boolean,
  ) => Promise<void>;
  signInWithKey: (authKey: string, setup?: () => boolean) => Promise<void>;
  signOut: () => void;
};

export function readProfileSession(id: string): Session | null {
  try {
    const raw = localStorage.getItem(stremioSessionKey(id));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Session;
    if (!parsed?.authKey || !parsed?.user) return null;
    return parsed;
  } catch {
    return null;
  }
}

function writeProfileSession(id: string, session: Session | null): void {
  try {
    writeStremioSession(id, session ? JSON.stringify(session) : null);
  } catch {
    return;
  }
}

import { activeProfileId, isNuvioProviderActive, stremioProfileId } from "./active-profile-id";

export function readActiveStremioAuthKey(): string | null {
  if (isNuvioProviderActive()) return null;
  try {
    const raw = localStorage.getItem("harbor.profiles.v1");
    if (!raw) return null;
    const state = JSON.parse(raw) as { profiles?: Profile[]; activeId?: string | null };
    const profiles = Array.isArray(state.profiles) ? state.profiles : [];
    const active = profiles.find((p) => p.id === state.activeId) ?? null;
    const sourceId = stremioSourceProfileId(active, profiles);
    if (!sourceId) return null;
    return readProfileSession(sourceId)?.authKey ?? null;
  } catch {
    return null;
  }
}

export function readPrimaryStremioSession(): Session | null {
  try {
    const raw = localStorage.getItem("harbor.profiles.v1");
    if (raw) {
      const state = JSON.parse(raw) as { profiles?: Profile[]; activeId?: string | null };
      const profiles = Array.isArray(state.profiles) ? state.profiles : [];
      const active =
        profiles.find((p) => p.id === state.activeId) ??
        profiles.find((p) => p.isPrimary) ??
        profiles[0] ??
        null;
      const sourceId = stremioSourceProfileId(active, profiles);
      if (sourceId) {
        const sess = readProfileSession(sourceId);
        if (sess) return sess;
      }
      for (const p of profiles) {
        const sess = readProfileSession(p.id);
        if (sess) return sess;
      }
    }
    return readProfileSession("default");
  } catch {
    return null;
  }
}

export function resolveEffectiveStremioAuthKey(authKey?: string | null): string | null {
  if (authKey) return authKey;
  return readPrimaryStremioSession()?.authKey ?? null;
}

/** Signs `next` in to a profile, or whoever is there out. */
export function changeSession(profileId: string, next: Session | null): void {
  const before = readProfileSession(profileId);
  writeProfileSession(profileId, next);
  changeWatchedAccount(profileId, before?.user._id ?? null, next?.user._id ?? null);

  // The copies that are left are those of the account before.
  clearStremioFreshWatched(profileId);
  clearWatchlistCache(profileId);
  clearCwCache();
  invalidateLibraryCache();
  for (const changed of [
    "harbor:stremio-account-changed",
    "harbor:watched-changed",
    "harbor:continue-watching-updated",
  ])
    window.dispatchEvent(new CustomEvent(changed));
}

export function clearPrimaryStremioSession(): void {
  try {
    const raw = localStorage.getItem("harbor.profiles.v1");
    if (raw) {
      const state = JSON.parse(raw) as { profiles?: Profile[]; activeId?: string | null };
      const profiles = Array.isArray(state.profiles) ? state.profiles : [];
      for (const p of profiles) changeSession(p.id, null);
    }
    changeSession("default", null);
  } catch {}
}

/** Stremio may not answer at first, and a key alone does not say whose account it is. */
export async function ownerOf(authKey: string): Promise<User> {
  let refusal: unknown;
  for (const pause of [0, 1_000, 3_000]) {
    if (pause) await new Promise((done) => setTimeout(done, pause));
    try {
      const user = await getUser(authKey);
      if (user?._id) return user;
    } catch (error) {
      refusal = error;
    }
  }
  // Only a "no" has Stremio's own words.
  if (refusal instanceof StremioRefusal) throw refusal;
  throw new Error(t("Check your connection and try again."));
}

const Ctx = createContext<AuthValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const { profiles, activeProfile, updateProfile } = useProfiles();
  const sourceId = stremioSourceProfileId(activeProfile, profiles);

  const [session, setSession] = useState<Session | null>(() =>
    sourceId ? readProfileSession(sourceId) : null,
  );
  const [provider, setProvider] = useState<string>(() =>
    typeof localStorage !== "undefined"
      ? localStorage.getItem("harbor.account-provider") || "stremio"
      : "stremio",
  );

  useEffect(() => {
    const handler = () => {
      setProvider(
        typeof localStorage !== "undefined"
          ? localStorage.getItem("harbor.account-provider") || "stremio"
          : "stremio",
      );
    };
    window.addEventListener("harbor:account-provider-changed", handler);
    window.addEventListener("storage", handler);
    return () => {
      window.removeEventListener("harbor:account-provider-changed", handler);
      window.removeEventListener("storage", handler);
    };
  }, []);

  const isNuvio = isNuvioProviderActive() || provider === "nuvio";

  useEffect(() => {
    const load = () => setSession(sourceId ? readProfileSession(sourceId) : null);
    load();
    window.addEventListener("harbor:session-restored", load);
    return () => window.removeEventListener("harbor:session-restored", load);
  }, [sourceId]);

  // commitSession/signOut can change the Stremio account without a profile
  // event. The owner key reads the session for this exact source profile, so the
  // stored write must land before subscribers recompute it.
  useEffect(() => {
    window.dispatchEvent(new CustomEvent("harbor:stremio-account-changed"));
  }, [session, sourceId]);

  // What was watched under a made-up id goes to whoever signs in next, so ask who it is before that.
  useEffect(() => {
    if (!session || !sourceId || !isMadeUpAccount(session.user._id)) return;
    let left = false;
    void getUser(session.authKey)
      .then((user) => {
        if (left || !user?._id) return;
        if (readProfileSession(sourceId)?.authKey !== session.authKey) return;
        const known = { authKey: session.authKey, user };
        changeSession(sourceId, known);
        setSession(known);
      })
      .catch(() => {});
    return () => {
      left = true;
    };
  }, [session, sourceId]);

  const commitSession = useCallback(
    (fresh: Session, account: string, setup?: () => boolean) => {
      // With Nuvio in use a profile of Nuvio's is open, and those have no Stremio account.
      const profileId = isNuvioProviderActive() ? stremioProfileId() : activeProfile?.id;
      if (setup) {
        if (
          !setup() ||
          !profileId ||
          profileId !== activeProfileId() ||
          account !== signInOwner(profileId)
        )
          throw new Error("Setup changed");
        if (readProfileSession(profileId) || (sourceId && readProfileSession(sourceId))) return;
      }
      if (account !== signInOwner(profileId)) return;
      if (activeProfile?.shareStremioWith) {
        updateProfile(activeProfile.id, { shareStremioWith: null });
      }
      if (profileId) {
        changeSession(profileId, fresh);
        noteSignIn(profileId, "stremio", true, account, !!setup);
      }
      // Somebody else may have been opened while Stremio was asked.
      if (!profileId || profileId === stremioProfileId()) setSession(fresh);
    },
    [activeProfile, updateProfile, sourceId],
  );

  const signIn = useCallback(
    async (email: string, password: string, _remember?: boolean, setup?: () => boolean) => {
      const account = signInOwner(activeProfile?.id);
      commitSession(await apiLogin(email, password), account, setup);
    },
    [activeProfile, commitSession],
  );

  const signInWithKey = useCallback(
    async (authKey: string, setup?: () => boolean) => {
      const key = authKey.trim();
      if (!key) throw new Error("No sign-in key received. Try again.");
      const account = signInOwner(activeProfile?.id);
      commitSession({ authKey: key, user: await ownerOf(key) }, account, setup);
    },
    [activeProfile, commitSession],
  );

  const signOut = useCallback(() => {
    if (isNuvioProviderActive()) {
      clearPrimaryStremioSession();
    } else if (activeProfile?.shareStremioWith) {
      // The account and what was watched with it are somebody else's.
      updateProfile(activeProfile.id, { shareStremioWith: null });
    } else if (activeProfile) {
      changeSession(activeProfile.id, null);
    }
    if (activeProfile && !isNuvioProviderActive()) noteSignIn(activeProfile.id, "stremio", false);
    setSession(null);
  }, [activeProfile, updateProfile]);

  const value = useMemo<AuthValue>(
    () => ({
      user: isNuvio ? null : (session?.user ?? null),
      authKey: isNuvio ? null : (session?.authKey ?? null),
      signIn,
      signInWithKey,
      signOut,
    }),
    [isNuvio, session, signIn, signInWithKey, signOut],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAuth() {
  const v = useContext(Ctx);
  if (!v) throw new Error("useAuth outside AuthProvider");
  return v;
}

/** Who is signed in to Stremio, for the pages that sign in and out. They ask with Nuvio in use too. */
export function useStremioUser(): User | null {
  const { user } = useAuth();
  const [, lookAgain] = useState({});
  useEffect(() => {
    const onChange = () => lookAgain({});
    window.addEventListener("harbor:stremio-account-changed", onChange);
    return () => window.removeEventListener("harbor:stremio-account-changed", onChange);
  }, []);
  return user ?? (isNuvioProviderActive() ? readPrimaryStremioSession()?.user : null) ?? null;
}
