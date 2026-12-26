import { useEffect, useMemo, useRef, useState } from "react";
import { activeProfileId } from "@/lib/active-profile-id";
import { settingsOwner } from "@/lib/layout-sync/owner";
import { receivedChoices, setupSteps, stepFrom, type StepId } from "@/lib/onboarding-steps";
import { drawsPhonePages } from "@/lib/platform";
import { syncIdFor } from "@/lib/profile-sync/id-map";
import { syncPlatform } from "@/lib/settings-sync/platform";
import { useSetupProgress } from "@/lib/use-setup-progress";

export function useSetupSteps(replaying: boolean) {
  const [phone] = useState(drawsPhonePages);
  const { account, pulled, restored, done, services, bringing } = useSetupProgress();
  const [previous] = useState(() => (replaying ? account : ""));
  const syncing = !!account && account !== previous;
  const owner = syncing && pulled ? syncIdFor(settingsOwner(activeProfileId())) : null;
  const choices = useMemo(
    () => (owner ? receivedChoices(owner, syncPlatform()) : {}),
    [owner, account],
  );
  const stremio = syncing && restored;
  const tmdb = choices.tmdb && done.includes("tmdb");
  const route = setupSteps(phone, { ...choices, stremio, tmdb });
  const [page, setPage] = useState(() => ({ step: route[0], steps: route }));
  const [advance, setAdvance] = useState<StepId | null>(null);
  const touched = useRef(false);
  const { step, steps } = page;
  const stepIdx = steps.indexOf(step);
  const waiting = syncing && bringing && step === "welcome";

  // Keep the dots stable until we actually leave this page, even on a late pull.
  function go(target: StepId, backwards = false) {
    if (waiting && !backwards) {
      setAdvance(target);
      return;
    }
    setAdvance(null);
    const next = stepFrom(route, target, backwards);
    if (next === step) return;
    touched.current = false;
    setPage({ step: next, steps: route });
  }

  useEffect(() => {
    if (advance && !waiting) go(advance);
    else if (!route.includes(step) && !touched.current) go(step);
  });

  return {
    steps,
    step,
    stepIdx,
    waiting,
    services: syncing
      ? [...(stremio ? ["Stremio"] : []), ...(tmdb ? ["TMDB"] : []), ...services]
      : [],
    markEdited: () => {
      touched.current = true;
    },
    next: () => go(steps[stepIdx + 1]),
    back: () => go(steps[stepIdx - 1], true),
    jump: (index: number) => {
      if (index !== stepIdx) go(steps[index], index < stepIdx);
    },
  };
}
