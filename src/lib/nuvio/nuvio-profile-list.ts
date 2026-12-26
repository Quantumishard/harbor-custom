/**
 * The profiles of a Nuvio account. The account takes its list whole, so every change starts from
 * what it holds at that moment and waits for the change before it. An older list would take back
 * whatever another device did since.
 */

import { takingTurns } from "@/lib/in-turn";
import {
  getNuvioAccountId,
  isNuvioSignedIn,
  loadNuvioState,
  nuvioFetch,
  updateNuvioState,
} from "./nuvio-client";
import { clearNuvioSlot } from "./nuvio-slot";
import { fetchNuvioAddons } from "./nuvio-sync";
import type { NuvioProfile, ProfilePushPayload } from "./nuvio-types";
import { unfinished } from "./nuvio-unfinished";

export const MAX_NUVIO_PROFILES = 6;

/** Says what is different afterwards. Done twice, it makes no more difference than once. */
export type ProfilesChange = (profiles: NuvioProfile[]) => NuvioProfile[];

const inTurn = takingTurns();
const nothing: ProfilesChange = (profiles) => profiles;

/** What one account holds, as far as this PC knows, and the changes that are on their way to it. */
let line = {
  account: null as string | null,
  held: [] as NuvioProfile[],
  waiting: [] as ProfilesChange[],
};
let changes = 0;

const seen = ({ held, waiting }: typeof line) =>
  waiting.reduce((profiles, change) => change(profiles), held);

const isChanging = (account: string | null) => line.account === account && line.waiting.length > 0;

const tell = (event: string, detail?: unknown) =>
  window.dispatchEvent(new CustomEvent(event, { detail }));

export function readAddonsOf(profileIndex: number): void {
  void fetchNuvioAddons(profileIndex).then(() => tell("harbor:nuvio-addons-changed"));
}

