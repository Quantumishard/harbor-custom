import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { evaluateModule } from "./helpers/module-dom.ts";
import { json, turns } from "./helpers/flaky-service.ts";

const LIMIT = 30_000;
const device = { deviceCode: "d", expiresIn: 600, pollIntervalSec: 5 };
const session = { accessToken: "a", refreshToken: "r" };
const token = { access_token: "a", refresh_token: "r", created_at: 1, expires_in: 2 };

/** The sign-in with a Trakt that never answers its first `silent` questions, then with `reply`. */
function signIn(t: TestContext, silent: number, reply?: unknown) {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: 1_000 });
  const saved: { username: string | null }[] = [];
  let asked = 0;
  t.mock.method(AbortSignal, "timeout", (ms: number) => {
    const own = new AbortController();
    setTimeout(() => own.abort(new DOMException("late", "TimeoutError")), ms);
    return own.signal;
  });
  t.mock.method(globalThis, "fetch", (_url: string, init: RequestInit) => {
    asked += 1;
    if (asked > silent) return Promise.resolve(json(reply));
    return new Promise((_, reject) =>
      init.signal?.addEventListener("abort", () => reject(init.signal!.reason)),
    );
  });
  const auth = evaluateModule("src/lib/trakt/device-auth.ts", {
    "./client": { TRAKT_TIMEOUT_MS: LIMIT },
    "./config": { TRAKT_API_BASE: "", TRAKT_CLIENT_ID: "", TRAKT_DEVICE_TOKEN_PROXY: "" },
    "./pending-sync": { forgetUnnamedStops: () => {} },
    "./session": { setSession: (next: (typeof saved)[number]) => saved.push(next) },
  });
  const pass = async (ms: number) => {
    await turns();
    t.mock.timers.tick(ms);
    await turns();
  };
  return { auth, saved, pass, asked: () => asked };
}

test("the sign-in to Trakt says it when no code comes", async (t) => {
  const { auth, pass } = signIn(t, 1);
  let outcome = "still waiting";
  auth.requestDeviceCode().catch((error: Error) => (outcome = error.name));
  await pass(LIMIT - 1);
  assert.equal(outcome, "still waiting");
  await pass(1);
  assert.equal(outcome, "TimeoutError");
});

test("a question for the token that gets no answer is asked again", async (t) => {
  const { auth, pass, asked } = signIn(t, 1, token);
  const heard: string[] = [];
  auth.pollForToken(device, (result: { kind: string }) => heard.push(result.kind));
  await pass(LIMIT);
  assert.deepEqual(heard, [], "the code still counts, so nothing is given up");
  await pass(device.pollIntervalSec * 1000);
  assert.deepEqual(heard, ["authorized"]);
  assert.equal(asked(), 2);
});

test("a Trakt that never answers ends the sign-in when the code runs out", async (t) => {
  const { auth, pass } = signIn(t, Infinity);
  const heard: string[] = [];
  auth.pollForToken(device, (result: { kind: string }) => heard.push(result.kind));
  for (let i = 0; i < 40; i += 1) await pass(LIMIT);
  assert.deepEqual(heard, ["expired"]);
});

test("one is signed in without a name when only the name does not come", async (t) => {
  const { auth, saved, pass } = signIn(t, 1);
  void auth.completeAuthorization(session);
  await pass(LIMIT);
  assert.deepEqual(saved, [{ ...session, username: null }]);
});
