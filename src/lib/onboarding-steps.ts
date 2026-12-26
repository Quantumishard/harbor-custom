import { readBase } from "@/lib/profile-sync/base-store";
import { docKey } from "@/lib/profile-sync/sections";
import { parsePrefs } from "@/lib/settings-sync/fields";
import { prefsSection, type SyncPlatform } from "@/lib/settings-sync/platform";

const order = [
  "splash",
  "language",
  "welcome",
  "layout",
  "look",
  "tmdb",
  "stremio",
  "streaming",
  "subtitles",
  "taste",
  "done",
] as const;

export type StepId = (typeof order)[number];
export type SetupChoices = Partial<
  Record<"layout" | "streaming" | "subtitles" | "tmdb" | "stremio", boolean>
>;

// Read the first pull before this device starts uploading its own defaults.
// The merged settings alone always have a layout, providers and a subtitle language.
export function receivedChoices(syncId: string, platform: SyncPlatform): SetupChoices {
  const shared = parsePrefs(readBase(docKey("prefs.shared", syncId)))?.fields;
  const device = parsePrefs(readBase(docKey(prefsSection(platform), syncId)))?.fields;
  const streaming = shared?.streaming;
  const languages = shared?.preferredSubLangs;
  return {
    layout: device?.homeMode === "classic" || device?.homeMode === "harbor",
    streaming:
      !!streaming &&
      typeof streaming === "object" &&
      !Array.isArray(streaming) &&
      Object.values(streaming).some((on) => on === true),
    subtitles:
      Array.isArray(languages) &&
      languages.some((lang) => typeof lang === "string" && !!lang.trim()),
    tmdb: typeof shared?.tmdbKey === "string" && !!shared.tmdbKey.trim(),
  };
}

export function setupSteps(phone: boolean, covered: SetupChoices = {}): StepId[] {
  return order.filter((step) => {
    if (step === "look") return !phone;
    return !(step in covered && covered[step as keyof SetupChoices]);
  });
}

// A dot still denotes the step it showed when the user pressed it. If that
// step just arrived from the account, keep going in the same direction.
export function stepFrom(steps: StepId[], target: StepId, backwards: boolean): StepId {
  const start = order.indexOf(target);
  if (backwards) {
    for (let i = start; i >= 0; i--) if (steps.includes(order[i])) return order[i];
    return "splash";
  }
  return steps.find((id) => order.indexOf(id) >= start) ?? "done";
}
