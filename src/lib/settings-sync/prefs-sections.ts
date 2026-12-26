import { applyPlatformLayout, readPlatformLayout } from "@/lib/layout-sync/platform-layout";
import { applyPortableTheme, readPortableTheme } from "@/lib/layout-sync/portable-theme";
import { ownsDeviceStores, ownsSettings } from "@/lib/layout-sync/owner";
import { layoutWired, readSettingsFor, writeSettingsFor } from "@/lib/layout-sync/store";
import { REMOTE_PREFIX, readJson } from "@/lib/profile-sync/keys";
import { readBase } from "@/lib/profile-sync/base-store";
import { syncIdFor } from "@/lib/profile-sync/id-map";
import { mergeRecords } from "@/lib/profile-sync/merge3";
import { docKey, registerSection } from "@/lib/profile-sync/sections";
import type { SectionAdapter } from "@/lib/profile-sync/types";
import type { Settings } from "@/lib/settings/types";
import { setItemWithRecovery } from "@/lib/storage-recovery";
import { getThemeById } from "@/lib/theme";
import { MAX_FIELD_CHARS, parsePrefs, patchFromPrefs, readFields, type PrefsDoc } from "./fields";
import {
  dropKeys,
  keyPatch,
  keysArePrivate,
  noteKeyEdits,
  settleKeys,
  withOwnKeys,
} from "./synced-keys";
import {
  SYNC_PLATFORMS,
  prefsSection,
  syncPlatform,
  type PrefsSection,
  type SyncPlatform,
} from "./platform";

/** Layout stores outside the settings blob travel in the same document under this prefix. */
export const LAYOUT = "layout.";
/** The definition of the custom theme in use, without which its id means nothing elsewhere. */
export const THEME_FIELD = "customTheme";

function themeAvailable(theme: unknown): boolean {
  const preset = (theme as Settings["theme"] | undefined)?.preset;
  return typeof preset === "string" && (preset === "custom" || getThemeById(preset) !== null);
}

function layoutOf(fields: Record<string, unknown>): Record<string, unknown> {
  const layout: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(fields)) {
    if (key.startsWith(LAYOUT)) layout[key.slice(LAYOUT.length)] = value;
  }
  return layout;
}

function baseFields(profileId: string, section: PrefsSection): Record<string, unknown> {
  const syncId = syncIdFor(profileId);
  return (syncId && parsePrefs(readBase(docKey(section, syncId)))?.fields) || {};
}

function mergePrefs(local: unknown, incoming: unknown, base: unknown): unknown {
  const mine = parsePrefs(local);
  const theirs = parsePrefs(incoming);
  if (!theirs) return local;
  if (!mine) return theirs;
  const before = parsePrefs(base)?.fields ?? null;
  const merged = mergeRecords(before, mine.fields, theirs.fields);
  return { v: 1, fields: settleKeys(merged, mine.fields, before) } satisfies PrefsDoc;
}

function ownSection(scope: "shared" | "platform", section: PrefsSection): SectionAdapter {
  return {
    parkOnAdopt: true,
    merge: mergePrefs,
    read: (profileId) => {
      if (!layoutWired() || !ownsSettings(profileId)) return null;
      const settings = readSettingsFor(profileId);
      if (!settings) return null;
      const received = baseFields(profileId, section);
      const extra: Record<string, unknown> = {};
      if (scope === "platform") {
        const theme = readPortableTheme(settings.theme.preset);
        if (theme && JSON.stringify(theme).length <= MAX_FIELD_CHARS) extra[THEME_FIELD] = theme;
        // A theme that could not be applied here must not be undone for the devices that have it.
        if (received.theme && !themeAvailable(received.theme)) extra.theme = received.theme;
        if (ownsDeviceStores(profileId)) {
          for (const [key, value] of Object.entries(readPlatformLayout(layoutOf(received)))) {
            extra[LAYOUT + key] = value;
          }
        }
      }
      // Fields this version does not know, or could not send, keep the account's value.
      const fields = { ...received, ...readFields(settings, scope).fields, ...extra };
      return {
        v: 1,
        fields:
          scope === "shared"
            ? withOwnKeys(profileId, settings, received, fields)
            : dropKeys(fields),
      } satisfies PrefsDoc;
    },
    write: (profileId, value) => {
      if (!layoutWired()) return false;
      if (!ownsSettings(profileId)) return true;
      const doc = parsePrefs(value);
      const settings = readSettingsFor(profileId);
      if (!doc || !settings) return false;
      if (scope === "platform") applyPortableTheme(doc.fields[THEME_FIELD]);
      const patch = patchFromPrefs(settings, doc, scope);
      if (patch.theme && !themeAvailable(patch.theme)) delete patch.theme;
      if (scope === "shared" && !keysArePrivate(profileId))
        Object.assign(patch, keyPatch(settings, doc.fields));
      if (Object.keys(patch).length > 0 && !writeSettingsFor(profileId, patch)) return false;
      noteKeyEdits(profileId, patch);
      if (scope === "platform" && ownsDeviceStores(profileId)) {
        applyPlatformLayout(layoutOf(doc.fields));
      }
      return true;
    },
  };
}

function remoteKey(profileId: string, platform: SyncPlatform): string {
  return `${REMOTE_PREFIX}${profileId}.${platform}`;
}

/** Settings of another platform, as the account last reported them. */
export function readRemotePrefs(profileId: string, platform: SyncPlatform): PrefsDoc | null {
  return parsePrefs(readJson<unknown>(remoteKey(profileId, platform), null));
}

export function writeRemotePrefs(
  profileId: string,
  platform: SyncPlatform,
  doc: PrefsDoc,
): boolean {
  return setItemWithRecovery(remoteKey(profileId, platform), JSON.stringify(doc));
}

function remoteSection(platform: SyncPlatform): SectionAdapter {
  return {
    merge: mergePrefs,
    read: (profileId) => readRemotePrefs(profileId, platform),
    write: (profileId, value) => {
      const doc = parsePrefs(value);
      return doc ? writeRemotePrefs(profileId, platform, doc) : false;
    },
  };
}

export function registerPrefsSections(): void {
  registerSection("prefs.shared", ownSection("shared", "prefs.shared"));
  const own = syncPlatform();
  for (const platform of SYNC_PLATFORMS) {
    const section = prefsSection(platform);
    registerSection(
      section,
      platform === own ? ownSection("platform", section) : remoteSection(platform),
    );
  }
}
