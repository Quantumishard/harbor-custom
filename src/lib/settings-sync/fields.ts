import type { Settings } from "@/lib/settings/types";
import { withLocalImages, withoutLocalImages } from "./local-images";
import { SETTING_SCOPES } from "./scopes";

export type PrefsDoc = { v: 1; fields: Record<string, unknown> };
type SyncedScope = "shared" | "platform";

/** Longest single value sent, so a pasted image or stylesheet cannot fill the section. */
export const MAX_FIELD_CHARS = 24_000;

const KEYS = Object.keys(SETTING_SCOPES) as Array<keyof Settings>;
export const SHARED_FIELDS = KEYS.filter((k) => SETTING_SCOPES[k] === "shared");
export const PLATFORM_FIELDS = KEYS.filter((k) => SETTING_SCOPES[k] === "platform");

export function fieldsOf(scope: SyncedScope): Array<keyof Settings> {
  return scope === "shared" ? SHARED_FIELDS : PLATFORM_FIELDS;
}

/** Settings with pictures the user chose, which may be files or carry a key. */
const PICTURED = new Set<keyof Settings>(["homeRows", "libraryGroups"]);

/** The background image and custom font are files on this device, so only the rest of a theme travels. */
function outgoing(key: keyof Settings, value: unknown): unknown {
  if (PICTURED.has(key)) return withoutLocalImages(value);
  if (key !== "theme" || !value || typeof value !== "object") return value;
  const { backgroundImage: _image, customFontId: _font, ...theme } = value as Settings["theme"];
  return theme;
}

function kindOf(value: unknown): string {
  if (Array.isArray(value)) return "array";
  return value === null ? "null" : typeof value;
}

export function readFields(settings: Settings, scope: SyncedScope): PrefsDoc {
  const fields: Record<string, unknown> = {};
  for (const key of fieldsOf(scope)) {
    const value = outgoing(key, settings[key]);
    if (value === undefined) continue;
    if (JSON.stringify(value).length > MAX_FIELD_CHARS) continue;
    fields[key] = value;
  }
  return { v: 1, fields };
}

export function parsePrefs(raw: unknown): PrefsDoc | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const fields = (raw as { fields?: unknown }).fields;
  if (!fields || typeof fields !== "object" || Array.isArray(fields)) return null;
  const clean = { ...(fields as Record<string, unknown>) };
  for (const name of Object.keys(clean) as Array<keyof Settings>) {
    const scope = SETTING_SCOPES[name];
    if (scope === "paid" || scope === "secret") delete clean[name];
  }
  return { v: 1, fields: clean };
}

/**
 * The settings change a received document asks for. Only fields of this scope are taken, whatever
 * the document holds, and a value of another kind than the current one is skipped: it comes from
 * a version of Harbor that stores the setting differently.
 */
export function patchFromPrefs(
  current: Settings,
  doc: PrefsDoc,
  scope: SyncedScope,
): Partial<Settings> {
  const patch: Record<string, unknown> = {};
  for (const key of fieldsOf(scope)) {
    if (!(key in doc.fields)) continue;
    const next = doc.fields[key];
    const now = current[key];
    const from = kindOf(now);
    const to = kindOf(next);
    if (from !== to && from !== "null" && from !== "undefined" && to !== "null") continue;
    if (to === "null" && from !== "null" && !NULLABLE.has(key)) continue;
    const value =
      key === "theme"
        ? {
            ...(next as object),
            backgroundImage: current.theme.backgroundImage,
            customFontId: current.theme.customFontId,
          }
        : PICTURED.has(key)
          ? withLocalImages(next, now)
          : next;
    const changed = JSON.stringify(outgoing(key, value)) !== JSON.stringify(outgoing(key, now));
    if (changed) patch[key] = value;
  }
  return patch as Partial<Settings>;
}

const NULLABLE = new Set<keyof Settings>([
  "animeWatchedThreshold",
  "nonAnimeWatchedThreshold",
  "pickerModernSort",
]);
