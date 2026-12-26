import { useAuth } from "@/lib/auth";
import type { HandoffProgress } from "@/lib/tv-handoff/handoff-protocol";
import { useSetupProgress as useAccountProgress } from "@/lib/use-setup-progress";

export function useSetupProgress(): HandoffProgress {
  const { user } = useAuth();
  const { done, services, bringing } = useAccountProgress(!!user);
  // The phone needs service names and readiness only, never the local account ID.
  return { done, services, bringing };
}
