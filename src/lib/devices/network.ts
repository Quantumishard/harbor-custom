import { selectEngine } from "./paired-engine";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { useSyncExternalStore } from "react";
import type { Settings } from "@/lib/settings/types";
import { ensureNativeMemory } from "@/lib/native-memory";
import { effectiveBufferProfile, sanitizeBufferSize } from "@/lib/player/buffer-profile";
import { isWebOsTv, isWindowsDesktop } from "@/lib/platform";
import { hashToken, hostTrustStore, randomHex } from "@/lib/lan-trust-host";
import { pairedHarbor, rememberPairing, type LanSelf } from "@/lib/lan-trust";
import { REMOTE_WS_PATH, WEB_PORT } from "@/lib/remote/protocol";
import { DeviceLink, type Command } from "./channel";
import { preferencePatch, readPreferences } from "./preferences";

import {
  lanAddress,
  servingHost,
  nativeDiscovery,
  webOsDiscovery,
  nearbyDevices,
} from "./discovery";
export { lanAddress } from "./discovery";

const storageKey = "harbor.devices.v1";
const defaults = {
  remote: true,
  shareEngine: false,
  engine: "",
  useLegacyServer: true,
  serve: false,
  manage: false,
  process: false,
  hdr: false,
  hostCpu: false,
  burn: false,
  sync: false,
  /** Pair with the other devices on the Harbor account. */
  syncPairings: true,
  peers: [] as string[],
  processingPeers: [] as string[],
  p2pPeers: [] as string[],
};
export type Options = typeof defaults;
function load(): Options {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey) ?? "{}");
    delete saved.uhd;
    delete saved.cpu;
    const result: Options = { ...defaults, ...saved };
    if (result.serve) result.shareEngine = true;
    if (!saved.processingPeers && result.process) result.processingPeers = result.peers;
    if (!saved.p2pPeers)
      result.p2pPeers =
        result.engine && result.engine !== "auto"
          ? [result.engine]
          : result.engine === "auto"
            ? result.peers
            : [];
    result.p2pPeers = [...new Set([...result.processingPeers, ...result.p2pPeers])];
    return result;
  } catch {
    return defaults;
  }
}
let options = load();
export const deviceOptions = () => options;

