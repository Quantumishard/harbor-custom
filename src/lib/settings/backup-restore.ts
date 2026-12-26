import {
  readActiveSource,
  restoreSettingsSecrets,
  settingsFileAfterRestore,
  sourceKeyFor,
  MIRROR_KEY,
  SHARED_KEY,
  PROFILES_KEY,
} from "./profile-store";
import { parseSecrets, settingsSecretsKeyForBlob } from "./secret-fields";
import { writeSettingsFile } from "./file-store";
import { setItemWithRecovery } from "@/lib/storage-recovery";

const LEGACY_KEY = "harbor.settings.v1";
const PROFILE_KEY = /^harbor\.settings\.(?:default|p_[a-z0-9]+_[a-z0-9]+)$/;

// Both run in the page, with all that Harbor may do.
const CODE_FIELDS = ["customJs", "customHtml"] as const;
type Code = Partial<Record<(typeof CODE_FIELDS)[number], string>>;

function codeOf(raw: string | null | undefined): Code {
  try {
    const blob = decode(raw ?? "{}");
    const code = CODE_FIELDS.map((field) => {
      const value = blob[field];
      // Harbor writes only text there. Anything else is no reason to overlook the other field.
      const text = typeof value === "string" ? value : value == null ? "" : JSON.stringify(value);
      return [field, text.trim() ? text : ""];
    });
    return Object.fromEntries(code) as Code;
  } catch {
    return {};
  }
}

/** Whether Harbor could read the settings of somebody from there: a file can name anybody. */
export function isSettingsKey(key: string): boolean {
  return key === MIRROR_KEY || key.startsWith(`${MIRROR_KEY}.`);
}

/** The code among the settings of this PC, by the name of the settings. */
export function settingsCodeHere(): Record<string, Code> {
  return Object.fromEntries(
    Object.keys(localStorage)
      .filter(isSettingsKey)
      .map((key) => [key, codeOf(localStorage.getItem(key))]),
  );
}

const isHere = (here: Record<string, Code>, field: (typeof CODE_FIELDS)[number], code: string) =>
  Object.values(here).some((known) => known[field] === code);

/** Whether the settings of a backup bring code along that is not on this PC. */
export function bringsCode(data: Record<string, string>): boolean {
  const here = settingsCodeHere();
  return Object.keys(data).some((key) => {
    if (!isSettingsKey(key)) return false;
    const code = codeOf(data[key]);
    return CODE_FIELDS.some((field) => code[field] && !isHere(here, field, code[field]));
  });
}

/** The restored settings with the code that was in their place here instead of an unknown one. */
export function withoutNewCode(raw: string, target: string, here: Record<string, Code>): string {
  const code = codeOf(raw);
  const back = CODE_FIELDS.filter((field) => code[field] && !isHere(here, field, code[field]));
  if (back.length === 0) return raw;
  const kept = back.map((field) => [field, here[target]?.[field] ?? ""]);
  return JSON.stringify({ ...decode(raw), ...Object.fromEntries(kept) });
}

/** The poster services of this PC, by the name of the settings. A file can lack them, for the key. */
export function posterServicesHere(): Record<string, unknown> {
  const here: Record<string, unknown> = {};
  for (const key of Object.keys(localStorage).filter(isSettingsKey)) {
    try {
      here[key] = decode(localStorage.getItem(key) ?? "{}").posterBaseUrl;
    } catch {
      // Settings that cannot be read have nothing to keep.
    }
  }
  return here;
}

export function isSettingsBackupBlob(key: string): boolean {
  return key === MIRROR_KEY || key === SHARED_KEY || key === LEGACY_KEY || PROFILE_KEY.test(key);
}

type SettingsSource = ReturnType<typeof readActiveSource>;
type RestorePlan = {
  source: string;
  records: Record<string, string>;
  /** Restored blob key to the backup blob it came from, whose secret scope it takes over. */
  origins: Record<string, string>;
  active: string | null;
};

