import assert from "node:assert/strict";

const MAX_STEPS = 200;
const nextTurn = () => new Promise<void>((resolve) => setImmediate(resolve));

export async function waitFor(
  ready: () => boolean,
  what: string,
  advance: () => Promise<void> = nextTurn,
) {
  for (let i = 0; i < MAX_STEPS && !ready(); i++) await advance();
  assert.ok(ready(), `Still waiting for ${what} after ${MAX_STEPS} steps`);
}

export async function settleWithinSteps<T>(job: Promise<T>, advance: () => Promise<void>) {
  let settled = false;
  const done = () => {
    settled = true;
  };
  void job.then(done, done);
  await waitFor(() => settled, "the primary profile transfer", advance);
  return job;
}