// Older clients send their own CPU preference. Encoding policy belongs to this host.
export function hostPicture(input: unknown, cpu = options.hostCpu) {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw Error("picture");
  return { ...input, cpu };
}
const listeners = new Set<() => void>();
type Capabilities = {
  remote?: boolean;
  ticket?: string;
  processor: boolean;
  manage: boolean;
  mse?: boolean;
  audioTracks?: boolean;
  bufferSize?: boolean;
};
const links = new Map<DeviceLink, Capabilities>();
export function canProcessSource(link: DeviceLink, url: string) {
  const path = new URL(url).pathname;
  if (!path.startsWith("/paired-engine/")) return true;
  const ticket = links.get(link)?.ticket;
  return !!ticket && path.startsWith("/paired-engine/" + ticket + "/");
}
export function supportsProcessorBuffer(link: DeviceLink) {
  return links.get(link)?.bufferSize === true;
}
export function supportsProcessorAudio(link: DeviceLink) {
  return links.get(link)?.audioTracks === true;
}
export function supportsProcessorMse(link: DeviceLink) {
  return links.get(link)?.mse === true;
}
const outbound = new Map<string, WebSocket>();
const dialedWith = new WeakMap<WebSocket, string>();
/** Devices that answered that they do not know this one any more. */
const refused = new Set<string>();
export const refusedBy = (id: string) => refused.has(id);
function noteRefused(id: string, value: boolean) {
  if (refused.has(id) === value) return;
  if (value) refused.add(id);
  else refused.delete(id);
  notify();
}
const playback = new WeakMap<DeviceLink, Set<string>>();
export function trackPlayback(link: DeviceLink, id: string, active: boolean) {
  let ids = playback.get(link);
  if (!ids) {
    ids = new Set();
    playback.set(link, ids);
  }
  if (active) ids.add(id);
  else ids.delete(id);
}
const inbound = new Map<number, DeviceLink>();
let snapshot = { options, links: [...links] };
let config: { settings: Settings; update: (patch: Partial<Settings>) => void } | undefined;
export const currentSettings = () => config?.settings;
export function bindDeviceSettings(settings: Settings, update: (patch: Partial<Settings>) => void) {
  config = { settings, update };
  notify();
}
function notify() {
  const processing = options.process && options.processingPeers.length > 0;
  const preferred = processing ? options.processingPeers : options.p2pPeers;
  const engines = [...links].flatMap(([link, c]) =>
    link.host && c.ticket && (!processing || c.processor)
      ? [{ id: link.id, url: `http://${link.host}:${WEB_PORT}/paired-engine/${c.ticket}` }]
      : [],
  );
  const id = preferred.find((id) => engines.some((e) => e.id === id)) ?? preferred[0];
  selectEngine(
    processing || options.engine !== "auto" ? (id ?? "") : "auto",
    preferred,
    engines,
    isTauri() &&
      !config?.settings.torrentsDisabled &&
      config?.settings.directTorrentStream !== false,
    options.useLegacyServer,
  );
  snapshot = { options, links: [...links] };
  for (const f of listeners) f();
}
export function subscribeDevices(f: () => void) {
  listeners.add(f);
  return () => {
    listeners.delete(f);
  };
}
export function useDevices() {
  return useSyncExternalStore(subscribeDevices, () => snapshot);
}
export function processors() {
  return [...links]
    .filter(([l, c]) => c.processor && l.host && options.processingPeers.includes(l.id))
    .map(([l]) => l)
    .sort((a, b) => options.processingPeers.indexOf(a.id) - options.processingPeers.indexOf(b.id));
}
export function configureDevices(patch: Partial<Options>) {
  const old = options;
  options = { ...options, ...patch };
  options.processingPeers = options.processingPeers.filter((id) => options.peers.includes(id));
  options.p2pPeers = options.p2pPeers.filter((id) => options.peers.includes(id));
  options.p2pPeers = [...new Set([...options.processingPeers, ...options.p2pPeers])];
  if (old.processingPeers.length && !options.processingPeers.length) options.process = false;
  if (patch.serve) options.shareEngine = true;
  if (options.serve && patch.shareEngine === false) options.serve = false;
  localStorage.setItem(storageKey, JSON.stringify(options));
  if (
    old.serve !== options.serve ||
    old.manage !== options.manage ||
    old.shareEngine !== options.shareEngine
  )
    for (const l of inbound.values()) l.close();
  reconnect();
  notify();
}
export function setDeviceRole(id: string, role: "processing" | "p2p", active: boolean) {
  const toggle = (ids: string[]) =>
    active ? [...new Set([id, ...ids])] : ids.filter((other) => other !== id);
  if (role === "processing") {
    const processingPeers = toggle(options.processingPeers);
    configureDevices({
      processingPeers,
      process: processingPeers.length > 0,
      ...(active ? { p2pPeers: toggle(options.p2pPeers) } : {}),
    });
  } else if (!options.processingPeers.includes(id)) {
    configureDevices({ p2pPeers: toggle(options.p2pPeers) });
  }
}
export function webHost() {
  return !isTauri() && typeof location !== "undefined" ? servingHost(location) : undefined;
}

export async function discoverDevices() {
  // Only a paired browser can ask its own server to browse mDNS.
  if (isTauri()) return nativeDiscovery();
  if (isWebOsTv()) return webOsDiscovery();
  const origin = webHost();
  const server = origin && [...links].find(([link]) => link.host === origin)?.[0];
  if (!server) return [];
  const result = await server.request("discover").catch(() => []);
  return Array.isArray(result) ? result : [];
}

