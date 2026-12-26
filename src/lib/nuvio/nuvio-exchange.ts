/**
 * "Make primary": two profiles of a Nuvio account change places. The account cannot do that in one
 * step, and Harbor can be closed or lose the connection after any of them. So a note is written
 * first, and whoever holds the note can finish:
 *
 * 1. both get each other's history and keep their own, which takes nothing from anybody;
 * 2. the names change places, in one command;
 * 3. what is there now has to fit the names: PINs, histories, and what this PC keeps.
 *
 * Whether the names went or not, also when another device changed them since, the third step looks
 * at who is where and makes the rest fit. So it ends as before or as wanted, and never mixed.
 */

import {
  getNuvioAccountId,
  isNuvioSignedIn,
  loadNuvioState,
  nuvioFetch,
  updateNuvioState,
} from "./nuvio-client";
import {
  askNuvioProfiles,
  changeNuvioProfiles,
  leftPlaces,
  localPictureOf,
  saveNuvioProfiles,
  type ProfilesChange,
} from "./nuvio-profile-list";
import {
  changeNuvioSessionPlaces,
  forgetWhoOpenedNuvio,
  knownNuvioPin,
  nuvioKidOf,
  verifyNuvioPin,
} from "./nuvio-profiles";
import { changeOfNuvioSlots, clearNuvioSlot } from "./nuvio-slot";
import {
  pullWatchedItemsFromNuvio,
  pullWatchProgressSnapshotFromNuvio,
  readNuvioHistories,
  settleNuvioHistories,
  shareNuvioHistories,
  type NuvioHistoryOf,
} from "./nuvio-sync";
import type { NuvioProfile } from "./nuvio-types";
import { unfinished } from "./nuvio-unfinished";
import {
  flushSecrets,
  getSecret,
  NUVIO_EXCHANGE_PINS_PREFIX,
  secretsDurable,
  secretsInNativeStore,
  setSecret,
} from "@/lib/secret-store";

type Pair<T> = [T, T];

/** Whose add-ons and plugins a profile uses. */
type Uses = Pick<NuvioProfile, "uses_primary_addons" | "uses_primary_plugins">;
// The add-ons stay with the place, so this is how the former first one keeps them.
const OF_THE_FIRST: Uses = { uses_primary_addons: true, uses_primary_plugins: true };

/** Everything the account says of two profiles, each at the place of the other one. */
const exchangeOf =
  (
    [one, two]: (NuvioProfile | undefined)[],
    { uses_primary_addons, uses_primary_plugins } = OF_THE_FIRST,
  ): ProfilesChange =>
  (profiles) =>
    profiles.map((p) => {
      if (!one || !two) return p;
      if (p.profile_index === one.profile_index)
        return { ...two, id: one.id, profile_index: one.profile_index, uses_primary_addons: false };
      if (p.profile_index === two.profile_index)
        return {
          ...one,
          id: two.id,
          profile_index: two.profile_index,
          uses_primary_addons,
          uses_primary_plugins,
        };
      return p;
    });

/** Who was at place 1 and who was at the other one, in this order. */
type Two = { place: number; people: Pair<NuvioProfile> };

/** What is needed to finish, about the two as they were before. */
type Note = Two & {
  histories: Pair<NuvioHistoryOf>;
  /** Whether they have changed places in what this PC keeps, and in the account as last heard. */
  here: boolean;
  there: boolean | "asked";
  /** Whether a PIN may be at the wrong place, also because another device changed theirs back. */
  pinsMoved?: boolean;
  /** Whether the PINs are where they belong now that the names have changed places. */
  pinsFit?: boolean;
  /** What was watched later than this is nobody's but the person's who is at that place. */
  until: number;
};

const nameOf = (account: string) => `harbor.nuvio.exchange.v1.${account}`;

function readNote(account: string | null): Note | null {
  try {
    return account && JSON.parse(localStorage.getItem(nameOf(account)) ?? "null");
  } catch {
    return null;
  }
}

