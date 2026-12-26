// @ts-expect-error Node test types are intentionally outside the browser-only tsconfig.
import assert from "node:assert/strict";
// @ts-expect-error Node test types are intentionally outside the browser-only tsconfig.
import test from "node:test";
import {
  directHostAllowsSensitive,
  directHostFor,
  directHostForRequest,
  noteDirectFailure,
  resetDirectHostPolicy,
} from "../src/lib/direct-host-policy.ts";

const SIMKL = "https://api.simkl.com/sync/activities?client_id=fixture";
const TMDB = "https://api.themoviedb.org/3/movie/1";
const SIMKL_CREDENTIALS = { Authorization: "Bearer token", "simkl-api-key": "key" };

test("the Simkl API takes its own credentials down the WebView path", () => {
  resetDirectHostPolicy();
  assert.equal(directHostFor(SIMKL), "api.simkl.com");
  assert.equal(directHostAllowsSensitive("api.simkl.com"), true);
  assert.equal(directHostForRequest(SIMKL, SIMKL_CREDENTIALS), "api.simkl.com");
  assert.equal(directHostForRequest(SIMKL, { Authorization: "Bearer token" }), "api.simkl.com");
  assert.equal(directHostForRequest(SIMKL, { "simkl-api-key": "key" }), "api.simkl.com");
});

test("the Simkl exception is pinned to HTTPS on the default port and its own headers", () => {
  resetDirectHostPolicy();
  for (const headers of [SIMKL_CREDENTIALS, { "simkl-api-key": "key" }]) {
    for (const url of [
      "http://api.simkl.com/sync/activities",
      "https://api.simkl.com:8443/sync/activities",
    ]) {
      assert.equal(directHostForRequest(url, headers), null, url);
    }
  }
  for (const headers of [
    { Cookie: "a=b" },
    { Authorization: "Bearer token", Cookie: "a=b" },
    { "simkl-api-key": "key", Cookie: "a=b" },
    { "X-Api-Key": "other" },
    { "X-Harbor-Auth": "Bearer token" },
    { "Proxy-Authorization": "Basic x" },
  ] as Array<Record<string, string>>) {
    assert.equal(directHostForRequest(SIMKL, headers), null, JSON.stringify(Object.keys(headers)));
  }
});

test("other direct hosts still send credentials through the native bridge", () => {
  resetDirectHostPolicy();
  assert.equal(directHostAllowsSensitive("api.themoviedb.org"), false);
  assert.equal(directHostForRequest(TMDB, {}), "api.themoviedb.org");
  assert.equal(directHostForRequest(TMDB, { Authorization: "Bearer token" }), null);
  assert.equal(directHostForRequest("https://example.invalid/x", {}), null);
});

test("the credentialed allowlist cannot be reached by lookalike host names", () => {
  assert.equal(directHostAllowsSensitive("api.simkl.com.evil.example"), false);
  assert.equal(directHostAllowsSensitive("evil.api.simkl.com"), false);
  resetDirectHostPolicy();
  assert.equal(
    directHostForRequest("https://api.simkl.com.evil.example/x", { Authorization: "Bearer t" }),
    null,
  );
});

test("Simkl falls back to the native bridge after repeated direct failures and recovers", () => {
  resetDirectHostPolicy();
  const start = 1_000_000;
  noteDirectFailure("api.simkl.com", start);
  assert.equal(directHostFor(SIMKL, start + 1), "api.simkl.com");
  noteDirectFailure("api.simkl.com", start + 2);
  assert.equal(directHostForRequest(SIMKL, {}, start + 3), null);
  assert.equal(directHostFor(SIMKL, start + 60_000 + 3), "api.simkl.com");
});

type FetchCall = { url: string; init: RequestInit };
type NativeCall = { command: string; args: Record<string, unknown> };

function tauriEnvironment(fetchImpl: (input: unknown, init?: RequestInit) => Promise<Response>) {
  const webview: FetchCall[] = [];
  const native: NativeCall[] = [];
  const globals = globalThis as Record<string, unknown>;
  globals.fetch = async (input: unknown, init?: RequestInit) => {
    webview.push({ url: String(input), init: init ?? {} });
    return fetchImpl(input, init);
  };
  globals.window = {
    __TAURI_INTERNALS__: {
      invoke: async (command: string, payload?: { args?: Record<string, unknown> }) => {
        native.push({ command, args: payload?.args ?? {} });
        return {
          status: 200,
          ok: true,
          body: "{}",
          contentType: "application/json",
          headers: {},
          url: "",
        };
      },
      transformCallback: () => 0,
    },
    location: { hostname: "tauri.localhost", protocol: "http:" },
    dispatchEvent: () => true,
    addEventListener: () => {},
    removeEventListener: () => {},
  };
  return { webview, native };
}

