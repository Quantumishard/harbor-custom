import { activeProfileId } from "@/lib/active-profile-id";
import { settingsOwner } from "@/lib/layout-sync/owner";
import { isPlatformBound } from "@/lib/layout-sync/platform-layout";
import { syncIdFor } from "@/lib/profile-sync/id-map";
import { REMOTE_PREFIX, readJson, removeKey } from "@/lib/profile-sync/keys";
import { park, readParked } from "@/lib/profile-sync/parked";
import { isHydrated, revOf } from "@/lib/profile-sync/revs";
import { markSectionDirty, restoreParkedSection } from "@/lib/profile-sync/scheduler";
import { docKey, sectionAdapter } from "@/lib/profile-sync/sections";
import { setItemWithRecovery } from "@/lib/storage-recovery";
import type { AppliedToAll } from "./apply-to-all";
import { parsePrefs } from "./fields";
import { prefsSection, syncPlatform, type SyncPlatform } from "./platform";
import { LAYOUT, readRemotePrefs } from "./prefs-sections";

const APPLIED_KEY = `${REMOTE_PREFIX}applied`;
const ASKED_KEY = `${REMOTE_PREFIX}copy-asked`;

/** Player layouts are drawn for one kind of screen, so they never cross to another. */
export function crossPlatformFields(fields: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(fields).filter(
      ([key]) => !key.startsWith(LAYOUT) || !isPlatformBound(key.slice(LAYOUT.length)),
    ),
  );
}

function ownDoc(): { profileId: string; key: string } | null {
  const profileId = settingsOwner(activeProfileId());
  const syncId = syncIdFor(profileId);
  return syncId ? { profileId, key: docKey(prefsSection(syncPlatform()), syncId) } : null;
}

/** Other kinds of device the account holds settings of. */
export function copySources(): SyncPlatform[] {
  const own = ownDoc();
  if (!own || !isHydrated(own.key)) return [];
  return (["desktop", "phone", "tv"] as const).filter(
    (platform) =>
      platform !== syncPlatform() &&
      Object.keys(readRemotePrefs(own.profileId, platform)?.fields ?? {}).length > 0,
  );
}

/** Takes over another kind of device's settings. This device's own stay restorable. */
export function copyFromPlatform(platform: SyncPlatform): boolean {
  const own = ownDoc();
  const section = prefsSection(syncPlatform());
  const adapter = sectionAdapter(section);
  if (!own || !adapter) return false;
  const mine = parsePrefs(adapter.read(own.profileId));
  const theirs = readRemotePrefs(own.profileId, platform);
  if (!mine || !theirs) return false;
  park(own.key, mine, revOf(own.key));
  const fields = { ...mine.fields, ...crossPlatformFields(theirs.fields) };
  if (adapter.write(own.profileId, { v: 1, fields }) === false) return false;
  markSectionDirty(section, own.profileId);
  return true;
}

/** When this device's settings were last replaced, by joining the account or copying, or 0. */
export function replacedSettingsAt(): number {
  const own = ownDoc();
  return own ? (readParked(own.key)?.parkedAt ?? 0) : 0;
}

export function restoreReplacedSettings(): boolean {
  const own = ownDoc();
  return !!own && restoreParkedSection(prefsSection(syncPlatform()), own.profileId);
}

export function readLastApplied(): AppliedToAll | null {
  return readJson<AppliedToAll | null>(APPLIED_KEY, null);
}

export function writeLastApplied(applied: AppliedToAll | null): void {
  if (applied) setItemWithRecovery(APPLIED_KEY, JSON.stringify(applied));
  else removeKey(APPLIED_KEY);
}

/**
 * Whether to offer copying once: this is the first device of its kind on the account, and another
 * kind already has settings.
 */
export function shouldOfferCopy(): boolean {
  const own = ownDoc();
  if (!own || readJson<boolean>(ASKED_KEY, false) || readParked(own.key)) return false;
  return isHydrated(own.key) && revOf(own.key) <= 1 && copySources().length > 0;
}

export function dismissCopyOffer(): void {
  setItemWithRecovery(ASKED_KEY, "true");
}
