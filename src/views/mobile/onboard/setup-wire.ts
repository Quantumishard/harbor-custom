import {
  HANDOFF_STEPS,
  type HandoffPayload,
  type HandoffStepId,
} from "@/lib/tv-handoff/handoff-protocol";

/**
 * The phone speaks the TV's contract directly. An earlier pass mirrored a
 * second dialect here and neither side could ever parse the other, so nothing
 * below may redeclare a frame shape: import it or it drifts again.
 */
export type SetupStepId = HandoffStepId;
export type SetupPayload = HandoffPayload;

export const STEP_ORDER: readonly SetupStepId[] = HANDOFF_STEPS;
