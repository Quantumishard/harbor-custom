import { useEffect, useRef, useState } from "react";
import { loginIdentity } from "@/lib/account/identity";
import type { BpOnboardStepProps } from "../../bp-onboarding-frame";
import { useBpT } from "../../bp-i18n";
import { BpOnboardField } from "../bp-onboard-field";
import { BpOnboardKeyboard } from "../bp-onboard-keyboard";
import {
  BpDecisionAction,
  BpDecisionNote,
  BpDecisionRow,
  BpDecisionScroll,
} from "../bp-step-parts";

export function BpStepHarbor({ setPrimaryGuard }: BpOnboardStepProps) {
  const t = useBpT();
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [secret, setSecret] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const here = useRef(true);
  useEffect(() => {
    here.current = true;
    return () => {
      here.current = false;
    };
  }, []);

  const submit = async () => {
    if (!name.trim() || !password || busy) return false;
    setFailed(false);
    setBusy(true);
    try {
      await loginIdentity(name.trim(), password, () => here.current);
      setPassword("");
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
    // The account change advances this step after the first sync.
    return false;
  };
  useEffect(() => {
    setPrimaryGuard(name || password ? submit : null);
    return () => setPrimaryGuard(null);
  });

  const current = secret ? password : name;
  const write = (value: string) => (secret ? setPassword : setName)(value);
  return (
    <BpDecisionScroll>
      <BpOnboardField
        label={t("Username")}
        placeholder={t("Username")}
        value={name}
        onFocus={() => setSecret(false)}
        onChange={setName}
        active={!secret}
      />
      <BpOnboardField
        label={t("Password")}
        placeholder={t("Password")}
        value={password}
        secret
        onFocus={() => setSecret(true)}
        onChange={setPassword}
        onSubmit={() => void submit()}
        active={secret}
      />
      <BpDecisionRow>
        <BpDecisionAction
          label={busy ? t("Signing in…") : t("Sign in")}
          onSelect={() => void submit()}
          disabled={busy || !name.trim() || !password}
        />
      </BpDecisionRow>
      {failed && <BpDecisionNote alert text={t("That did not work. Check your details.")} />}
      <BpOnboardKeyboard
        onChar={(c) => write(current + c)}
        onBackspace={() => write(current.slice(0, -1))}
        onClear={() => write("")}
      />
    </BpDecisionScroll>
  );
}
