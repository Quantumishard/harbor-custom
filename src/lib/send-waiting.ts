/** "skipped" was not sent now, "stop" ends the pass. */
export type Sent = "done" | "failed" | "skipped" | "stop";

// One title that is refused says nothing about the others. This many in a row do.
const FAILURES_IN_A_ROW = 3;

/**
 * Sends what waits for a service, one after the other. A pass ends early when the service seems to
 * be down, and the next one starts with what has waited longest since it was last refused, so that
 * titles that the service never takes do not hold up the rest. Gives back how many got there.
 */
export function sendingInTurn<T>(nameOf: (entry: T) => string) {
  let refused: string[] = [];
  return async (waiting: T[], send: (entry: T) => Promise<Sent>): Promise<number> => {
    const byName = new Map(waiting.map((entry) => [nameOf(entry), entry]));
    refused = refused.filter((name) => byName.has(name));
    const names = [...byName.keys()].filter((name) => !refused.includes(name));
    let done = 0;
    let inARow = 0;
    for (const name of [...names, ...refused]) {
      const sent = await send(byName.get(name)!);
      if (sent === "stop") break;
      if (sent === "skipped") continue;
      refused = refused.filter((other) => other !== name);
      if (sent === "done") {
        done += 1;
        inARow = 0;
        continue;
      }
      refused.push(name);
      inARow += 1;
      if (inARow === FAILURES_IN_A_ROW) break;
    }
    return done;
  };
}
