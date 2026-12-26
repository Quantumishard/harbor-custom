import { isTauri } from "@tauri-apps/api/core";
import { forgetPairing, pairedHarbor, pairedHarbors, rememberPairing } from "@/lib/lan-trust";
import { hashToken, hostTrustStore } from "@/lib/lan-trust-host";
import { isWebOsTv } from "@/lib/platform";
import { readBase } from "@/lib/profile-sync/base-store";
import { syncEnabled } from "@/lib/profile-sync/preference";
import { parseRecordDoc, type RecordDoc } from "@/lib/profile-sync/record-doc";
import { boundAccount } from "@/lib/profile-sync/revs";
import { docKey, registerSection } from "@/lib/profile-sync/sections";
import { ACCOUNT_SCOPE } from "@/lib/profile-sync/types";
import { primaryAccountId } from "@/lib/theme-auth";
import { derivePairToken, devicePublicKey } from "./device-key";
import { isPublicKey } from "./key-agreement";
import { configureDevices, deviceIdentity, deviceOptions } from "./network";
import { readRemovals, removedDevices, unpairedDevices } from "./unpaired";

/** What the account knows of a device: its name and public key, never a pairing token or address. */
export type AccountDevice = {
  name: string;
  platform: string;
  pub: string;
  /** Devices unpaired by hand on this one. Both sides then stay unpaired until paired again. */
  unpaired?: string[];
  /** Devices forgotten on all devices, with the time: nobody on the account stays paired with them. */
  removed?: Record<string, number>;
  /** When the device last checked in, refreshed weekly. */
  at: number;
};

const REFRESH_MS = 7 * 24 * 60 * 60_000;
const EXPIRE_MS = 90 * 24 * 60 * 60_000;
/** A pairing made by hand this recently outranks an unpairing the account may still be holding. */
const FRESH_PAIR_MS = 60 * 60_000;
/** Far more than a household has, so a full list cannot flood this device. */
const MAX_DEVICES = 32;
const MAX_NAME = 80;
/** Fired on `window` with `AccountPaired` when the account pairs this device with new ones. */
export const ACCOUNT_PAIRED_EVENT = "harbor:account-paired";
export type AccountPaired = { names: string[] };
/** Platforms that accept a connection; an LG TV or a browser can only make one. */
const REACHABLE = new Set(["windows", "macos", "linux", "android", "ios"]);

// Control and text-direction characters could make one device pass for another.
const HIDDEN_CHARS = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu;

function label(value: unknown, max: number): string {
  return typeof value === "string" ? value.replace(HIDDEN_CHARS, "").trim().slice(0, max) : "";
}

