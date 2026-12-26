import { REMOTE_PROTO, REMOTE_WS_PATH, WEB_PORT } from "@/lib/remote/protocol";
import {
  pairedHarbor,
  pairedHarbors,
  readTrustFrame,
  rememberPairing,
  speaksTrust,
  trustTokenFor,
  validChallenge,
} from "@/lib/lan-trust";
import { hashToken, playOnProof } from "@/lib/lan-trust-host";
import { harborIdentity, isTauri, type HarborInstance } from "./play-on-lan";

export type PlayOnPayload = {
  metaId: string;
  metaType: string;
  name?: string;
  poster?: string;
  season?: number;
  episode?: number;
  resume?: boolean;
  fromInstance?: string;
  fromName?: string;
  theme?: string | null;
};

export type PlayOnAction = "playMeta" | "queueMeta" | "setTheme";

export type PlayOnResult = { ok: true } | { ok: false; reason: string };

export type PlayOnConfigValue = boolean | string | string[];

export type PlayOnConfigDoc = Record<string, PlayOnConfigValue>;

export type PlayOnConfigTheme = { id: string; name: string; tokens: Record<string, string> | null };

export type PlayOnConfig = {
  settings: PlayOnConfigDoc;
  playerlayout: PlayOnConfigDoc;
  theme: PlayOnConfigTheme | null;
};

export type PlayOnConfigResult =
  | { ok: true; applied: number; skipped: string[] }
  | { ok: false; reason: string };

export type PlayOnConfigReport = { peerId: string; name: string; result: PlayOnConfigResult };

const HANDSHAKE_MS = 3500;
const ACK_MS = 5000;
const FLUSH_MS = 250;
const CONFIG_COALESCE_MS = 220;

let sendSeq = 0;

function nextNonce(): string {
  sendSeq += 1;
  return `c${Date.now().toString(36)}${sendSeq.toString(36)}`;
}

function socketUrl(instance: HarborInstance): string {
  return `ws://${instance.host}:${instance.port}${REMOTE_WS_PATH}`;
}

type Dispatch = {
  command: Record<string, unknown>;
  onAck: (frame: Record<string, unknown>) => PlayOnResult | PlayOnConfigResult;
  onLegacy: () => PlayOnResult | PlayOnConfigResult | null;
};

function run(instance: HarborInstance, plan: Dispatch): Promise<PlayOnResult | PlayOnConfigResult> {
  return new Promise<PlayOnResult | PlayOnConfigResult>((resolve) => {
    let socket: WebSocket;
    try {
      socket = new WebSocket(socketUrl(instance));
    } catch {
      return resolve({ ok: false, reason: "unreachable" });
    }
    let settled = false;
    let guard = 0;
    let waitingFor = "";
    let proven = false;
    const finish = (result: PlayOnResult | PlayOnConfigResult) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(guard);
      window.setTimeout(
        () => {
          try {
            socket.close();
          } catch {
            void 0;
          }
        },
        result.ok ? FLUSH_MS : 0,
      );
      resolve(result);
    };
    const arm = (ms: number, reason: string) => {
      window.clearTimeout(guard);
      guard = window.setTimeout(() => finish({ ok: false, reason }), ms);
    };
    arm(HANDSHAKE_MS, "no-response");

    const dispatch = (id: string, trust: { token?: string; proof?: string } = {}) => {
      waitingFor = id;
      socket.send(JSON.stringify({ t: "cmd", id, command: plan.command, ...trust }));
    };
    const prove = async (token: string, challenge: string) => {
      const id = nextNonce();
      waitingFor = id;
      const proof = await playOnProof(await hashToken(token), challenge, id, plan.command);
      proven = true;
      if (!settled) dispatch(id, { proof });
    };

    socket.onerror = () => finish({ ok: false, reason: "unreachable" });
    socket.onclose = () => finish({ ok: false, reason: "closed" });
    socket.onopen = () => {
      socket.send(JSON.stringify({ t: "hello", client: "harbor-remote", proto: REMOTE_PROTO }));
    };
    socket.onmessage = (event) => {
      if (settled) return;
      const frame = typeof event.data === "string" ? readTrustFrame(event.data) : null;
      if (!frame) return;
      if (frame.t === "ack") {
        if (frame.id !== waitingFor) return;
        // A Harbor that has been updated since it was paired: from here on it only gets proofs.
        const peer = proven && frame.ok ? pairedHarbor(instance.id) : null;
        if (peer && !peer.proofs && !peer.synced) rememberPairing({ ...peer, proofs: true });
        return finish(plan.onAck(frame as unknown as Record<string, unknown>));
      }
      if (waitingFor) return;
      if (!speaksTrust(frame)) {
        // Without a pairing to speak of there is no token to leak here.
        if (pairedHarbor(instance.id)?.proofs) return finish({ ok: false, reason: "untrusted" });
        dispatch(nextNonce());
        const early = plan.onLegacy();
        if (early) return finish(early);
        arm(ACK_MS, "no-ack");
        return;
      }
      const token = trustTokenFor(instance.id);
      if (!token) return finish({ ok: false, reason: "not-paired" });
      arm(ACK_MS, "no-ack");
      if (validChallenge(frame.challenge)) {
        prove(token, frame.challenge).catch(() => finish({ ok: false, reason: "closed" }));
        return;
      }
      // An older Harbor compares the token itself. One known to take proofs is never sent it:
      // something else is answering under its name.
      const peer = pairedHarbor(instance.id);
      if (peer?.proofs || peer?.synced) return finish({ ok: false, reason: "untrusted" });
      dispatch(nextNonce(), { token });
    };
  });
}

