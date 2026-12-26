import "./_localstorage-stub.ts";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { JSDOM } from "jsdom";
import * as React from "react";
import * as jsx from "react/jsx-runtime";
import { createRoot } from "react-dom/client";
import ts from "typescript";
import { hookHarness } from "./helpers/hook-harness.ts";

const SERVER = "http://192.168.1.73:11480";
const HASH = "0123456789abcdef0123456789abcdef01234567";

type NativeArgs = {
  url: string;
  method: string;
  body?: string;
  timeoutMs: number;
  allowLocalNetwork: boolean;
};
type Reply = { status: number; body: unknown };

const calls: NativeArgs[] = [];
const SETTINGS = { values: { serverVersion: "harbor-engine" } };
let reply: (args: NativeArgs) => Reply | Promise<Reply> = () => ({ status: 200, body: SETTINGS });

const dom = new JSDOM("<main id='root'></main>", { url: "http://localhost:1420/" });
Object.assign(dom.window, {
  __TAURI_INTERNALS__: {
    invoke: async (command: string, payload: { args: NativeArgs }) => {
      assert.equal(command, "harbor_fetch");
      calls.push(payload.args);
      const { status, body } = await reply(payload.args);
      const text = typeof body === "string" ? body : JSON.stringify(body);
      return {
        status,
        ok: status < 400,
        body: Buffer.from(text).toString("base64"),
        contentType: "application/json",
      };
    },
  },
});
Object.assign(globalThis, {
  window: dom.window,
  document: dom.window.document,
  HTMLElement: dom.window.HTMLElement,
  IS_REACT_ACT_ENVIRONMENT: true,
  // The webview refuses a reply without CORS headers, which Harbor's own server never sends.
  fetch: async () => {
    throw new TypeError("Failed to fetch");
  },
});
localStorage.setItem("harbor.settings", JSON.stringify({ remoteStreamServerUrl: SERVER }));

const server = await import("../src/lib/stremio-server.ts");
const { createAndListFiles } = await import("../src/lib/torrent/stremio-stream.ts");
const { bridgeRows, formatBridgeSection } = await import("../src/lib/fetch-bridge-stats.ts");
const engineStats = await import("../src/lib/torrent/engine-stats.ts");
const deviceCards = await import("../src/lib/devices/device-cards.ts");
const { fetchEngineStats } = engineStats;

test.beforeEach(() => {
  calls.length = 0;
  reply = () => ({ status: 200, body: SETTINGS });
});

test("a server on another machine is probed outside the webview", async () => {
  assert.equal(await server.probeStremioServer(true, SERVER), true);
  assert.equal(calls[0].url, `${SERVER}/settings`);
  assert.equal(calls[0].timeoutMs, 1500);
});

test("a server name that resolves to a link-local address is allowed", async () => {
  assert.equal(await server.probeStremioServer(true, "http://living-room.local:11470"), true);
  assert.equal(calls[0].allowLocalNetwork, true);
});

test("a private server name stays out of the diagnostics", async () => {
  const names = [
    "living-room.local",
    "my-pc.tail1234.ts.net",
    "homeserver",
    "nas.local.",
    "box.fritz.box",
    "pc.localdomain",
  ];
  for (const name of names) await server.probeStremioServer(true, `http://${name}:11470`);
  await server.probeStremioServer(true, "http://streams.example.com:11470");
  const report = formatBridgeSection(bridgeRows()).join("\n");
  for (const name of names) assert.ok(!report.includes(name), report);
  assert.match(report, /harborFetch <local>/);
  assert.match(report, /harborFetch streams\.example\.com/);
});

test("a server that answers with an error is not ready", async () => {
  reply = () => ({ status: 500, body: SETTINGS });
  assert.equal(await server.probeStremioServer(true, SERVER), false);
});

test("another web service at the address is not a streaming server", async () => {
  const others = ["<!doctype html><title>Router</title>", [], null, {}, { error: "no" }];
  for (const body of [...others, { values: null }, { values: {} }]) {
    reply = () => ({ status: 200, body });
    assert.equal(await server.probeStremioServer(true, SERVER), false, JSON.stringify(body));
  }
});

test("the server's file list is read outside the webview", async () => {
  reply = () => ({
    status: 200,
    body: { guessedFileIdx: 1, files: [{ idx: 1, path: "Show/Show.S01E02.mkv", length: 7 }] },
  });
  const created = await createAndListFiles(HASH, ["tracker:udp://t.example:80"], null, 15000);
  assert.equal(created?.guessedFileIdx, 1);
  assert.equal(created?.files[0].name, "Show.S01E02.mkv");
  assert.equal(calls[0].method, "POST");
  assert.equal(calls[0].url, `${SERVER}/${HASH}/create`);
  assert.equal(calls[0].timeoutMs, 15000);
  assert.equal(calls[0].allowLocalNetwork, true);
  assert.deepEqual(JSON.parse(calls[0].body ?? "{}").torrent, { infoHash: HASH });
});

