import { useEffect, useState, useSyncExternalStore } from "react";
import { accountHere } from "@/lib/account/secret-api";
import { useStremioSessionRestore } from "@/lib/account/secret-sync";
import * as anilist from "@/lib/anilist/session";
import * as mal from "@/lib/mal/session";
import { useSyncEnabled } from "@/lib/profile-sync/preference";
import { boundAccount } from "@/lib/profile-sync/revs";
import { useSyncStatus } from "@/lib/profile-sync/use-sync-status";
import { useSettings } from "@/lib/settings";
import * as simkl from "@/lib/simkl/session";
import { currentAuthor, subscribeAuthor } from "@/lib/theme-auth";
import * as trakt from "@/lib/trakt/session";
import { SETUP_KEY_NAMES, type HandoffProgress } from "@/lib/tv-handoff/handoff-protocol";

export function useSetupProgress(signedIn = false) {
  const author = useSyncExternalStore(subscribeAuthor, currentAuthor);

  const { settings } = useSettings();
  const enabled = useSyncEnabled();
  const { phase, lastPullAt } = useSyncStatus();
  const restore = useStremioSessionRestore(true);
  const restored = useStremioSessionRestore() === "restored";
  const [finished, setFinished] = useState("");
  const account = enabled && author ? accountHere() : "";
  const pulled = !!account && !!lastPullAt && boundAccount() === account;
  const bringing = !!account && finished !== account;

  // The scheduler pulls on sign-in. Only hold setup for that first pull.
  useEffect(() => {
    if (!account) {
      setFinished("");
      return;
    }
    if (!bringing) return;
    const timer = setTimeout(() => setFinished(account), 20_000);
    return () => clearTimeout(timer);
  }, [account, bringing]);

  useEffect(() => {
    if (!bringing) return;
    if (phase === "first-pull-failed" || phase === "no-refresh" || (pulled && restore !== "asking"))
      setFinished(account);
  }, [account, bringing, phase, pulled, restore]);

  const done: HandoffProgress["done"] = [];
  if (author) done.push("harbor");
  if (signedIn || restored) done.push("stremio");
  if (settings.tmdbKey.trim()) done.push("tmdb");

  const services: HandoffProgress["services"] = [];
  if (useSyncExternalStore(trakt.subscribeSession, trakt.isAuthenticated)) services.push("Trakt");
  if (useSyncExternalStore(anilist.subscribeSession, anilist.isAuthenticated))
    services.push("AniList");
  if (useSyncExternalStore(mal.subscribeSession, mal.isAuthenticated)) services.push("MyAnimeList");
  if (useSyncExternalStore(simkl.subscribeSession, simkl.isAuthenticated)) services.push("Simkl");
  for (const field of Object.keys(SETUP_KEY_NAMES) as Array<keyof typeof SETUP_KEY_NAMES>) {
    const name = SETUP_KEY_NAMES[field];
    if (settings[field]?.trim() && !services.includes(name)) services.push(name);
  }
  return { done, services, bringing, account, pulled, restored };
}