const keep = (account: string, note: Note) =>
  localStorage.setItem(nameOf(account), JSON.stringify(note));

/** The account changes a PIN only for somebody who knows it, so they are kept until the end. */
type Pins = Pair<string | null>;
const pinsOf = (account: string) => `${NUVIO_EXCHANGE_PINS_PREFIX}.${account}`;

function readPins(account: string, { people }: Note): Pins | null {
  if (!people.some((person) => person.pin_enabled)) return [null, null];
  return JSON.parse(getSecret(pinsOf(account)) ?? "null");
}

/** Whether they are where the next start finds them. */
async function keepPins(account: string, pins: Pins | null): Promise<boolean> {
  setSecret(pinsOf(account), pins && JSON.stringify(pins));
  await flushSecrets();
  return secretsInNativeStore() ? secretsDurable() : getSecret(pinsOf(account)) !== null;
}

const at = (profiles: NuvioProfile[], place: number) =>
  profiles.find((p) => p.profile_index === place);

/** The two rows as they are now. A row that was made since belongs to somebody else. */
const rowsOf = ({ place, people }: Two, profiles: NuvioProfile[]) =>
  [1, place].map((where, i) => {
    const row = at(profiles, where);
    return row?.id === people[i].id ? row : undefined;
  });

const LOOKS = ["name", "avatar_color_hex", "avatar_id", "avatar_url"] as const;
/** The account knows nothing of a picture that is only on this PC. */
const lookOf = (person: NuvioProfile, look: (typeof LOOKS)[number]) =>
  (look === "avatar_url" ? person[look]?.match(/^https?:.*/)?.[0] : person[look]) || null;
const likeness = (row: NuvioProfile | undefined, person: NuvioProfile) =>
  row ? LOOKS.filter((look) => lookOf(row, look) === lookOf(person, look)).length : 0;

/** Whether the two are in each other's place in a list; `otherwise` when their looks do not say. */
function changedPlaces(of: Two, profiles: NuvioProfile[], otherwise: boolean): boolean {
  const [first, second] = rowsOf(of, profiles);
  const [one, two] = of.people;
  const asBefore = likeness(first, one) + likeness(second, two);
  const changed = likeness(first, two) + likeness(second, one);
  return changed === asBefore ? otherwise : changed > asBefore;
}

function changedOwners(places: number[]): void {
  if (places.length)
    window.dispatchEvent(new CustomEvent("harbor:nuvio-slots-changed", { detail: places }));
}

/** They change places in what this PC keeps. `false` when the storage has no room for it. */
function changeHere(two: Two, shown: ProfilesChange, writeDown = () => {}): boolean {
  const { place } = two;
  const kept = changeOfNuvioSlots(1, place);
  try {
    kept.move();
    writeDown();
  } catch (err) {
    console.error("[nuvio] this PC has no room to let two profiles change places", err);
    kept.undo();
    return false;
  }
  // Neither of them is a child: one was the first profile, and a child cannot become it.
  for (const where of [1, place]) localStorage.removeItem(`harbor.nuvio.kid.${where}`);
  changeNuvioSessionPlaces(1, place);
  changedOwners([1, place]);
  const { profiles, activeProfileIndex } = loadNuvioState();
  const list = shown(profiles);
  // Somebody new has one of the places: what is there now belongs to the one who had it before.
  rowsOf(two, list).forEach((row, i) => row ?? clearNuvioSlot([1, place][i]));
  updateNuvioState({
    profiles: list,
    activeProfileIndex: { 1: place, [place]: 1 }[activeProfileIndex] ?? activeProfileIndex,
  });
  return true;
}

/** The same for two with a note: they are where it says from now on. */
function moveHere(account: string, note: Note, changed: boolean, shown: ProfilesChange): boolean {
  if (note.here === changed) return true;
  const moved = changeHere(note, shown, () => keep(account, { ...note, here: changed }));
  if (moved) note.here = changed;
  return moved;
}