export function reconnectMovedDevices(records: unknown[]) {
  for (const { id, host } of nearbyDevices(records, [])) {
    const saved = pairedHarbor(id);
    if (
      !saved ||
      saved.streamingOnly ||
      saved.host === host ||
      !options.peers.includes(id) ||
      outbound.has(id)
    )
      continue;
    void dial(id, host);
  }
}
export async function deviceIdentity(): Promise<LanSelf> {
  if (isTauri()) {
    const native = await (await import("@/components/play-on-lan")).harborIdentity();
    if (native) return native;
  }
  const id = localStorage.getItem("harbor.device.id") || randomHex(16);
  localStorage.setItem("harbor.device.id", id);
  return {
    id,
    name: isWebOsTv() ? "Harbor TV" : "Harbor Web",
    platform: isWebOsTv() ? "webos" : "web",
    version: "1",
  };
}
let nextRemoteId = -1;
function connect(
  id: string,
  name: string,
  host: string,
  key: string,
  context: string,
  send: ConstructorParameters<typeof DeviceLink>[6],
  cleanup: () => void,
) {
  const remoteId = nextRemoteId--;
  const external = (host ? pairedHarbor(id) : hostTrustStore().peer(id))?.streamingOnly === true;
  let ticket: string | undefined;
  const dropTicket = (value: string) =>
    invoke("paired_engine_ticket", { ticket: value, release: true }).catch(() => {});
  let remote: typeof import("./remote-host") | undefined;
  const owned = new Set<string>();
  const stop = (id: string) => invoke("processor_stop", { id }).catch(() => {});
  let closed = false;
  const valid = () =>
    host
      ? !!pairedHarbor(id) &&
        !!pairedHarbor(id)?.streamingOnly === external &&
        options.peers.includes(id)
      : hostTrustStore().peer(id)?.tokenHash === key &&
        !!hostTrustStore().peer(id)?.streamingOnly === external;
  async function handle(command: Command, body: unknown): Promise<unknown> {
    if (closed || !valid()) throw Error("denied");
    if (
      external &&
      command !== "ping" &&
      (host || !["start", "update", "progress", "stop", "caption", "sync"].includes(command))
    )
      throw Error("denied");
    if (command === "remote" && options.remote) {
      remote ??= await import("./remote-host");
      if (closed || !valid() || !deviceOptions().remote) throw Error("denied");
      return remote.controlRemote(remoteId, body);
    }
    if (command === "ping") {
      if (!host && options.shareEngine && isTauri()) {
        const next = await invoke<string | null>("paired_engine_ticket", {
          ticket: ticket ?? null,
          release: false,
        }).catch(() => null);
        if (next && (closed || !valid() || !deviceOptions().shareEngine)) {
          void dropTicket(next);
          throw Error("denied");
        }
        ticket = next ?? undefined;
      }
      if (!host && options.serve && Array.isArray(body)) {
        for (const id of body.slice(0, 2)) {
          if (
            owned.has(id) &&
            !(await invoke<boolean>("processor_touch", { id }).catch(() => false))
          )
            owned.delete(id);
        }
      }
      return {
        remote: !external && options.remote,
        ticket,
        processor: !host && options.serve && isTauri(),
        manage: !external && options.manage,
        audioTracks: !host && options.serve && isTauri(),
        mse: !host && isTauri() && isWindowsDesktop(),
        bufferSize: !host && options.serve && isTauri() && isWindowsDesktop(),
      };
    }
    const input = body as Record<string, unknown>;
    if (options.manage && config) {
      if (command === "preferences") return readPreferences(config.settings);
      if (command === "set" && typeof input?.key === "string") {
        const patch = preferencePatch(config.settings, input.key, input.value);
        if (
          !patch ||
          !Object.prototype.hasOwnProperty.call(readPreferences(config.settings), input.key)
        )
          throw Error("setting");
        config.update(patch);
        config.settings = { ...config.settings, ...patch };
        return readPreferences(config.settings);
      }
    }
    if (!host && isTauri() && command === "discover")
      return (await nativeDiscovery()).filter((device) => !(device as { tv?: boolean }).tv);
    if (host || !options.serve || !isTauri()) throw Error("denied");
    try {
      if (command === "start" && owned.size < 2) {
        if (typeof input.url !== "string") throw Error("source");
        const path = new URL(input.url).pathname;
        if (
          path.startsWith("/paired-engine/") &&
          (!ticket || !options.shareEngine || !path.startsWith("/paired-engine/" + ticket + "/"))
        )
          throw Error("denied");
        const { bufferSize, ...request } = input;
        request.picture = hostPicture(input.picture);
        if (isWindowsDesktop()) {
          // Only the preset crosses the network. Resolve and cap it on the
          // machine that actually stores the packets, including on failover.
          await ensureNativeMemory();
          request.buffer = effectiveBufferProfile(sanitizeBufferSize(bufferSize));
        }
        const reply = await invoke<{ id: string }>("processor_start", { request });
        if (closed || !valid()) {
          await stop(reply.id);
          throw Error("offline");
        }
        owned.add(reply.id);
        return reply;
      }
      if (typeof input?.id === "string" && owned.has(input.id)) {
        const id = input.id;
        if (command === "stop") {
          owned.delete(id);
          await stop(id);
          return true;
        }
        if (command === "progress")
          return await invoke("processor_progress", {
            id,
            seconds: input.seconds,
            lead: input.lead,
            buffering: input.buffering === true,
          });
        if (command === "update")
          return await invoke("processor_update", {
            id,
            request: {
              picture: hostPicture(input.picture),
              caption: input.caption,
              audioIndex: input.audioIndex,
            },
          });
        if (command === "caption")
          return await invoke("processor_caption", { id, index: input.index });
        if (command === "sync")
          return await invoke("processor_sync", {
            id,
            cues: input.cues,
            duration: input.duration,
            position: input.position,
            audioIndex: input.audioIndex,
          });
      }
    } catch (e) {
      throw Error(typeof e === "string" && /^[a-z-]{1,32}$/.test(e) ? e : "failed");
    }
    throw Error("denied");
  }
  const unsubscribe = subscribeDevices(() => {
    if (!options.remote) remote?.releaseRemote(remoteId);
  });
  const link = new DeviceLink(
    id,
    name,
    host,
    key,
    context,
    host ? "client" : "host",
    send,
    handle,
    () => {
      closed = true;
      unsubscribe();
      remote?.releaseRemote(remoteId);
      if (ticket) void dropTicket(ticket);
      clearInterval(timer);
      for (const job of owned) void stop(job);
      cleanup();
      if (links.delete(link)) notify();
    },
  );
  async function ping() {
    try {
      if (!valid()) throw Error("revoked");
      const caps = (await link.request(
        "ping",
        Array.from(playback.get(link) ?? []),
      )) as Capabilities;
      if (external) {
        caps.remote = false;
        caps.manage = false;
      }
      // Discovery is a hint. Commit a changed address only after the
      // authenticated response on this socket, never from an mDNS record.
      if (host && !closed && valid()) {
        const paired = pairedHarbor(id);
        if (paired && paired.host !== host) rememberPairing({ ...paired, host });
      }
      const engineTicket =
        host && typeof caps.ticket === "string" && /^[a-f0-9]{32}$/.test(caps.ticket)
          ? caps.ticket
          : undefined;
      if (
        !closed &&
        (links.get(link)?.remote !== (caps.remote === true) ||
          links.get(link)?.ticket !== engineTicket ||
          links.get(link)?.processor !== caps.processor ||
          links.get(link)?.manage !== caps.manage ||
          links.get(link)?.audioTracks !== (caps.audioTracks === true) ||
          links.get(link)?.bufferSize !== (caps.bufferSize === true) ||
          links.get(link)?.mse !== (caps.mse === true))
      ) {
        links.set(link, {
          remote: caps.remote === true,
          ticket: engineTicket,
          processor: caps.processor === true,
          manage: caps.manage === true,
          mse: caps.mse === true,
          audioTracks: caps.audioTracks === true,
          bufferSize: caps.bufferSize === true,
        });
        notify();
      }
    } catch {
      link.close();
    }
  }
  const timer = setInterval(() => void ping(), 12000);
  void ping();
  return link;
}
export function releaseDevice(clientId: number) {
  inbound.get(clientId)?.close();
}
export function receiveDevice(clientId: number, raw: string, reply: (data: object) => void) {
  if (raw.length > 2210000) return;
  const msg = JSON.parse(raw);
  if (msg.t !== "device") return;
  if (msg.packet) {
    inbound.get(clientId)?.receive(msg.packet);
    return;
  }
  if (!crypto.subtle || typeof msg.from !== "string" || !/^[a-f0-9]{32}$/.test(msg.challenge))
    return;
  const peer = hostTrustStore().peer(msg.from);
  if (!peer) {
    // An address can pass to another device. That one never knew the caller, which says
    // nothing about the device the caller is looking for.
    const answer = (other: boolean) => reply(other ? { unknown: true, other } : { unknown: true });
    if (typeof msg.to !== "string") answer(false);
    else
      void deviceIdentity().then(
        (self) => answer(self.id !== msg.to),
        () => answer(false),
      );
    return;
  }
  releaseDevice(clientId);
  const challenge = randomHex(16);
  reply({ challenge });
  inbound.set(
    clientId,
    connect(
      peer.peerId,
      peer.name,
      "",
      peer.tokenHash,
      msg.challenge + challenge,
      (packet) => reply({ packet }),
      () => inbound.delete(clientId),
    ),
  );
}
async function dial(id: string, candidate?: string) {
  const peer = pairedHarbor(id);
  const address = candidate ?? peer?.host;
  if (!peer || !address || (!lanAddress(address) && address !== webHost()) || !globalThis.crypto)
    return;
  try {
    const [self, key] = await Promise.all([
      deviceIdentity(),
      crypto.subtle
        ? hashToken(peer.token)
        : import("@noble/hashes/sha256").then(({ sha256 }) =>
            Array.from(sha256(new TextEncoder().encode(peer.token)), (x) =>
              x.toString(16).padStart(2, "0"),
            ).join(""),
          ),
    ]);
    if (outbound.has(id) || !options.peers.includes(id)) return;
    const socket = new WebSocket(`ws://${address}:${WEB_PORT}${REMOTE_WS_PATH}`);
    outbound.set(id, socket);
    dialedWith.set(socket, peer.token);
    const challenge = randomHex(16);
    let link: DeviceLink | undefined;
    const timeout = setTimeout(() => socket.close(), 8000);
    const write = (data: object) => socket.send(JSON.stringify({ t: "device", ...data }));
    socket.onopen = () => write({ from: self.id, to: id, challenge });
    socket.onmessage = (e) => {
      try {
        const msg = JSON.parse(e.data);
        if (msg.t !== "ack" || msg.device !== 1) return;
        if (!link && msg.unknown === true) {
          if (msg.other !== true) noteRefused(id, true);
          socket.close();
          return;
        }
        if (link) {
          link.receive(msg.packet);
          return;
        }
        if (!/^[a-f0-9]{32}$/.test(msg.challenge)) return;
        clearTimeout(timeout);
        noteRefused(id, false);
        link = connect(
          id,
          peer.name,
          address,
          key,
          challenge + msg.challenge,
          (packet) => write({ packet }),
          () => socket.close(),
        );
      } catch {
        socket.close();
      }
    };
    socket.onclose = () => {
      clearTimeout(timeout);
      link?.close();
      if (outbound.get(id) === socket) outbound.delete(id);
    };
  } catch {
    /* A sleeping host or blocked LAN request is retried on the next tick. */
  }
}
function reconnect() {
  // Pairing again changes the token, and the other side refuses everything on the old connection.
  for (const [id, s] of outbound)
    if (!options.peers.includes(id) || pairedHarbor(id)?.token !== dialedWith.get(s)) {
      outbound.delete(id);
      s.close();
    }
  for (const id of options.peers) if (!outbound.has(id)) void dial(id);
}
export function runDevices() {
  notify();
  reconnect();
  let retry = 0;
  const timer = setInterval(() => {
    if (options.peers.some((id) => pairedHarbor(id) && !outbound.has(id)) && Date.now() >= retry) {
      retry = Date.now() + 30000;
      void discoverDevices().then(reconnectMovedDevices).finally(reconnect);
    } else reconnect();
  }, 6000);
  return () => {
    clearInterval(timer);
    for (const s of outbound.values()) s.close();
    for (const l of inbound.values()) l.close();
  };
}