/** Sends a command for an account, and nothing once nobody or somebody else is signed in. */
const command = (name: string, body: object, account: string | null) =>
  nuvioFetch(
    `/rest/v1/rpc/${name}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    },
    () => isNuvioSignedIn() && getNuvioAccountId() === account,
  );

/** Whether the account did it. `false` can also mean that only its answer got lost. */
export async function tellNuvio(name: string, body: object, account: string): Promise<boolean> {
  try {
    let res = await command(
      name,
      { ...body, p_origin_client_id: "harbor-desktop-sync-client-01" },
      account,
    );
    // A server that is older than this parameter does not find the function with it.
    if (res.status === 404 || res.status === 400) res = await command(name, body, account);
    if (!res.ok) console.error(`[nuvio] ${name} failed:`, res.status, await res.text());
    return res.ok;
  } catch (err) {
    console.error(`[nuvio] ${name} failed`, err);
    return false;
  }
}

/** The profiles that the account holds, or null when it does not say. */
export async function askNuvioProfiles(
  account = getNuvioAccountId(),
): Promise<NuvioProfile[] | null> {
  if (!isNuvioSignedIn()) return null;
  try {
    const res = await command("sync_pull_profiles", {}, account);
    if (!res.ok) {
      console.warn("[nuvio] sync_pull_profiles returned status", res.status);
      return null;
    }
    const profiles = (await res.json()) as NuvioProfile[];
    if (!Array.isArray(profiles) || getNuvioAccountId() !== account) return null;
    // The first one cannot be removed, so whoever had somebody still has.
    const before = isChanging(account) ? line.held : loadNuvioState().profiles;
    if (profiles.length === 0 && before.length > 0) return null;
    return profiles.sort((a, b) => a.profile_index - b.profile_index);
  } catch (err) {
    console.error("[nuvio] failed to pull profiles", err);
    return null;
  }
}

/** The picture that only this PC has, because no server took it. */
export function localPictureOf(place: number): string | null {
  try {
    const picture = localStorage.getItem(`harbor.nuvio.local-avatar.${place}`)?.trim();
    // Older versions kept a copy of every picture, and brought back those that were taken away.
    return picture && !/^https?:/.test(picture) ? picture : null;
  } catch {
    return null;
  }
}

export function keepLocalPicture(place: number, picture: string | null): void {
  const name = `harbor.nuvio.local-avatar.${place}`;
  try {
    if (picture && !/^https?:/.test(picture)) localStorage.setItem(name, picture);
    else localStorage.removeItem(name);
  } catch {}
}

/** A profile as the account has it. The picture on this PC only counts while it has none there. */
function withLocalPicture(profile: NuvioProfile): NuvioProfile {
  const place = profile.profile_index;
  if (profile.avatar_url?.trim() || profile.avatar_id?.trim()) {
    keepLocalPicture(place, null);
    return profile;
  }
  const local = localPictureOf(place);
  return local ? { ...profile, avatar_url: local } : profile;
}

/** Whether the account gave the row an id yet. */
const isKnown = ({ id }: NuvioProfile) => Boolean(id) && !id.startsWith("temp-");

/** The places whose profile was removed, also when somebody new has the place since. */
export function leftPlaces(before: NuvioProfile[], profiles: NuvioProfile[]): number[] {
  // Nobody at all is no answer.
  if (profiles.length === 0) return [];
  return before
    .filter((was) => {
      const now = profiles.find((p) => p.profile_index === was.profile_index);
      return !now || (isKnown(was) && isKnown(now) && was.id !== now.id);
    })
    .map((was) => was.profile_index);
}

/**
 * Shows a list, and lets go of what this PC keeps for a profile that is not in it any more.
 * `others` are the places where somebody else may be now.
 */
function show(profiles: NuvioProfile[], others: number[] = []): void {
  const before = loadNuvioState();
  const at = (place: number) => (p: NuvioProfile) => p.profile_index === place;
  const was = before.profiles.find(at(before.activeProfileIndex));
  const open = profiles.find(at(before.activeProfileIndex)) ?? profiles[0];
  const activeProfileIndex = open?.profile_index ?? 1;
  updateNuvioState({ profiles, activeProfileIndex });
  for (const place of leftPlaces(before.profiles, profiles)) clearNuvioSlot(place);
  tell("harbor:nuvio-profiles-updated", profiles);
  const another = activeProfileIndex !== before.activeProfileIndex;
  if (another || was?.uses_primary_addons !== open?.uses_primary_addons) {
    tell("harbor:nuvio-profile-changed");
    readAddonsOf(activeProfileIndex);
  }
  // Nobody chose who is open now, so a PIN is asked as at the start.
  const stays = was && !others.includes(before.activeProfileIndex);
  if (!stays && open?.pin_enabled) tell("harbor:nuvio-profile-took-over");
}

/**
 * Pulls all profiles for the authenticated Nuvio user from Supabase.
 */
export async function pullNuvioProfiles(): Promise<void> {
  const account = getNuvioAccountId();
  // A change ends with the account's list. An answer from before it knows nothing about it.
  if (isChanging(account)) return;
  const before = changes;
  const profiles = await askNuvioProfiles(account);
  if (!profiles || changes !== before) return;
  const others = unfinished.hear(profiles);
  show(profiles.map(withLocalPicture), others);
}

/** What the account is told of a profile. It has no place for a picture that lives on this PC. */
function toPayload(p: NuvioProfile): ProfilePushPayload {
  const picture = p.avatar_url?.trim() ?? "";
  const avatar_url = /^https?:/.test(picture) && picture.length <= 2048 ? picture : null;
  return {
    profile_index: p.profile_index,
    name: p.name,
    avatar_color_hex: p.avatar_color_hex || "#1E88E5",
    uses_primary_addons: Boolean(p.uses_primary_addons),
    uses_primary_plugins: Boolean(p.uses_primary_plugins),
    avatar_id: p.avatar_id?.trim() || null,
    avatar_url,
    profile_background_id: p.profile_background_id || null,
    profile_background_url: p.profile_background_url || null,
  };
}

/** Sends the list that the account holds with a change in it; null when it did not get there. */
export async function saveNuvioProfiles(
  held: NuvioProfile[],
  change: ProfilesChange,
  account: string,
): Promise<ProfilesChange | null> {
  const p_profiles = change(held).map(toPayload);
  const list = { p_client_max_profiles: MAX_NUVIO_PROFILES, p_profiles };
  if (await tellNuvio("sync_push_profiles", list, account)) return change;
  const now = await askNuvioProfiles(account);
  const sent = (profiles: NuvioProfile[]) => JSON.stringify(profiles.map(toPayload));
  return now && sent(change(now)) === sent(now) ? change : null;
}

/**
 * Changes the account's list when it is this change's turn. `job` gives back what it changed, or
 * null when the account does not hold it; `preview` is seen here until then.
 */
export async function changeNuvioProfiles(
  job: (account: string) => Promise<ProfilesChange | null>,
  preview = nothing,
): Promise<boolean> {
  const account = getNuvioAccountId();
  if (!account || !isNuvioSignedIn()) return false;
  if (!isChanging(account)) line = { account, held: loadNuvioState().profiles, waiting: [] };
  const mine = line;
  changes += 1;
  mine.waiting.push(preview);
  if (preview !== nothing) show(seen(mine));
  return inTurn(async () => {
    const changed = await job(account).catch((err) => {
      console.error("[nuvio] failed to change the profiles", err);
      return null;
    });
    const now = await askNuvioProfiles(account);
    mine.waiting.shift();
    if (getNuvioAccountId() === account) {
      const held = now ?? (changed ?? nothing)(mine.held);
      const others = unfinished.hear(held);
      mine.held = now ? now.map(withLocalPicture) : held;
      show(seen(mine), others);
    }
    return changed !== null;
  });
}
