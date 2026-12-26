import type { Settings } from "@/lib/settings/types";
import { prefsSection, syncPlatform, type PrefsSection } from "./platform";
import { SETTING_SCOPES } from "./scopes";

/** The synced sections a settings change belongs to. */
export function sectionsForPatch(patch: Partial<Settings>): PrefsSection[] {
  const out = new Set<PrefsSection>();
  for (const key of Object.keys(patch) as Array<keyof Settings>) {
    const scope = SETTING_SCOPES[key];
    if (scope === "shared" || scope === "key") out.add("prefs.shared");
    else if (scope === "platform") out.add(prefsSection(syncPlatform()));
  }
  return [...out];
}