test("safeFetch sends Simkl calls through the WebView fetch with credentials omitted and redirects refused", async () => {
  resetDirectHostPolicy();
  const globals = globalThis as Record<string, unknown>;
  const previousWindow = globals.window;
  const previousFetch = globals.fetch;
  const { webview, native } = tauriEnvironment(
    async () =>
      new Response(JSON.stringify({ all: "fixture" }), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
  );
  try {
    const mod = await import(`../src/lib/safe-fetch.ts?simkl-direct=${Date.now()}`);
    const res = await mod.safeFetch(SIMKL, { headers: SIMKL_CREDENTIALS });
    assert.equal(res.status, 200);
    assert.deepEqual(
      webview.map((call) => call.url),
      [SIMKL],
    );
    const forwarded = new Headers(webview[0].init.headers);
    assert.equal(forwarded.get("authorization"), "Bearer token");
    assert.equal(forwarded.get("simkl-api-key"), "key");
    assert.equal(webview[0].init.credentials, "omit");
    assert.equal(webview[0].init.redirect, "error");
    assert.deepEqual(native, []);

    await mod.safeFetch(TMDB, { headers: { Authorization: "Bearer token" } });
    assert.deepEqual(
      native.map((call) => call.command),
      ["harbor_fetch"],
    );
  } finally {
    globals.window = previousWindow;
    globals.fetch = previousFetch;
  }
});

test("a failing Simkl GET falls back once, demotes the host for 60s, and recovers through the WebView", async () => {
  resetDirectHostPolicy();
  const globals = globalThis as Record<string, unknown>;
  const previousWindow = globals.window;
  const previousFetch = globals.fetch;
  const realNow = Date.now;
  let now = 2_000_000;
  Date.now = () => now;
  let fail = true;
  const { webview, native } = tauriEnvironment(async () => {
    if (fail) throw new TypeError("Failed to fetch");
    return new Response("{}", { status: 200, headers: { "content-type": "application/json" } });
  });
  try {
    const mod = await import(`../src/lib/safe-fetch.ts?simkl-fallback=${Date.now()}`);
    const get = () => mod.safeFetch(SIMKL, { headers: SIMKL_CREDENTIALS });

    assert.equal((await get()).status, 200);
    assert.equal(webview.length, 1);
    assert.equal(webview[0].init.redirect, "error");
    assert.deepEqual(
      native.map((call) => call.command),
      ["harbor_fetch"],
    );
    assert.equal(native[0].args.followRedirects, false, "fallback refuses redirects");

    now += 1_000;
    assert.equal((await get()).status, 200);
    assert.equal(webview.length, 2);
    assert.equal(native.length, 2);
    assert.equal(native[1].args.followRedirects, false);

    now += 1_000;
    assert.equal((await get()).status, 200);
    assert.equal(webview.length, 2, "demoted host skips the WebView for 60 seconds");
    assert.equal(native.length, 3);
    assert.equal(native[2].args.followRedirects, false, "demoted native call refuses redirects");

    now += 61_000;
    fail = false;
    assert.equal((await get()).status, 200);
    assert.equal(webview.length, 3, "the WebView is tried again after the decay window");
    assert.equal(native.length, 3);
  } finally {
    Date.now = realNow;
    globals.window = previousWindow;
    globals.fetch = previousFetch;
  }
});

test("a rejected Simkl POST is never replayed through the native bridge", async () => {
  resetDirectHostPolicy();
  const globals = globalThis as Record<string, unknown>;
  const previousWindow = globals.window;
  const previousFetch = globals.fetch;
  const { webview, native } = tauriEnvironment(async () => {
    throw new TypeError("Failed to fetch");
  });
  try {
    const mod = await import(`../src/lib/safe-fetch.ts?simkl-post=${Date.now()}`);
    await assert.rejects(
      mod.safeFetch("https://api.simkl.com/scrobble/start?client_id=fixture", {
        method: "POST",
        headers: SIMKL_CREDENTIALS,
        body: JSON.stringify({ progress: 10 }),
      }),
      /Failed to fetch/,
    );
    assert.equal(webview.length, 1);
    assert.deepEqual(native, []);
  } finally {
    globals.window = previousWindow;
    globals.fetch = previousFetch;
  }
});
