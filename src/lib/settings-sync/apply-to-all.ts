import { activeProfileId } from "@/lib/active-profile-id";
import { settingsOwner } from "@/lib/layout-sync/owner";
import { docKey, sectionAdapter } from "@/lib/profile-sync/sections";
import { syncIdFor } from "@/lib/profile-sync/id-map";
import { isHydrated } from "@/lib/profile-sync/revs";
import { markSectionDirty } from "@/lib/profile-sync/scheduler";
import type { Settings } from "@/lib/settings/types";
import { crossPlatformFields } from "./copy-platform";
import { parsePrefs } from "./fields";
import { SYNC_PLATFORMS, prefsSection, syncPlatform, type SyncPlatform } from "./platform";
import { THEME_FIELD, readRemotePrefs, writeRemotePrefs } from "./prefs-sections";
import { SETTING_SCOPES } from "./scopes";

/** What one "Apply to all devices" replaced, per platform, so it can be put back. */
export type AppliedToAll = {
  profileId: string;
  before: Partial<Record<SyncPlatform, Record<string, unknown>>>;
  applied: Record<string, unknown>;
};

function same(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

export function otherPlatforms(): SyncPlatform[] {
  const own = syncPlatform();
  return SYNC_PLATFORMS.filter((platform) => platform !== own);
}

/** Only once the account's copy of every platform is known may this device change it. */
export function canApplyToAll(profileId = settingsOwner(activeProfileId())): boolean {
  const syncId = syncIdFor(profileId);
  return !!syncId && SYNC_PLATFORMS.every((p) => isHydrated(docKey(prefsSection(p), syncId)));
}

/**
 * Gives every other platform this device's values, for all platform settings or just `keys`.
 * Returns what was replaced, or null when sync is not ready.
 */
export function applyToAll(keys?: ReadonlyArray<keyof Settings>): AppliedToAll | null {
  const profileId = settingsOwner(activeProfileId());
  if (!canApplyToAll(profileId)) return null;
  const mine = parsePrefs(sectionAdapter(prefsSection(syncPlatform()))?.read(profileId));
  if (!mine) return null;
  const applied: Record<string, unknown> = keys
    ? Object.fromEntries(
        keys
          .filter((key) => SETTING_SCOPES[key] === "platform" && key in mine.fields)
          .map((key) => [key, mine.fields[key]]),
      )
    : crossPlatformFields(mine.fields);
  // A custom theme is only a name elsewhere without its definition.
  if ("theme" in applied && THEME_FIELD in mine.fields) {
    applied[THEME_FIELD] = mine.fields[THEME_FIELD];
  }
  const before: AppliedToAll["before"] = {};
  for (const platform of otherPlatforms()) {
    // A kind of device the account has never seen starts with its own settings and may copy later.
    const fields = readRemotePrefs(profileId, platform)?.fields;
    if (!fields || Object.keys(fields).length === 0) continue;
    const changed = Object.keys(applied).filter(
      (key) => (key in fields || key === THEME_FIELD) && !same(fields[key], applied[key]),
    );
    if (changed.length === 0) continue;
    const next = { ...fields };
    for (const key of changed) next[key] = applied[key];
    if (!writeRemotePrefs(profileId, platform, { v: 1, fields: next })) continue;
    before[platform] = Object.fromEntries(
      changed.filter((key) => key in fields).map((key) => [key, fields[key]]),
    );
    markSectionDirty(prefsSection(platform), profileId);
  }
  return { profileId, before, applied };
}

/** Puts back what applyToAll replaced, except settings changed again since on that platform. */
export function undoApplyToAll({ profileId, before, applied }: AppliedToAll): void {
  for (const [platform, previous] of Object.entries(before) as Array<
    [SyncPlatform, Record<string, unknown>]
  >) {
    const fields = { ...readRemotePrefs(profileId, platform)?.fields };
    for (const [key, value] of Object.entries(previous)) {
      if (same(fields[key], applied[key])) fields[key] = value;
    }
    if (
      !(THEME_FIELD in previous) &&
      THEME_FIELD in applied &&
      !same(fields.theme, applied.theme)
    ) {
      delete fields[THEME_FIELD];
    }
    if (writeRemotePrefs(profileId, platform, { v: 1, fields })) {
      markSectionDirty(prefsSection(platform), profileId);
    }
  }
}