function tellEverybody(): void {
  for (const event of [
    "harbor:nuvio-profile-changed",
    "harbor:active-profile-changed",
    "harbor:secondary-privileges-changed",
    "harbor:nuvio-playback-updated",
    "harbor:local-cw-changed",
  ])
    window.dispatchEvent(new CustomEvent(event));
}

/**
 * Two who changed places on another device, where nobody could write a note for this one. Gives back
 * the places where it is not sure who is there.
 */
function followAnotherDevice(before: NuvioProfile[], profiles: NuvioProfile[]): number[] {
  const unsure = new Set<number>();
  const one = at(before, 1);
  for (const two of one ? before.filter((p) => p !== one) : []) {
    const both: Two = { place: two.profile_index, people: [one!, two] };
    if (!changedPlaces(both, profiles, false)) continue;
    const sure = rowsOf(both, profiles).every(
      (row, i) => row && likeness(row, both.people[1 - i]) === LOOKS.length,
    );
    if (sure && changeHere(both, () => profiles)) {
      tellEverybody();
      break;
    }
    // Somebody has another name as well, or there is no room.
    unsure.add(1).add(both.place);
  }
  return [...unsure];
}

/** Whoever is at a place finds what is their own there, whichever answer of the account says so. */
function hear(profiles: NuvioProfile[]): number[] {
  const account = getNuvioAccountId();
  if (!account) return [];
  const before = loadNuvioState().profiles;
  const note = readNote(account);
  const others: number[] = [];
  if (note) {
    const changed = changedPlaces(note, profiles, note.here);
    if (changed !== note.here && moveHere(account, note, changed, () => profiles)) tellEverybody();
  } else others.push(...followAnotherDevice(before, profiles));
  others.push(...leftPlaces(before, profiles));
  // No PIN from before counts there.
  others.forEach(forgetWhoOpenedNuvio);
  changedOwners(others);
  return others;
}