function decode(raw: string): Record<string, unknown> {
  const value: unknown = JSON.parse(raw);
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("Invalid settings in backup");
  }
  return value as Record<string, unknown>;
}

/** Profile-scoped settings must not be merged by blob size. The mirror identifies
 * the effective settings of the exporting profile; a full backup preserves its
 * roster and all canonical profile blobs instead. */
export function planSettingsRestore(
  data: Record<string, string>,
  destination: SettingsSource,
  now = Date.now(),
): RestorePlan | null {
  const blobs = Object.fromEntries(
    Object.entries(data)
      .filter(([key]) => isSettingsBackupBlob(key))
      .map(([key, raw]) => [key, decode(raw)]),
  );
  if (Object.keys(blobs).length === 0) return null;
  const full = data[PROFILES_KEY] != null;
  const source = sourceKeyFor(destination.profileId, destination.linked);
  const declaredSource = blobs[MIRROR_KEY]?._savedSource;
  const candidates = full
    ? [source, SHARED_KEY, MIRROR_KEY, LEGACY_KEY]
    : [
        typeof declaredSource === "string" && isSettingsBackupBlob(declaredSource)
          ? declaredSource
          : null,
        MIRROR_KEY,
        SHARED_KEY,
        LEGACY_KEY,
      ];
  const profiles = Object.keys(blobs).filter((key) => PROFILE_KEY.test(key));
  const activeKey =
    candidates.find((key): key is string => key != null && blobs[key] != null) ??
    (!full && profiles.length === 1 ? profiles[0] : undefined);
  if (!full && !activeKey) throw new Error("Backup has no identifiable active settings");

  const stamp = (blob: Record<string, unknown>, key: string) =>
    JSON.stringify({ ...blob, _savedAt: now, _savedSource: key });
  const records: Record<string, string> = {};
  const origins: Record<string, string> = {};
  if (full) {
    for (const [key, blob] of Object.entries(blobs)) {
      if (key !== SHARED_KEY && !PROFILE_KEY.test(key)) continue;
      records[key] = stamp(blob, key);
      origins[key] = key;
    }
  }
  const activeRaw = activeKey ? stamp(blobs[activeKey], source) : null;
  if (activeKey && activeRaw !== null) {
    records[source] = activeRaw;
    records[MIRROR_KEY] = activeRaw;
    origins[source] = activeKey;
  }
  return { source, records, origins, active: activeRaw };
}

/** Run as the last restore step, after other asynchronous restore work.
 * Complete the queued native write before the caller reloads the app.
 * With `codeHere`, code that is not among it stays out. A poster service that the file lacks stays. */
export async function restoreSettingsBackup(
  data: Record<string, string>,
  codeHere?: Record<string, Code>,
  postersHere: Record<string, unknown> = {},
): Promise<void> {
  const plan = planSettingsRestore(data, readActiveSource());
  if (!plan) return;
  for (const [key, raw] of Object.entries(plan.records)) {
    const target = key === MIRROR_KEY ? plan.source : key;
    const settings = codeHere ? withoutNewCode(raw, target, codeHere) : raw;
    // Whatever stands in the file wins, so this goes in front of it.
    plan.records[key] = JSON.stringify({ posterBaseUrl: postersHere[target], ...decode(settings) });
  }
  if (plan.active !== null) plan.active = plan.records[plan.source];
  for (const [key, raw] of Object.entries(plan.records)) {
    if (!setItemWithRecovery(key, raw)) {
      throw new Error("Could not persist restored settings");
    }
  }
  for (const [target, origin] of Object.entries(plan.origins)) {
    const scope = settingsSecretsKeyForBlob(origin);
    const blobs = target === plan.source ? [target, MIRROR_KEY] : [target];
    restoreSettingsSecrets(blobs, target, parseSecrets(scope ? data[scope] : null));
  }
  if (plan.active !== null) {
    await writeSettingsFile(await settingsFileAfterRestore(plan.active), { strict: true });
  }
}
