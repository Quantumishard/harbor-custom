import { useCallback, useEffect, useRef, useState } from "react";
import { boatBuilt } from "./setup-boat";
import { SetupHarbor, type HarborSession } from "./setup-harbor";
import { SetupRecovery } from "./setup-recovery";
import {
  SetupConnecting,
  SetupDone,
  SetupExpired,
  SetupIdleHost,
  SetupNoToken,
  SetupUnreachable,
} from "./setup-states";
import { SetupStremio } from "./setup-stremio";
import { SetupTmdb } from "./setup-tmdb";
import { STEP_ORDER, type SetupPayload, type SetupStepId } from "./setup-wire";
import type { SetupChrome } from "./setup-shell";
import { useSetupLink } from "./use-setup-link";

type Pending = { code: string; session: HarborSession };

export function MobileOnboard({
  onExit,
  setupOnly = false,
  initialCode,
}: {
  onExit: () => void;
  setupOnly?: boolean;
  initialCode: string | null;
}) {
  const [token, setToken] = useState(initialCode);
  if (!token) {
    return (
      <SetupNoToken
        chrome={{ setupOnly, status: "unreachable", stepIndex: 0, stepCount: 0, built: 0 }}
        onCode={setToken}
      />
    );
  }
  return (
    <OnboardFlow
      setupOnly={setupOnly}
      token={token}
      onExit={onExit}
      onReset={() => setToken(null)}
    />
  );
}

export function OnboardFlow({
  token,
  onExit,
  onReset,
  setupOnly,
}: {
  setupOnly: boolean;
  token: string;
  onReset: () => void;
  onExit: () => void;
}) {
  const link = useSetupLink(token);
  const [passed, setPassed] = useState<SetupStepId[]>([]);
  const [recovery, setRecovery] = useState<Pending | null>(null);

  const leave = async () => {
    await link.abandon();
    onExit();
  };

  // Hold the step numbers steady while the TV fills in missing credentials.
  const queue = useRef<SetupStepId[]>([]).current;
  const pending = link.armed ? link.offer?.pending : undefined;
  for (const step of STEP_ORDER) {
    if (pending?.includes(step) && !queue.includes(step)) queue.push(step);
  }

  const active = queue.find((s) => !passed.includes(s) && pending?.includes(s)) ?? null;
  // A service login may return after Skip or after the TV has covered the step.
  const editing = useRef(active);
  editing.current = active;
  const deliver = (payload: SetupPayload) => {
    if (editing.current === payload.step) return link.deliver(payload);
  };
  const [timedOut, setTimedOut] = useState(false);
  const bringing = !!link.offer?.bringing && !timedOut;
  useEffect(() => {
    if (!bringing) return;
    const timer = setTimeout(() => setTimedOut(true), 20_000);
    return () => clearTimeout(timer);
  }, [bringing]);
  const stepCount = queue.length;
  const stepIndex = active ? queue.indexOf(active) : Math.max(stepCount - 1, 0);

  const landed = queue.filter((s) => link.offer?.done.includes(s)).length;
  const chrome: SetupChrome = {
    setupOnly,
    status: link.status,
    idleHost: link.idleHost,
    stepIndex,
    stepCount,
    built: boatBuilt(landed, stepCount),
  };

  const [finishState, setFinishState] = useState<"idle" | "sending" | "failed" | "done">("idle");
  const finishing = useRef(false);
  const sendFinish = link.finish;
  const finish = useCallback(async () => {
    if (finishing.current) return;
    finishing.current = true;
    setFinishState("sending");
    const result = await sendFinish();
    finishing.current = false;
    setFinishState(result.ok ? "done" : "failed");
  }, [sendFinish]);
  const ready = link.armed && !active && !bringing && !recovery && link.status === "connected";
  useEffect(() => {
    if (ready && finishState === "idle") void finish();
  }, [ready, finishState, finish]);

  const pass = (step: SetupStepId) => {
    editing.current = null;
    setPassed((prev) => (prev.includes(step) ? prev : [...prev, step]));
  };

  if (finishState === "done") {
    return (
      <SetupDone
        chrome={chrome}
        done={link.offer?.done ?? []}
        services={link.offer?.services}
        onExit={leave}
      />
    );
  }
  if (link.expired) return <SetupExpired chrome={chrome} onExit={onReset} />;
  if (finishState === "sending") return <SetupConnecting chrome={chrome} bringing />;
  if (
    finishState === "failed" ||
    (link.status === "unreachable" && (!link.armed || !active || bringing))
  ) {
    return (
      <SetupUnreachable
        chrome={chrome}
        onRetry={
          finishState === "failed" && link.status === "connected"
            ? () => void finish()
            : () => {
                setFinishState("idle");
                link.reconnect();
              }
        }
        onExit={leave}
      />
    );
  }
  if (!link.armed) {
    return link.idleHost || link.busyElsewhere ? (
      <SetupIdleHost
        busyElsewhere={link.busyElsewhere}
        chrome={chrome}
        onRetry={link.reconnect}
        onExit={leave}
      />
    ) : (
      <SetupConnecting chrome={chrome} />
    );
  }

  if (recovery) {
    return (
      <SetupRecovery
        chrome={chrome}
        code={recovery.code}
        onContinue={() => {
          deliver({
            step: "harbor",
            session: recovery.session.session,
            handle: recovery.session.handle,
            refresh: recovery.session.refresh,
          });
          setRecovery(null);
        }}
      />
    );
  }

  if (bringing || !active) return <SetupConnecting chrome={chrome} bringing />;

  if (active === "tmdb") {
    return (
      <SetupTmdb
        chrome={chrome}
        delivery={link.deliveryOf("tmdb")}
        reject={link.rejectOf("tmdb")}
        onDeliver={(key) => deliver({ step: "tmdb", key })}
        onRetry={() => link.resetDelivery("tmdb")}
        onSkip={() => pass("tmdb")}
        onContinue={() => pass("tmdb")}
      />
    );
  }

  if (active === "stremio") {
    return (
      <SetupStremio
        chrome={chrome}
        delivery={link.deliveryOf("stremio")}
        reject={link.rejectOf("stremio")}
        onDeliver={(authKey) => deliver({ step: "stremio", authKey })}
        onRetry={() => link.resetDelivery("stremio")}
        onSkip={() => pass("stremio")}
        onContinue={() => pass("stremio")}
      />
    );
  }

  if (active === "harbor") {
    return (
      <SetupHarbor
        chrome={chrome}
        delivery={link.deliveryOf("harbor")}
        reject={link.rejectOf("harbor")}
        onDeliver={(s) =>
          deliver({
            step: "harbor",
            session: s.session,
            handle: s.handle,
            refresh: s.refresh,
          })
        }
        onRecovery={(code, session) => setRecovery({ code, session })}
        onRetry={() => link.resetDelivery("harbor")}
        onSkip={() => pass("harbor")}
        onContinue={() => pass("harbor")}
      />
    );
  }

  return null;
}
