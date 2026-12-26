import { readLocalRoster } from "@/lib/profile-sync/roster-store";

/**
 * Linked profiles share one set of settings, lists and layouts on a device, so only one of them
 * may carry that set to the account. Otherwise each linked profile would sync its own copy of the
 * same data and the copies would overwrite each other.
 */
export function settingsOwner(profileId: string): string {
  const roster = readLocalRoster();
  const profile = roster.find((p) => p.id === profileId);
  if (!profile || profile.settingsLinked === false) return profileId;
  const linked = roster.filter((p) => p.settingsLinked !== false);
  return (linked.find((p) => p.isPrimary) ?? linked[0] ?? profile).id;
}

export function ownsSettings(profileId: string): boolean {
  return settingsOwner(profileId) === profileId;
}

/** The profile whose copy of the stores that this device keeps only once is synced. */
export function ownsDeviceStores(profileId: string): boolean {
  return readLocalRoster().find((p) => p.isPrimary)?.id === profileId;
}