test("stats come from the server and a server without them is not down", async () => {
  const stream = `${SERVER}/${HASH}/1`;
  reply = () => ({ status: 200, body: { peers: 4, downloaded: 900 } });
  const known = await fetchEngineStats(HASH, 1, null, undefined, stream);
  assert.equal(known.kind === "ok" && known.stats.peers, 4);
  assert.equal(calls[0].url, `${stream}/stats.json`);
  assert.equal(calls[0].timeoutMs, 5000);
  assert.equal(calls[0].allowLocalNetwork, true);

  for (const [status, kind] of [
    [200, "empty"],
    [404, "empty"],
    [500, "down"],
    [503, "down"],
  ] as const) {
    reply = () => ({ status, body: {} });
    const stats = await fetchEngineStats(HASH, 1, null, undefined, stream);
    assert.equal(stats.kind, kind, `status ${status}`);
  }
});

test("a server that stops answering gets one stats request at a time and counts as down within 25 s", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "setInterval", "Date"] });
  let open = 0;
  let mostOpen = 0;
  reply = ({ timeoutMs }) => {
    open += 1;
    mostOpen = Math.max(mostOpen, open);
    return new Promise((_, reject) => {
      setTimeout(() => {
        open -= 1;
        reject(new Error("request timed out"));
      }, timeoutMs);
    });
  };
  const hook = hookHarness(
    "src/views/player/hooks/use-engine-stats.ts",
    "useEngineStats",
    { "@/lib/torrent/engine-stats": engineStats, "@/lib/stremio-server": server },
    { window: globalThis },
  );
  const args = { url: `${SERVER}/${HASH}/1`, infoHash: HASH, fileIdx: 1, active: true };
  hook.render(args);
  for (let passed = 0; passed < 25_000; passed += 500) {
    await new Promise((resolve) => setImmediate(resolve));
    t.mock.timers.tick(500);
  }
  await new Promise((resolve) => setImmediate(resolve));
  const { genuineFailure } = hook.render(args);
  hook.unmount();
  assert.equal(mostOpen, 1);
  assert.equal(genuineFailure, true);
});

test("a browser asks the server itself", async (t) => {
  const { __TAURI_INTERNALS__: internals } = dom.window as unknown as Record<string, unknown>;
  Reflect.deleteProperty(dom.window, "__TAURI_INTERNALS__");
  t.after(() => Object.assign(dom.window, { __TAURI_INTERNALS__: internals }));
  const asked: string[] = [];
  t.mock.method(globalThis, "fetch", async (url: string) => {
    asked.push(url);
    return new Response(JSON.stringify(SETTINGS));
  });
  const web = await import("../src/lib/stremio-server.ts?web");
  assert.equal(await web.probeStremioServer(true, SERVER), true);
  assert.deepEqual(asked, [`${SERVER}/settings`]);
  assert.equal(calls.length, 0);

  t.mock.method(
    globalThis,
    "fetch",
    (_url: string, init: RequestInit) =>
      new Promise((_, reject) =>
        init.signal?.addEventListener("abort", () => reject(new Error("aborted"))),
      ),
  );
  await assert.rejects(web.fetchFromServer(`${SERVER}/settings`, {}, 20), /aborted/);
});

async function settingsPageText(): Promise<string> {
  const code = ts.transpileModule(
    readFileSync("src/views/settings/player-panel/remote-server-section.tsx", "utf8"),
    {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
        jsx: ts.JsxEmit.ReactJSX,
      },
    },
  ).outputText;
  const stub = () => null;
  const box = ({ label, children }: { label?: React.ReactNode; children?: React.ReactNode }) =>
    React.createElement("div", null, label, children);
  const t = (key: string) => key;
  const modules: Record<string, unknown> = {
    react: React,
    "react/jsx-runtime": jsx,
    "lucide-react": { Server: stub },
    "@/lib/view": { useView: () => ({ setView() {} }) },
    "@/lib/devices/device-cards": deviceCards,
    "@/lib/devices/network": { configureDevices() {}, useDevices: () => ({ options: {} }) },
    "../icons": { Check: stub, Loader2: stub, Wifi: stub, X: stub },
    "@/lib/settings": {
      useSettings: () => ({
        settings: { remoteStreamServerUrl: SERVER, remoteStreamServerStrict: false },
        update() {},
      }),
    },
    "@/lib/i18n": { t, useT: () => t },
    "@/lib/stremio-server": server,
    "../shared": { Section: box, ToggleRow: stub },
    "../kit": { ROW_ACTION: "", ROW_DESC: "", SettingGroup: box, SettingRow: box },
    "./choice": { BADGE_BASE: "" },
  };
  const exports: Record<string, React.ComponentType> = {};
  new Function("require", "exports", code)((path: string) => {
    if (!(path in modules)) throw new Error(`Unexpected import: ${path}`);
    return modules[path];
  }, exports);

  const host = document.getElementById("root")!;
  const root = createRoot(host);
  await React.act(async () => {
    root.render(React.createElement(exports.ServerConnection));
  });
  await React.act(async () => {
    await new Promise((resolve) => setImmediate(resolve));
  });
  const text = host.textContent ?? "";
  await React.act(async () => root.unmount());
  return text;
}

test("the settings page shows a reachable server as connected", async () => {
  assert.match(await settingsPageText(), /Connected/);
  assert.equal(calls[0].url, `${SERVER}/settings`);
  assert.equal(calls[0].timeoutMs, 1500);
  assert.equal(calls[0].allowLocalNetwork, true);
});

test("the settings page shows a web page at the address as unreachable", async () => {
  reply = () => ({ status: 200, body: "<!doctype html><title>Router</title>" });
  assert.match(await settingsPageText(), /Unreachable/);
});
