/**
 * The picture of an account at another service, worn by a profile. Everybody on this PC shares
 * these accounts, so a profile wears one only when it asked for it. What tells is the picture
 * itself: whoever took another one since then wears that one.
 */

import { useEffect } from "react";
import { nuvioAccountId } from "@/lib/active-profile-id";
import { useProfiles } from "@/lib/profiles";
import { readJson } from "@/lib/profile-sync/keys";

export type AvatarService = "anilist" | "mal" | "simkl" | "trakt";

/** The last pictures of each account, so that a profile with an older one gets the new one. */
const PICTURES_KEY = "harbor.service-avatars.v1";
const PICTURES_KEPT = 5;

/** What the profiles wore before, until Harbor is closed. */
const before = new Map<string, { account: string | null; avatar: string | null }>();

// Nuvio row ids stay with the slots even when the people exchange places.
if (typeof window !== "undefined")
  window.addEventListener("harbor:nuvio-slots-changed", (event) => {
    for (const slot of (event as CustomEvent<number[]>).detail) before.delete(`nuvio-${slot}`);
  });

function picturesOf(service: AvatarService, userName: string | null): string[] {
  return readJson<Record<string, string[]>>(PICTURES_KEY, {})[`${service}/${userName}`] ?? [];
}

export function rememberServiceAvatar(
  service: AvatarService,
  userName: string | null,
  picture: string,
): void {
  const known = picturesOf(service, userName);
  if (!userName || known[0] === picture) return;
  const pictures = [picture, ...known.filter((older) => older !== picture)];
  const all = readJson<Record<string, string[]>>(PICTURES_KEY, {});
  all[`${service}/${userName}`] = pictures.slice(0, PICTURES_KEPT);
  try {
    localStorage.setItem(PICTURES_KEY, JSON.stringify(all));
  } catch {
    /* The profile keeps the picture that it has. */
  }
}

/** Gives the open profile the account's new picture when it wears an older one of it. */
export function useNewServiceAvatar(
  service: AvatarService,
  userName: string | null,
  picture: string | null,
): void {
  const { activeProfile, updateProfile } = useProfiles();
  useEffect(() => {
    if (!picture || !activeProfile) return;
    const { id, avatar } = activeProfile;
    if (avatar && avatar !== picture && picturesOf(service, userName).includes(avatar))
      updateProfile(id, { avatar: picture }, { insteadOf: avatar });
    rememberServiceAvatar(service, userName, picture);
  }, [service, userName, picture, activeProfile?.id]);
}

/** Whether the open profile wears the account's picture, and the switch for it. */
export function useServiceAvatar(
  service: AvatarService,
  userName: string | null,
  picture: string | null,
): { worn: boolean; wear: (on: boolean) => void } {
  const { activeProfile, updateProfile } = useProfiles();
  const avatar = activeProfile?.avatar ?? null;
  const worn =
    avatar !== null && (avatar === picture || picturesOf(service, userName).includes(avatar));
  const wear = (on: boolean) => {
    if (!activeProfile) return;
    const { id } = activeProfile;
    const account = id.startsWith("nuvio-") ? nuvioAccountId() : null;
    const previous = before.get(id);
    const restore = previous?.account === account ? previous.avatar : null;
    updateProfile(id, { avatar: on ? picture : restore });
    if (on) before.set(id, { account, avatar });
  };
  return { worn, wear };
}
