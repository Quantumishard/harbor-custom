import assert from "node:assert/strict";
import test from "node:test";
import { evaluateModule } from "./helpers/module-dom.ts";

const session = { accessToken: "a", refreshToken: "r", username: "u" };

/** Trakt as it is when it takes the call and never answers: only the caller's own limit ends it. */
const silent = (_url: string, init: RequestInit) =>
  new Promise<Response>((_, reject) => {
    init.signal?.addEventListener("abort", () => reject(init.signal!.reason));
  });

async function withLimits(
  fetch: (url: string, init: RequestInit) => Promise<Response>,
  run: (client: any, limits: { ms: number; end: () => void }[]) => Promise<void>,
) {
  const limits: { ms: number; end: () => void }[] = [];
  const was = { fetch: globalThis.fetch, timeout: AbortSignal.timeout };
  AbortSignal.timeout = (ms) => {
    const own = new AbortController();
    limits.push({ ms, end: () => own.abort(new DOMException("late", "TimeoutError")) });
    return own.signal;
  };
  globalThis.fetch = fetch as typeof globalThis.fetch;
  try {
    await run(
      evaluateModule("src/lib/trakt/client.ts", {
        "./config": {
          TRAKT_API_BASE: "https://api.invalid",
          TRAKT_TOKEN_PROXY: "https://token.invalid",
        },
        "./session": { getSession: () => session, setSession: () => {} },
      }),
      limits,
    );
  } finally {
    globalThis.fetch = was.fetch;
    AbortSignal.timeout = was.timeout;
  }
}
/** Turns of the event loop, until `done` or for long enough to say that nothing comes. */
const turns = async (done = () => false) => {
  for (let turn = 0; turn < 100 && !done(); turn += 1) await new Promise((r) => setImmediate(r));
};
const settled = async (promise: Promise<unknown>) => {
  const outcome = promise.then(
    () => "answered",
    (error) => (error as Error).name,
  );
  return Promise.race([outcome, turns().then(() => "still waiting")]);
};

test("a request to Trakt gives up when no answer comes", () =>
  withLimits(silent, async (client, limits) => {
    const request = client.traktRequest("/sync/history");
    limits.forEach((limit) => limit.end());
    assert.equal(await settled(request), "TimeoutError");
    assert.deepEqual(
      limits.map((limit) => limit.ms),
      [30_000],
    );
  }));

test("a new token that never comes does not hold up the requests that wait for it", () =>
  withLimits(
    async (url, init) =>
      url.startsWith("https://token") ? silent(url, init) : new Response("{}", { status: 401 }),
    async (client, limits) => {
      const requests = [client.traktRequest("/a"), client.traktRequest("/b")];
      await turns(() => limits.length === 3);
      assert.equal(limits.length, 3, "two requests and one new token");
      limits.forEach((limit) => limit.end());
      for (const request of requests) assert.equal(await settled(request), "Error");
    },
  ));