/** A command about a PIN: whether the account took it, and what it said. It throws without an answer. */
async function askAboutPin(name: string, body: object, account: string) {
  const res = await nuvioFetch(
    `/rest/v1/rpc/${name}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    },
    () => getNuvioAccountId() === account,
  );
  if (!res.ok && res.status !== 400) throw new Error(`${name}: ${res.status}`);
  const said = await res.json().catch(() => null);
  const answer = Array.isArray(said) ? said[0] : said;
  if (answer?.retry_after_seconds) throw new Error(`${name}: too many tries`);
  return { taken: res.ok && answer?.unlocked !== false };
}

/**
 * Gives a place its own PIN instead of the other one's. Resolves to "refused" when the account
 * does not take it although nobody changed the PIN meanwhile, and to null when it did not answer.
 */
async function changePin(
  account: string,
  place: number,
  own: string | null,
  others: string | null,
): Promise<"done" | "refused" | null> {
  const p_profile_id = place;
  const opensWith = async (p_pin: string) =>
    (await askAboutPin("verify_profile_pin", { p_profile_id, p_pin }, account)).taken;
  try {
    const current = others ? { p_current_pin: others } : {};
    const { taken } = own
      ? await askAboutPin("set_profile_pin", { p_profile_id, p_pin: own, ...current }, account)
      : await askAboutPin("clear_profile_pin", { p_profile_id, ...current }, account);
    if (taken) return "done";
    if (!others) return "refused";
    // It has its own by now, or one that somebody chose since. Both are right. The own one is
    // tried first: the account closes a profile after a few PINs that are wrong.
    if (own && (await opensWith(own))) return "done";
    return (await opensWith(others)) ? "refused" : "done";
  } catch (err) {
    console.error("[nuvio] a PIN could not go along with its profile", err);
    return null;
  }
}

/** Whether the two have changed places, and what the account holds at both of them. */
type Settled = { changed: boolean; names: ProfilesChange };

/** Makes everything fit the names that the account has now; null when something is still to do. */
async function settle(account: string): Promise<Settled | null> {
  const note = readNote(account);
  if (!note) return null;
  const pins = readPins(account, note);
  // The file with them could not be read this time. The next start tries again.
  if (!pins && !secretsInNativeStore()) return null;
  const held = await askNuvioProfiles(account);
  if (!held?.length) return null;
  const changed = changedPlaces(note, held, note.there !== false);
  note.pinsMoved ||= changed || note.there === "asked";
  note.there = changed;
  keep(account, note);
  const names: ProfilesChange = (profiles) =>
    profiles.map((p) => {
      const row = [1, note.place].includes(p.profile_index) && at(held, p.profile_index);
      if (!row) return p;
      const picture = row.avatar_url || row.avatar_id ? null : localPictureOf(p.profile_index);
      return picture ? { ...row, avatar_url: picture } : row;
    });
  if (!moveHere(account, note, changed, names)) return null;

  const rows = rowsOf(note, held);
  const who = changed ? [1, 0] : [0, 1];
  const goBack = () => saveNuvioProfiles(held, exchangeOf(rows, note.people[1]), account);
  // Nobody knows the PINs any more: the names go back to them, unless they went along already.
  if (!pins && changed && !note.pinsFit && rows.every(Boolean)) {
    await goBack();
    return null;
  }
  // One is set before the other one is taken away: a refusal then finds both as they were.
  for (const i of !pins ? [] : pins[who[0]] ? [0, 1] : [1, 0]) {
    const [row, own, others] = [rows[i], pins![who[i]], pins![who[1 - i]]];
    const wrong = own ? others !== null || !row?.pin_enabled : row?.pin_enabled;
    if (!row || !note.pinsMoved || own === others || !wrong) continue;
    const answer = await changePin(account, row.profile_index, own, others);
    if (answer === "done") {
      // The final refresh can fail, leaving names() to supply the confirmed PIN state.
      row.pin_enabled = own !== null;
      continue;
    }
    // Then they go back, and the next look at the account finds them as before.
    if (answer === "refused" && changed) await goBack();
    return null;
  }
  note.pinsFit = changed;
  keep(account, note);
  const settled = await settleNuvioHistories(
    rows.map((row, i) => ({
      slot: row?.profile_index,
      own: note.histories[who[i]],
      others: note.histories[who[1 - i]],
    })),
    account,
    note.until,
  );
  if (!settled) return null;
  localStorage.removeItem(nameOf(account));
  await keepPins(account, null);
  return { changed, names };
}

const PAUSES_MS = [0, 1000, 4000];

async function finish(account: string): Promise<Settled | null> {
  for (const pause of PAUSES_MS) {
    if (pause) await new Promise((resolve) => setTimeout(resolve, pause));
    const settled = await settle(account);
    if (settled) return settled;
  }
  console.error("[nuvio] two profiles have not changed places completely, Harbor goes on later");
  return null;
}

const nothing: ProfilesChange = (profiles) => profiles;
let running = 0;

/** One change of the account's list after the other, and nothing else is sent meanwhile. */
async function inOrder(job: (account: string) => Promise<ProfilesChange | null>) {
  running += 1;
  try {
    return await changeNuvioProfiles(job);
  } finally {
    running -= 1;
  }
}

Object.assign(unfinished, {
  hear,
  // PINs without a note are left when Harbor was closed right after the note went.
  waits: (account: string) =>
    running === 0 && (readNote(account) !== null || getSecret(pinsOf(account)) !== null),
  // Who is where is not known, so what somebody watches could be sent to the other one.
  holdsBack: (account: string) => running > 0 || readNote(account)?.there === "asked",
  finish: () =>
    inOrder(async (account) => {
      if (readNote(account)) return (await settle(account))?.names ?? null;
      await keepPins(account, null);
      return nothing;
    }),
});

/**
 * Makes another Nuvio profile the first one of the account. Resolves to true when it is, with
 * everything that belongs to it.
 */
export async function transferPrimaryNuvioProfile(
  targetSlotIndex: number,
  options?: { sourcePin?: string; targetPin?: string },
): Promise<boolean> {
  if (!isNuvioSignedIn() || targetSlotIndex <= 1 || targetSlotIndex > 6) return false;
  // A child profile cannot become the primary profile
  if (nuvioKidOf(targetSlotIndex)) return false;
  // Whom the person sees at that place, should an earlier change still have to be finished.
  const left = readNote(getNuvioAccountId());
  const moved = await inOrder(async (account) => {
    if (readNote(account)) {
      const settled = await finish(account);
      if (!settled) return null;
      if (left?.place === targetSlotIndex && left.here !== settled.changed) return settled.names;
    }
    return exchange(account, targetSlotIndex, options);
  });
  if (moved) tellEverybody();
  return moved;
}

async function exchange(
  account: string,
  place: number,
  options?: { sourcePin?: string; targetPin?: string },
): Promise<ProfilesChange | null> {
  const stop = (why: string) => {
    console.warn(`[nuvio] Primary profile transfer aborted: ${why}`);
    return null;
  };
  const twoOf = (profiles: NuvioProfile[] | null): Pair<NuvioProfile> | null => {
    const [one, two] = [1, place].map((where) => profiles && at(profiles, where));
    return one && two ? [one, two] : null;
  };
  const people = twoOf(await askNuvioProfiles(account));
  if (!people) return stop("the account does not have both");

  const pins = people.map(({ profile_index, pin_enabled }, i) => {
    if (!pin_enabled) return null;
    return [options?.sourcePin, options?.targetPin][i]?.trim() || knownNuvioPin(profile_index);
  });
  if (pins.includes(undefined)) return stop("a PIN is not known");

  // The account is asked, not this PC: another device may have changed a PIN.
  for (const [i, { profile_index }] of people.entries()) {
    const pin = pins[i];
    if (!pin) continue;
    const ask = { skipProfilePull: true, askAccount: true };
    if (!(await verifyNuvioPin(profile_index, pin, ask)).unlocked) return stop("a PIN is wrong");
  }

  // What this PC keeps for the two is brought up to date. A part of a history is no history.
  const pulled = await Promise.all(
    [1, place].flatMap((where) => [
      pullWatchedItemsFromNuvio(where, { force: true, allowInactiveSlot: true }),
      pullWatchProgressSnapshotFromNuvio(where, account),
    ]),
  ).catch(() => [null]);
  if (pulled.includes(null)) return stop("could not read a complete history of both");

  const histories = await readNuvioHistories(1, place, account);
  if (!histories) return stop("could not read what both have watched");
  const note: Note = {
    place,
    people,
    histories: histories.map(({ note }) => note) as Note["histories"],
    here: false,
    there: false,
    until: Date.now(),
  };
  try {
    keep(account, note);
  } catch {
    return stop("this PC has no room for the note");
  }
  if (pins.some(Boolean) && !(await keepPins(account, pins as Pins))) {
    localStorage.removeItem(nameOf(account));
    await keepPins(account, null);
    return stop("this PC could not keep the PINs");
  }

  const later = (until: number) => {
    note.until = Math.max(note.until, until);
    keep(account, note);
  };
  const shared = await shareNuvioHistories(1, place, account, histories, later);
  // Another device may have changed them since.
  const held = shared ? await askNuvioProfiles(account) : null;
  const [one, two] = held ? rowsOf(note, held) : [];
  if (held && one && two && !changedPlaces(note, held, false)) {
    note.people = [one, two];
    const exchanged = exchangeOf(note.people);
    // Here first: when there is no room for it, the account has not been told anything yet.
    if (moveHere(account, note, true, exchanged)) {
      note.there = "asked";
      keep(account, note);
      await saveNuvioProfiles(held, exchanged, account);
    }
  }
  const settled = await finish(account);
  return settled?.changed ? settled.names : null;
}