/** The account's list is written by other devices, so nothing in it is taken as it comes. */
function readDevice(id: string, raw: unknown): AccountDevice | null {
  if (!id || id.length > 128 || !raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  if (!isPublicKey(r.pub) || typeof r.at !== "number" || !Number.isFinite(r.at)) return null;
  return {
    name: label(r.name, MAX_NAME) || "Harbor",
    platform: label(r.platform, 24),
    pub: r.pub,
    at: r.at,
    unpaired: Array.isArray(r.unpaired) ? r.unpaired.filter((v) => typeof v === "string") : [],
    removed: readRemovals(r.removed),
  };
}

type Items = RecordDoc<AccountDevice>["items"];

/** Without the devices that stopped checking in, which nobody pairs with any more. */
function currentDevices(items: Items): Items {
  const oldest = Date.now() - EXPIRE_MS;
  return Object.fromEntries(
    Object.entries(items).filter(([, device]) => !(Number(device?.at) < oldest)),
  );
}

let self: { id: string; name: string; platform: string; pub: string } | null = null;
let known: { account: string | null; items: RecordDoc<AccountDevice>["items"] } = {
  account: null,
  items: {},
};
let applying: Promise<void> = Promise.resolve();
/** The check-in this device last wrote. A record has to read the same until it is due again. */
let checkedIn = 0;

/** The account's devices as last synced, so a restart or another account never starts from a stale list. */
function accountDevices(): RecordDoc<AccountDevice>["items"] {
  const account = primaryAccountId();
  if (known.account !== account) {
    const synced = !!account && boundAccount() === account;
    const doc = synced ? readBase(docKey("devices", ACCOUNT_SCOPE)) : null;
    known = { account, items: parseRecordDoc<AccountDevice>(doc)?.items ?? {} };
    checkedIn = 0;
  }
  return known.items;
}

function sharing(): boolean {
  return syncEnabled() && deviceOptions().syncPairings && !!primaryAccountId();
}

function record(now: number): AccountDevice | null {
  if (!self || !sharing()) return null;
  const before = accountDevices()[self.id];
  const unpaired = unpairedDevices();
  const removed = removedDevices();
  // A clock that ran ahead must not keep the device from checking in again.
  const last = Math.min(Math.max(Number(before?.at) || 0, checkedIn), now);
  if (now - last >= REFRESH_MS) checkedIn = now;
  return {
    name: label(self.name, MAX_NAME) || "Harbor",
    platform: self.platform,
    pub: self.pub,
    ...(unpaired.length > 0 ? { unpaired } : {}),
    ...(Object.keys(removed).length > 0 ? { removed } : {}),
    at: Math.max(last, checkedIn),
  };
}

function readDevices(): RecordDoc<AccountDevice> | null {
  if (!self) return null;
  const items = currentDevices(accountDevices());
  const own = record(Date.now());
  if (own) items[self.id] = own;
  else delete items[self.id];
  return { v: 1, items };
}

function dropSynced(keep: ReadonlySet<string>): void {
  const store = hostTrustStore();
  const gone = new Set<string>();
  for (const peer of pairedHarbors()) {
    if (peer.synced && !keep.has(peer.peerId)) gone.add(peer.peerId);
  }
  for (const peer of store.peers())
    if (peer.synced && !keep.has(peer.peerId)) gone.add(peer.peerId);
  if (gone.size === 0) return;
  for (const id of gone) {
    if (pairedHarbor(id)?.synced) forgetPairing(id);
    if (store.peer(id)?.synced) store.forget(id);
  }
  configureDevices({ peers: deviceOptions().peers.filter((id) => !gone.has(id)) });
}

/** Ends pairings older than `since`. One made by hand afterwards was made knowing that. */
function dropBefore(id: string, since: number): void {
  const store = hostTrustStore();
  const paired = pairedHarbor(id);
  const trusted = store.peer(id);
  if (paired && (paired.synced || paired.pairedAt < since)) forgetPairing(id);
  if (trusted && (trusted.synced || trusted.pairedAt < since)) store.forget(id);
}

function announce(names: string[]): void {
  if (names.length === 0 || typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent<AccountPaired>(ACCOUNT_PAIRED_EVENT, { detail: { names } }));
}

/** Brings this device's pairings in line with the account's devices. Pairings made by hand stay. */
async function applyDevices(): Promise<void> {
  const me = self;
  if (!me || !sharing()) {
    dropSynced(new Set());
    return;
  }
  const store = hostTrustStore();
  const mineUnpaired = new Set(unpairedDevices());
  const keep = new Set<string>();
  const added: string[] = [];
  const names: string[] = [];
  const devices = Object.entries(currentDevices(accountDevices()))
    .map(([id, raw]) => [id, readDevice(id, raw)] as const)
    .filter((entry): entry is readonly [string, AccountDevice] => entry[1] !== null)
    .sort((a, b) => b[1].at - a[1].at)
    .slice(0, MAX_DEVICES);
  const removed = new Map<string, number>();
  for (const list of [removedDevices(), ...devices.map(([, device]) => device.removed ?? {})]) {
    for (const [id, at] of Object.entries(list))
      removed.set(id, Math.max(removed.get(id) ?? 0, at));
  }
  for (const [id, at] of removed) if (id !== me.id) dropBefore(id, at);
  const selfRemoved = removed.get(me.id) ?? 0;
  for (const [id, device] of devices) {
    if (id === me.id) continue;
    if (selfRemoved) dropBefore(id, selfRemoved);
    if (selfRemoved || removed.has(id)) continue;
    if (mineUnpaired.has(id)) continue;
    if (device.unpaired?.includes(me.id)) {
      const byHand = [pairedHarbor(id), store.peer(id)].some(
        (row) => row && !row.synced && Date.now() - row.pairedAt < FRESH_PAIR_MS,
      );
      if (byHand) continue;
      forgetPairing(id);
      store.forget(id);
      continue;
    }
    const paired = pairedHarbor(id);
    const trusted = store.peer(id);
    // A pairing made by hand has its own token on both sides; replacing one side would break it.
    if ((paired && !paired.synced) || (trusted && !trusted.synced)) continue;
    const token = await derivePairToken(me.id, id, device.pub);
    if (!token || !sharing()) continue;
    keep.add(id);
    const identity = { id, name: device.name, platform: device.platform, version: "" };
    if (paired?.token === token && paired.name === device.name && trusted) continue;
    // Also when a known device comes with another key: that one was not here before.
    if (trusted?.tokenHash !== (await hashToken(token))) names.push(device.name);
    await store.remember(identity, token, trusted?.pairedAt || Date.now(), false, undefined, true);
    if (!REACHABLE.has(device.platform)) continue;
    rememberPairing({
      peerId: id,
      token,
      name: device.name,
      platform: device.platform,
      version: "",
      host: paired?.host ?? "",
      pairedAt: paired?.pairedAt || Date.now(),
      synced: true,
    });
    if (!paired) added.push(id);
  }
  dropSynced(keep);
  if (added.length > 0) {
    configureDevices({ peers: [...new Set([...deviceOptions().peers, ...added])] });
  }
  announce(names);
}

/** Exactly what is uploaded about this device, or null while pairing sync is off. */
export function accountDeviceRecord(): AccountDevice | null {
  return record(Date.now());
}

/** Re-applies after sign-in, sign-out or a change of the switches. Runs one at a time. */
export function refreshAccountPairings(): Promise<void> {
  applying = applying.then(applyDevices).catch((error) => {
    console.warn("[devices] account pairings failed", error);
  });
  return applying;
}

/** Only installed apps and the LG app join: a browser tab has no lasting identity to pair with. */
export function supportsAccountPairing(): boolean {
  return isTauri() || isWebOsTv();
}

export async function prepareAccountPairing(): Promise<boolean> {
  if (self) return true;
  if (!supportsAccountPairing()) return false;
  const [identity, pub] = await Promise.all([deviceIdentity(), devicePublicKey()]);
  if (!pub || !identity.id) return false;
  self = { id: identity.id, name: identity.name, platform: identity.platform, pub };
  return true;
}

export function registerDevicesSection(): void {
  registerSection("devices", {
    read: readDevices,
    // A device writes only its own record, so the others are always taken as the account has them.
    merge: (local, incoming) => {
      const theirs = parseRecordDoc<AccountDevice>(incoming);
      if (!theirs || !self) return local;
      const items = currentDevices(theirs.items);
      const own = parseRecordDoc<AccountDevice>(local)?.items[self.id];
      if (own) items[self.id] = own;
      else delete items[self.id];
      return { v: 1, items };
    },
    write: (_profileId, value) => {
      const doc = parseRecordDoc<AccountDevice>(value);
      if (!doc || !self) return false;
      known = { account: primaryAccountId(), items: doc.items };
      void refreshAccountPairings();
      return true;
    },
  });
}
