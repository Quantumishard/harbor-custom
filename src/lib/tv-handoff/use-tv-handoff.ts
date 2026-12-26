import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { formatHandoffCode, handoffUrl, SETUP_ADDRESS } from "./handoff-code";
import { startHandoffHost, type HandoffHost } from "./handoff-host";
import { buildHandoffQr, type HandoffQr } from "./handoff-qr";
import {
  HANDOFF_STALL_MS,
  type HandoffOffer,
  type HandoffPayload,
  type HandoffProgress,
  type HandoffStepId,
} from "./handoff-protocol";

export type TvHandoffPhase =
  | "off"
  | "starting"
  | "offline"
  | "waiting"
  | "stalled"
  | "claimed"
  | "complete";

export type TvHandoff = {
  phase: TvHandoffPhase;
  url: string | null;
  code: string | null;
  codeDisplay: string | null;
  qr: HandoffQr | null;
  bringing: boolean;
  services: HandoffProgress["services"];
  pending: HandoffStepId[];
  done: HandoffStepId[];
  expiresAt: number | null;
  restart: () => void;
};

export type UseTvHandoffOptions = {
  active: boolean;
  steps: readonly HandoffStepId[];
  onFinish?: () => void;
  progress?: HandoffProgress;
  onPayload: (payload: HandoffPayload, current: () => boolean) => void | Promise<void>;
  ttlMs?: number;
};

const EMPTY: HandoffStepId[] = [];

export function useTvHandoff(opts: UseTvHandoffOptions): TvHandoff {
  const { active, ttlMs } = opts;
  const stepKey = opts.steps.join(",");
  const [phase, setPhase] = useState<TvHandoffPhase>("starting");
  const [offer, setOffer] = useState<HandoffOffer | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const latest = useRef(opts);
  latest.current = opts;
  const host = useRef<HandoffHost | null>(null);

  useEffect(() => {
    function stop() {
      host.current?.stop();
      host.current = null;
    }
    function connect() {
      if (!active || document.hidden || !globalThis.crypto?.subtle || !crypto.getRandomValues) {
        stop();
        setPhase("off");
        return;
      }
      if (host.current) return;
      try {
        host.current = startHandoffHost({
          steps: stepKey ? (stepKey.split(",") as HandoffStepId[]) : [],
          ttlMs,
          onFinish: () => latest.current.onFinish?.(),
          progress: latest.current.progress,
          onPayload: (payload, current) => latest.current.onPayload(payload, current),
          onStatus: setPhase,
          onChange(next, code) {
            setOffer(next);
            setToken(code);
            setPhase(
              next.state === "open"
                ? "waiting"
                : next.state === "expired"
                  ? "starting"
                  : next.state,
            );
          },
        });
      } catch {
        setPhase("off");
      }
    }
    connect();
    document.addEventListener("visibilitychange", connect);
    window.addEventListener("pagehide", stop);
    window.addEventListener("pageshow", connect);
    return () => {
      document.removeEventListener("visibilitychange", connect);
      window.removeEventListener("pagehide", stop);
      window.removeEventListener("pageshow", connect);
      stop();
    };
  }, [active, stepKey, ttlMs]);

  useEffect(() => {
    if (opts.progress) host.current?.update(opts.progress);
  }, [opts.progress]);

  useEffect(() => {
    if (phase !== "waiting") return;
    const id = setTimeout(() => setPhase("stalled"), HANDOFF_STALL_MS);
    return () => clearTimeout(id);
  }, [phase, token]);

  const restart = useCallback(() => host.current?.restart(), []);
  const live = active && (phase === "waiting" || phase === "stalled" || phase === "claimed");
  const code = live ? token : null;
  const qr = useMemo(() => (code ? buildHandoffQr(handoffUrl(code)) : null), [code]);
  return {
    phase: active ? phase : "off",
    url: code ? SETUP_ADDRESS : null,
    code,
    codeDisplay: code ? formatHandoffCode(code) : null,
    qr,
    bringing: !!opts.progress?.bringing,
    services: opts.progress?.services ?? [],
    pending: offer?.pending ?? EMPTY,
    done: opts.progress?.done ?? offer?.done ?? EMPTY,
    expiresAt: offer?.expiresAt ?? null,
    restart,
  };
}
