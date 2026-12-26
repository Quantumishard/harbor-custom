import { useEffect, useState, useSyncExternalStore } from "react";
import { HostPairing } from "@/lib/lan-pair-host";
import { rememberPairing } from "@/lib/lan-trust";
import { hostHello, createPlayOnRouter } from "@/lib/remote/play-on-route";
import { hostTrustStore } from "@/lib/lan-trust-host";
import { lanAddress } from "./discovery";
import { configureDevices, deviceIdentity, deviceOptions } from "./network";

type Bridge = {
  onservicecallback: (response: string) => void;
  call: (uri: string, body: string) => void;
  cancel: () => void;
};
type Incoming = {
  returnValue: boolean;
  event?: "ready" | "changed" | "join" | "leave" | "frame";
  clientId?: number;
  host?: string;
  raw?: string;
};

const SERVICE = "luna://app.harbor.tv.setup/";
const RETRY_MS = 5000;

/**
 * The TV shows the code and the computer types it. The pairing still ends up the usual way
 * round: the TV keeps the token and connects out, since webOS cannot stay reachable.
 */
export function createTvPairing(reply: (clientId: number, frame: object) => void) {
  const hosts = new Map<number, string>();
  const pairing = new HostPairing({
    identity: deviceIdentity,
    store: {
      async remember(peer, token, pairedAt, _streamingOnly, clientId) {
        const host = hosts.get(clientId);
        if (!host) return;
        rememberPairing({
          peerId: peer.id,
          token,
          name: peer.name,
          platform: peer.platform,
          version: peer.version,
          host,
          pairedAt,
        });
        configureDevices({ peers: [...new Set([...deviceOptions().peers, peer.id])] });
      },
    },
  });
  const router = createPlayOnRouter({
    store: hostTrustStore(),
    pairing,
    reply,
    controlAllowed: () => deviceOptions().remote,
  });

  return {
    pairing,
    async receive({ event, clientId, host, raw }: Incoming) {
      if (clientId === undefined) return;
      if (event === "join" && host && lanAddress(host)) hosts.set(clientId, host);
      if (event === "leave") {
        pairing.release(clientId);
        hosts.delete(clientId);
      }
      if (event !== "frame" || !raw || !hosts.has(clientId)) return;
      let frame: { t?: string; id?: unknown; streamingOnly?: boolean };
      try {
        frame = JSON.parse(raw);
      } catch {
        return;
      }
      if (frame?.t === "hello") reply(clientId, hostHello());
      if (frame?.t !== "pair") return;
      // A TV has no streaming server to offer.
      if (frame.streamingOnly) {
        reply(clientId, { t: "ack", id: frame.id, ok: false, code: "refused" });
        return;
      }
      await router.route(frame, clientId, false);
    },
  };
}

function bridge(): Bridge {
  return new (window as unknown as { PalmServiceBridge: new () => Bridge }).PalmServiceBridge();
}

/** Makes this LG TV findable while mounted and returns the code it should be showing, if any. */
export function useTvPairing() {
  const [{ pairing, receive }] = useState(() =>
    createTvPairing((clientId, frame) => {
      try {
        bridge().call(SERVICE + "reply", JSON.stringify({ clientId, frame }));
      } catch {
        void 0;
      }
    }),
  );
  const pending = useSyncExternalStore(pairing.subscribe, pairing.current, () => null);

  useEffect(() => {
    if (!pending) return;
    const timer = window.setTimeout(pairing.cancel, Math.max(0, pending.expiresAt - Date.now()));
    return () => window.clearTimeout(timer);
  }, [pairing, pending]);

  useEffect(() => {
    let stream: Bridge | undefined;
    let retry = 0;
    let run = 0;
    function stop() {
      run += 1;
      window.clearTimeout(retry);
      stream?.cancel();
      stream = undefined;
      pairing.cancel();
    }
    async function start() {
      stop();
      if (document.hidden) return;
      const mine = run;
      const again = () => {
        stop();
        retry = window.setTimeout(() => void start(), RETRY_MS);
      };
      const self = await deviceIdentity();
      if (mine !== run) return;
      try {
        stream = bridge();
        stream.onservicecallback = (raw) => {
          if (mine !== run) return;
          const message = JSON.parse(raw) as Incoming;
          if (!message.returnValue || message.event === "changed") again();
          else void receive(message);
        };
        stream.call(
          SERVICE + "pairing",
          JSON.stringify({ subscribe: true, id: self.id, name: self.name }),
        );
      } catch {
        again();
      }
    }
    const visibility = () => void start();
    void start();
    document.addEventListener("visibilitychange", visibility);
    return () => {
      document.removeEventListener("visibilitychange", visibility);
      stop();
    };
  }, [pairing, receive]);

  return { pending, cancel: pairing.cancel };
}
