import { ownsSettings } from "@/lib/layout-sync/owner";
import { readSettingsFor, writeSettingsFor } from "@/lib/layout-sync/store";
import { secretsSettled } from "@/lib/secret-store";
import { PAID_FIELDS } from "@/lib/settings-sync/scopes";
import type { Settings } from "@/lib/settings/types";
import { postSecret, type Scope } from "./secret-api";
import { readNote, writeNote, type PaidKeys } from "./secret-edits";

type Fields = Record<string, { value: string; revision: number }>;
export type PaidProfile = { profile: string; fields: Fields };

export function rememberPaidOwner(id: string, account: string) {
  if (!ownsSettings(id) || !secretsSettled()) return;
  const settings = readSettingsFor(id);
  if (!settings) return;
  const notes = readNote<PaidKeys>(id, "paid");
  let changed = false;
  for (const name of PAID_FIELDS) {
    if (!settings[name] || notes[name]?.account) continue;
    notes[name] = { account };
    changed = true;
  }
  if (changed) writeNote(id, "paid", notes);
}

export async function syncPaidKeys(
  scope: Scope,
  id: string,
  profile: string,
  remote: Fields,
  on: boolean,
) {
  if (!ownsSettings(id) || !secretsSettled() || !scope.current()) return;
  const settings = readSettingsFor(id);
  if (!settings) return;
  const { account } = scope;
  const notes = readNote<PaidKeys>(id, "paid");
  const send: Fields = {};
  const patch: Partial<Settings> = {};
  for (const name of PAID_FIELDS) {
    const here = settings[name];
    if (typeof here !== "string" || here.length > 512) continue;
    const before = notes[name];
    if (before?.account && before.account !== account && here) continue;
    if (!on) {
      if (here || before) notes[name] = { account };
      continue;
    }
    const there = remote[name];
    if (
      there &&
      (typeof there.value !== "string" ||
        there.value.length > 512 ||
        !Number.isSafeInteger(there.revision) ||
        there.revision <= 0)
    )
      continue;
    const edited = before?.account === account && before.edit === here;
    // Only a deliberate deletion of the version this device shared can clear another device.
    const clear =
      edited &&
      !here &&
      before.value &&
      before.revision === there?.revision &&
      before.value === there?.value;
    if ((here && (!there || edited)) || clear) {
      if (here !== there?.value) send[name] = { value: here, revision: there?.revision ?? 0 };
      else notes[name] = { account, ...there };
    } else if (there && (!here || (before?.account === account && here === before.value))) {
      if (here !== there.value) Object.assign(patch, { [name]: there.value });
      notes[name] = { account, ...there };
    } else if (here) notes[name] = { account };
  }
  if (Object.keys(patch).length && !writeSettingsFor(id, patch)) return;
  writeNote(id, "paid", notes);
  if (!Object.keys(send).length) return;
  const { revision } = await postSecret<{ revision: number }>(scope, "paid-keys", "save", {
    profile,
    fields: send,
  });
  if (!scope.current() || !Number.isSafeInteger(revision)) return;
  const latest = readNote<PaidKeys>(id, "paid");
  for (const [name, { value }] of Object.entries(send)) {
    if (latest[name]?.edit === notes[name]?.edit) latest[name] = { account, value, revision };
  }
  writeNote(id, "paid", latest);
}
