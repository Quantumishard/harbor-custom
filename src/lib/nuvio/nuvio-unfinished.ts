import type { NuvioProfile } from "./nuvio-types";

/**
 * What was begun for a Nuvio account and has to be finished before its changes are sent. It stands
 * here alone because the modules that tell it and the one that asks load each other.
 */
type Unfinished = {
  /** Whether there is something to finish that nobody is at work on. */
  waits: (accountId: string) => boolean;
  /** Whether nothing may be sent for the account just now. */
  holdsBack: (accountId: string) => boolean;
  finish: () => Promise<boolean>;
  /**
   * A list that is about to be shown: what this PC keeps follows who is where in it. Gives back the
   * places where somebody else may be now.
   */
  hear: (profiles: NuvioProfile[]) => number[];
};

export const unfinished: Unfinished = {
  waits: () => false,
  holdsBack: () => false,
  finish: () => Promise.resolve(true),
  hear: () => [],
};
