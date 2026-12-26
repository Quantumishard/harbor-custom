import { mintHandoffNonce } from "./handoff-code";
import { startMailbox } from "./handoff-mailbox";
import {
  HANDOFF_MSG,
  HANDOFF_PROTO,
  parseHandoffServerMessage,
  type HandoffClientCommand,
  type HandoffClientMessage,
  type HandoffOffer,
  type HandoffPayload,
  type HandoffReject,
} from "./handoff-protocol";

// Allow for the TV's 20-second apply timeout and the round trip.
const ACK_TIMEOUT_MS = 26_000;

export type HandoffClientReject = HandoffReject | "timeout" | "offline";
export type HandoffClientResult = { ok: true } | { ok: false; reason: HandoffClientReject };
export type HandoffConnection = "connecting" | "open" | "closed";

export type HandoffClientState = {
  connection: HandoffConnection;
  offer: HandoffOffer | null;
  bound: boolean;
  lastReject: HandoffClientReject | null;
};

export type HandoffClient = {
  state(): HandoffClientState;
  subscribe(cb: () => void): () => void;
  claim(): Promise<HandoffClientResult>;
  deliver(payload: HandoffPayload): Promise<HandoffClientResult>;
  finish(): Promise<HandoffClientResult>;
  abandon(): Promise<void>;
  park(): void;
  unpark(): void;
  close(): void;
};

export function createHandoffClient(token: string): HandoffClient {
  const waiters = new Map<string, (result: HandoffClientResult) => void>();
  let claimNonce: string | undefined;
  const listeners = new Set<() => void>();
  let state: HandoffClientState = {
    connection: "connecting",
    offer: null,
    bound: false,
    lastReject: null,
  };

  function set(next: Partial<HandoffClientState>): void {
    state = { ...state, ...next };
    for (const l of listeners) l();
  }

  function disconnect(reason: "offline" | "expired") {
    for (const resolve of waiters.values()) resolve({ ok: false, reason });
    set({ connection: "closed", bound: false, lastReject: reason });
  }

  function send(cmd: HandoffClientCommand): Promise<HandoffClientResult> {
    if (state.lastReject === "expired" || state.lastReject === "lockedOut") {
      return Promise.resolve({ ok: false, reason: state.lastReject });
    }
    if (state.connection !== "open") return Promise.resolve({ ok: false, reason: "offline" });
    const nonce = mintHandoffNonce();
    const msg: HandoffClientMessage = { t: HANDOFF_MSG, proto: HANDOFF_PROTO, nonce, cmd };
    return new Promise((resolve) => {
      const settle = (result: HandoffClientResult) => {
        clearTimeout(timer);
        if (cmd.kind === "claim" && result.ok) claimNonce = nonce;
        waiters.delete(nonce);
        resolve(result);
      };
      const timer = setTimeout(() => settle({ ok: false, reason: "timeout" }), ACK_TIMEOUT_MS);
      waiters.set(nonce, settle);
      void mailbox.send(msg).then((sent) => {
        if (!sent) settle({ ok: false, reason: "offline" });
      });
    });
  }

  async function claim() {
    const result = await send({ kind: "claim", token });
    set({ bound: result.ok, lastReject: result.ok ? null : result.reason });
    return result;
  }

  const mailbox = startMailbox(token, "phone", {
    online() {
      set({ connection: "open", lastReject: null });
      void claim();
    },
    offline: () => disconnect("offline"),
    gone: () => disconnect("expired"),
    receive(_from, raw) {
      const msg = parseHandoffServerMessage(raw);
      if (!msg || msg.proto !== HANDOFF_PROTO) return;
      // Both phones can read this box. Updates belong to the last successful claim.
      if (
        msg.updateFor &&
        msg.updateFor === claimNonce &&
        state.bound &&
        msg.offer &&
        state.offer?.offerId === msg.offer.offerId
      ) {
        set({ offer: msg.offer });
        return;
      }
      const ack = msg.ack;
      if (!ack || !waiters.has(ack.nonce)) return;
      if (state.offer && msg.offer && state.offer.offerId !== msg.offer.offerId) {
        mailbox.close();
        disconnect("expired");
        return;
      }
      set({ offer: msg.offer });
      waiters.get(ack.nonce)?.(
        ack.ok ? { ok: true } : { ok: false, reason: ack.reason ?? "noOffer" },
      );
    },
  });

  return {
    state: () => state,
    subscribe(cb) {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    claim,
    async deliver(payload) {
      let r = await send({ kind: "deliver", token, payload });
      if (!r.ok && r.reason === "notBound") {
        const again = await claim();
        if (again.ok) r = await send({ kind: "deliver", token, payload });
      }
      set({ lastReject: r.ok ? null : r.reason });
      return r;
    },
    finish: () => send({ kind: "finish", token }),
    async abandon() {
      if (!state.bound) return;
      set({ bound: false });
      await mailbox.send({
        t: HANDOFF_MSG,
        proto: HANDOFF_PROTO,
        nonce: mintHandoffNonce(),
        cmd: { kind: "abandon", token },
      });
    },
    park() {
      mailbox.pause();
      if (state.lastReject !== "expired") disconnect("offline");
    },
    unpark: mailbox.resume,
    close() {
      listeners.clear();
      mailbox.close();
      disconnect("offline");
    },
  };
}
