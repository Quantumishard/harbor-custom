import { startMailbox } from "./handoff-mailbox";
import {
  HANDOFF_MSG,
  HANDOFF_PROTO,
  parseHandoffEnvelope,
  type HandoffOffer,
  type HandoffPayload,
  type HandoffProgress,
  type HandoffResult,
  type HandoffServerMessage,
  type HandoffStepId,
} from "./handoff-protocol";
import { createHandoffSession } from "./handoff-session";

const APPLY_TIMEOUT_MS = 20_000;

export type HandoffHostOptions = {
  steps: readonly HandoffStepId[];
  progress?: HandoffProgress;
  onPayload: (payload: HandoffPayload, current: () => boolean) => void | Promise<void>;
  onFinish?: () => void;
  onChange: (offer: HandoffOffer, token: string) => void;
  onStatus?: (status: "starting" | "offline") => void;
  ttlMs?: number;
};

export type HandoffHost = {
  token(): string;
  offer(): HandoffOffer;
  update(progress: HandoffProgress): void;
  restart(): void;
  stop(): void;
};

let active: HandoffHost | null = null;

export function startHandoffHost(opts: HandoffHostOptions): HandoffHost {
  active?.stop();
  let session = createHandoffSession(opts.steps, { ttlMs: opts.ttlMs });
  let progress = opts.progress;
  let claim: string | undefined;
  let sending = Promise.resolve(true);
  let online = false;
  let stopped = false;
  let finishNotified = false;
  let mailbox: ReturnType<typeof startMailbox>;
  let expiry: ReturnType<typeof setTimeout>;

  function send(msg: HandoffServerMessage) {
    const box = mailbox;
    sending = sending.then(() => box.send(msg));
    return sending;
  }

  function publish() {
    if (!online) return;
    const offer = session.offer();
    opts.onChange(offer, session.token);
    if (claim) void send({ t: HANDOFF_MSG, proto: HANDOFF_PROTO, offer, updateFor: claim });
  }

  function start() {
    online = false;
    claim = undefined;
    if (progress) session.update(progress);
    opts.onStatus?.("starting");
    const offer = session;
    mailbox = startMailbox(session.token, "tv", {
      online: () => {
        online = true;
        publish();
      },
      offline: () => {
        online = false;
        opts.onStatus?.("offline");
      },
      gone: restart,
      async receive(from, raw) {
        const env = parseHandoffEnvelope(raw);
        if (!env) return;
        const nonce = env.ok ? env.msg.nonce : env.nonce;
        const cmd = env.ok ? env.msg.cmd : null;
        let result: HandoffResult;
        if (!env.ok || !cmd) result = { ok: false, reason: "badPayload" };
        else if (env.msg.proto !== HANDOFF_PROTO) result = { ok: false, reason: "badProto" };
        else if (cmd.kind === "hello") result = { ok: true };
        else if (cmd.kind === "claim") {
          result = offer.claim(from, cmd.token);
          if (result.ok) claim = nonce;
        } else if (cmd.kind === "finish") result = offer.finish(from, cmd.token);
        else if (cmd.kind === "abandon") result = offer.abandon(from, cmd.token);
        else {
          result = offer.checkDeliver(from, cmd.token, cmd.payload);
          if (result.ok && offer.offer().bringing) result = { ok: false, reason: "applyFailed" };
          if (result.ok) {
            let applying = true;
            let timer: ReturnType<typeof setTimeout> | undefined;
            try {
              await Promise.race([
                opts.onPayload(cmd.payload, () => applying && !stopped && offer === session),
                new Promise<never>((_, reject) => {
                  timer = setTimeout(() => reject(new Error("apply timed out")), APPLY_TIMEOUT_MS);
                }),
              ]);
              offer.commitDeliver(cmd.payload);
            } catch {
              result = { ok: false, reason: "applyFailed" };
            } finally {
              applying = false;
              clearTimeout(timer);
            }
          }
        }
        if (stopped || offer !== session) return;
        const msg: HandoffServerMessage = {
          t: HANDOFF_MSG,
          proto: HANDOFF_PROTO,
          offer: offer.offer(),
          ack: { nonce, ok: result.ok, reason: result.ok ? null : result.reason },
        };
        const sent = await send(msg);
        if (stopped || offer !== session) return;
        if (offer.needsRemint()) return restart();
        if (!sent) return;
        opts.onChange(offer.offer(), offer.token);
        if (cmd?.kind === "finish" && result.ok && !finishNotified) {
          finishNotified = true;
          opts.onFinish?.();
        }
      },
    });
    expiry = setTimeout(
      () => {
        if (offer.offer().state === "complete") mailbox.close();
        else restart();
      },
      Math.max(0, offer.expiresAt - Date.now()),
    );
  }

  function restart() {
    if (stopped) return;
    clearTimeout(expiry);
    mailbox.close();
    const prev = session.offer();
    session = createHandoffSession(prev.pending, { ttlMs: opts.ttlMs, initialDone: prev.done });
    start();
  }

  const host: HandoffHost = {
    token: () => session.token,
    offer: () => session.offer(),
    restart,
    update(next) {
      if (stopped || JSON.stringify(progress) === JSON.stringify(next)) return;
      progress = next;
      session.update(next);
      publish();
    },
    stop() {
      if (stopped) return;
      stopped = true;
      clearTimeout(expiry);
      mailbox.close();
      if (active === host) active = null;
    },
  };
  start();
  active = host;
  return host;
}
