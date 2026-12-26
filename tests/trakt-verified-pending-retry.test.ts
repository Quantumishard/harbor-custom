import assert from "node:assert/strict";
import test from "node:test";
import "./_localstorage-stub.ts";
import {
  listPendingStops,
  recordPendingStop,
  beginPendingStop,
  flushPendingStops,
} from "../src/lib/trakt/pending-sync.ts";
test("verified anime completion retains its exact target when queued and retried", async () => {
  localStorage.removeItem("harbor.trakt.pendingstops.v1.default");
  const verifiedTarget = {
    kind: "episode",
    show: { ids: { tvdb: 262954 } },
    season: 6,
    number: 1,
  } as const;
  recordPendingStop("mal:14719", { season: 1, episode: 1 }, 100, 90, verifiedTarget);
  assert.deepEqual(listPendingStops()[0]?.verifiedTarget, verifiedTarget);
  const calls: unknown[][] = [];
  const result = await flushPendingStops({
    hasSession: () => true,
    resolveTarget: () => {
      throw Error("must not guess the target");
    },
    commit: async (...args) => {
      calls.push(args);
      return "recorded";
    },
  });
  assert.deepEqual(calls, [[verifiedTarget, "mal:14719", 100, 90, true]]);
  assert.deepEqual(result, { flushed: 1, remaining: 0 });
});

test("movie completion is durable before network acknowledgement and does not replay while live", async () => {
  localStorage.removeItem("harbor.trakt.pendingstops.v1.default");
  const settle = beginPendingStop("tt1234567", undefined, 100);
  assert.equal(listPendingStops().length, 1);
  let calls = 0;
  const deps = {
    hasSession: () => true,
    resolveTarget: () => ({ kind: "movie", ids: { imdb: "tt1234567" } }) as const,
    commit: async () => {
      calls++;
      return "recorded" as const;
    },
  };
  assert.deepEqual(await flushPendingStops(deps), { flushed: 0, remaining: 1 });
  assert.equal(calls, 0);
  settle("failed");
  assert.deepEqual(await flushPendingStops(deps), { flushed: 1, remaining: 0 });
  assert.equal(calls, 1);
});

test("an older acknowledgement does not delete a newer pending completion", async () => {
  localStorage.removeItem("harbor.trakt.pendingstops.v1.default");
  const older = beginPendingStop("tt1234567", { season: 1, episode: 2 }, 100);
  const newer = beginPendingStop("tt1234567", { season: 1, episode: 2 }, 100);
  older("recorded");
  assert.equal(listPendingStops().length, 1);
  newer("recorded");
  assert.equal(listPendingStops().length, 0);
});