export function sendToInstance(
  instance: HarborInstance,
  action: PlayOnAction,
  payload: PlayOnPayload,
): Promise<PlayOnResult> {
  if (!instance.commandable) {
    return Promise.resolve({ ok: false, reason: "remote-off" });
  }
  return run(instance, {
    command: { action, ...payload },
    onAck: (frame) =>
      frame.ok ? { ok: true } : { ok: false, reason: String(frame.code || "refused") },
    onLegacy: () => ({ ok: true }),
  }) as Promise<PlayOnResult>;
}

function skipsOf(frame: Record<string, unknown>): string[] {
  const raw = frame.skipped;
  if (!Array.isArray(raw)) return [];
  return raw.filter((cell): cell is string => typeof cell === "string").slice(0, 24);
}

function appliedOf(frame: Record<string, unknown>): number {
  const raw = frame.applied;
  return typeof raw === "number" && Number.isFinite(raw) ? Math.max(0, Math.round(raw)) : 0;
}

export function sendConfigToInstance(
  instance: HarborInstance,
  config: PlayOnConfig,
  self?: { id?: string; name?: string } | null,
): Promise<PlayOnConfigResult> {
  const command: Record<string, unknown> = { action: "setConfig" };
  if (self?.id) command.fromInstance = self.id;
  if (self?.name) command.fromName = self.name;
  if (Object.keys(config.settings).length > 0) command.settings = config.settings;
  if (Object.keys(config.playerlayout).length > 0) command.playerlayout = config.playerlayout;
  if (config.theme) command.theme = config.theme;
  return run(instance, {
    command,
    onAck: (frame) =>
      frame.ok
        ? { ok: true, applied: appliedOf(frame), skipped: skipsOf(frame) }
        : { ok: false, reason: String(frame.code || "refused") },
    onLegacy: () => null,
  }) as Promise<PlayOnConfigResult>;
}

function configEmpty(config: PlayOnConfig): boolean {
  if (config.theme) return false;
  if (Object.keys(config.settings).length > 0) return false;
  return Object.keys(config.playerlayout).length === 0;
}

let identity: { id?: string; name?: string } | null = null;
let identityAsked = false;

async function selfIdentity(): Promise<{ id?: string; name?: string } | null> {
  if (identity || identityAsked || !isTauri) return identity;
  identityAsked = true;
  try {
    identity = await harborIdentity();
  } catch {
    identity = null;
  }
  return identity;
}

let pendingConfig: PlayOnConfig | null = null;
let coalesceTimer = 0;
let inFlight = false;
let waiters: ((reports: PlayOnConfigReport[]) => void)[] = [];

async function flushConfig(): Promise<PlayOnConfigReport[]> {
  const config = pendingConfig;
  pendingConfig = null;
  if (!config) return [];
  const peers = pairedHarbors().filter((peer) => !peer.streamingOnly);
  if (peers.length === 0) return [];
  const self = await selfIdentity();
  const jobs = peers.map(async (peer): Promise<PlayOnConfigReport> => {
    const target: HarborInstance = {
      id: peer.peerId,
      name: peer.name,
      host: peer.host,
      port: WEB_PORT,
      platform: peer.platform,
      version: peer.version,
      commandable: true,
      theme: null,
      isSelf: false,
    };
    const result = await sendConfigToInstance(target, config, self);
    return { peerId: peer.peerId, name: peer.name, result };
  });
  return Promise.all(jobs);
}

function armConfigFlush(): void {
  window.clearTimeout(coalesceTimer);
  coalesceTimer = window.setTimeout(() => {
    if (inFlight) return;
    inFlight = true;
    const mine = waiters;
    waiters = [];
    void flushConfig()
      .then((reports) => {
        inFlight = false;
        for (const fn of mine) fn(reports);
        if (pendingConfig || waiters.length > 0) armConfigFlush();
      })
      .catch(() => {
        inFlight = false;
        for (const fn of mine) fn([]);
      });
  }, CONFIG_COALESCE_MS);
}

export function pushConfigToPairedHarbors(config: PlayOnConfig): Promise<PlayOnConfigReport[]> {
  if (typeof window === "undefined" || configEmpty(config)) return Promise.resolve([]);
  if (pairedHarbors().length === 0) return Promise.resolve([]);
  pendingConfig = config;
  const done = new Promise<PlayOnConfigReport[]>((resolve) => {
    waiters.push(resolve);
  });
  armConfigFlush();
  return done;
}

export function failureText(reason: string): string {
  if (reason === "remote-off") return "Remote control is off on that Harbor";
  if (reason === "off") return "Remote control is switched off on that Harbor";
  if (reason === "not-paired") return "Pair with that Harbor before you can drive it";
  if (reason === "untrusted")
    return "That Harbor does not trust this computer. Pair with it again.";
  if (reason === "expired") return "That Harbor forgot this computer. Pair with it again.";
  if (reason === "no-response") return "That Harbor did not answer";
  if (reason === "no-ack") return "That Harbor answered but never confirmed the command";
  if (reason === "busy") return "That Harbor is busy with another device";
  if (reason === "refused") return "That Harbor refused the command";
  if (reason === "closed") return "That Harbor closed the connection";
  return "Could not reach that Harbor";
}

export function needsPairing(reason: string): boolean {
  return reason === "not-paired" || reason === "untrusted" || reason === "expired";
}
