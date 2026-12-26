import { useEffect, useState, useSyncExternalStore } from "react";
import { forgetPairing, usePairedHarbors, type LanSelf } from "@/lib/lan-trust";
import { hostTrustStore } from "@/lib/lan-trust-host";
import { isMobileDevice, isTvDevice, osClass } from "@/lib/platform";
import { noteRemoved, noteUnpaired } from "./unpaired";
import { configureDevices, deviceIdentity, refusedBy, useDevices, type Options } from "./network";

export type DeviceCard = {
  /** Empty for the device Harbor is running on. */
  id: string;
  name: string;
  platform: string;
  external: boolean;
  connected: boolean;
  /** The other device forgot this one. */
  unpaired: boolean;
  processing: boolean;
  p2p: boolean;
  showProcessing: boolean;
  showP2p: boolean;
  canConnect: boolean;
  /** This device opens the connection, so it works with "Connect with other devices" off. */
  dials: boolean;
  remote: boolean;
  /** When the Harbor account paired it, unless it was paired by hand. */
  syncedAt?: number;
  /** Address of a peer that lets this device edit its settings. */
  manageHost?: string;
};

/** Everything both device pages list, with this device first. */
export function useDeviceCards(): DeviceCard[] {
  const { links, options } = useDevices();
  const paired = usePairedHarbors();
  const store = hostTrustStore();
  const trusted = useSyncExternalStore(store.subscribe, store.peers);
  const [self, setSelf] = useState<LanSelf>();
  useEffect(() => {
    void deviceIdentity()
      .then(setSelf)
      .catch(() => {});
  }, []);

  const peers = new Map<string, { name: string; platform: string }>();
  for (const peer of [...trusted, ...paired]) {
    if (peer.peerId !== self?.id)
      peers.set(peer.peerId, { name: peer.name || "Harbor", platform: peer.platform });
  }
  for (const [link] of links) {
    if (link.id !== self?.id && !peers.has(link.id))
      peers.set(link.id, { name: link.name || "Harbor", platform: "" });
  }
  const externalIds = new Set(
    [...trusted, ...paired].filter((p) => p.streamingOnly).map((p) => p.peerId),
  );
  const localPlatform = isTvDevice()
    ? "tv"
    : isMobileDevice()
      ? "phone"
      : self?.platform || osClass();

  return [
    { id: "", name: self?.name || "Harbor", platform: localPlatform },
    ...Array.from(peers, ([id, peer]) => ({ id, ...peer })),
  ].map((card) => {
    const { id } = card;
    const processing = options.processingPeers.includes(id);
    const p2p = processing || options.p2pPeers.includes(id);
    const caps = links.find(([l]) => l.id === id && l.host)?.[1];
    const outbound = paired.some((p) => p.peerId === id);
    const canConnect = outbound && !options.peers.includes(id);
    const roles = outbound && !canConnect;
    return {
      ...card,
      external: externalIds.has(id),
      connected: links.some(([l]) => l.id === id),
      unpaired: roles && refusedBy(id),
      processing,
      p2p,
      showProcessing: roles && (!!caps?.processor || processing),
      showP2p: roles && (!!caps?.ticket || p2p),
      canConnect,
      dials: roles,
      syncedAt: [...paired, ...trusted].find((p) => p.peerId === id && p.synced)?.pairedAt,
      remote: links.some(([l, c]) => l.id === id && c.remote),
      manageHost: links.find(([l, c]) => l.id === id && c.manage)?.[0].host,
    };
  });
}

export function connectDevice(id: string, options: Options) {
  configureDevices({ peers: [...options.peers, id] });
}

/** Ends the pairing for both devices, also when the account made it. */
export function unpairDevice(id: string) {
  noteUnpaired(id);
  forgetPairing(id);
  hostTrustStore().forget(id);
}

export function forgetDevice(
  id: string,
  { links, options }: ReturnType<typeof useDevices>,
  everywhere = false,
) {
  if (everywhere) noteRemoved(id);
  unpairDevice(id);
  configureDevices({
    ...(options.engine === id ? { engine: "" } : {}),
    peers: options.peers.filter((peer) => peer !== id),
  });
  for (const [link] of links) if (link.id === id) link.close();
}

/** A paired device chosen for P2P or processing takes over from the saved Stremio server. */
export function legacyServerPinned(options: Options) {
  return (
    (options.process && options.processingPeers.length > 0) ||
    (options.engine !== "auto" && options.p2pPeers.length > 0)
  );
}

export function normalizeServerUrl(raw: string): string {
  const trimmed = raw.trim().replace(/\/+$/, "");
  if (!trimmed) return "";
  return /^https?:\/\//i.test(trimmed) ? trimmed : `http://${trimmed}`;
}

export function validServerAddress(raw: string): boolean {
  const address = raw.trim();
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(address) && !/^https?:\/\//i.test(address)) return false;
  if (/^https?:/i.test(address) && !/^https?:\/\/[^/]/i.test(address)) return false;
  if (/\s/.test(address) || address.startsWith("/")) return false;
  try {
    const url = new URL(normalizeServerUrl(address));
    return !!url.hostname && !url.username && !url.password;
  } catch {
    return false;
  }
}

export function serverHost(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return "Stremio";
  }
}
