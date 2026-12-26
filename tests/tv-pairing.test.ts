import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { once } from "node:events";
import test from "node:test";
import WebSocket from "ws";
import { nearbyDevices } from "../src/lib/devices/discovery.ts";
import { deviceOptions } from "../src/lib/devices/network.ts";
import { createTvPairing } from "../src/lib/devices/tv-pairing.ts";
import { LanPairSession, pairedHarbor } from "../src/lib/lan-trust.ts";
import { hashToken, hostTrustStore } from "../src/lib/lan-trust-host.ts";

const saved = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", {
  configurable: true,
  value: {
    getItem: (key: string) => saved.get(key) ?? null,
    setItem: (key: string, value: string) => void saved.set(key, value),
    removeItem: (key: string) => void saved.delete(key),
  },
});

const LAPTOP = { id: "laptop", name: "Laptop", platform: "windows", version: "1" };
const TOKEN = "ab".repeat(24);

function tv() {
  const replies: Record<string, unknown>[] = [];
  const host = createTvPairing((_client, frame) => replies.push(frame as Record<string, unknown>));
  const send = async (clientId: number, frame: object) => {
    await host.receive({ returnValue: true, event: "frame", clientId, raw: JSON.stringify(frame) });
    return replies.at(-1);
  };
  const join = (clientId: number, address: string) =>
    host.receive({ returnValue: true, event: "join", clientId, host: address });
  return { ...host, replies, send, join };
}

test("the TV shows a code and connects out to the computer that typed it", async () => {
  const { pairing, send, join } = tv();
  await join(1, "192.168.1.20");
  assert.equal((await send(1, { t: "hello" }))?.trust, "1");
  assert.equal((await send(1, { t: "pair", id: "a", step: "begin", peer: LAPTOP }))?.ok, true);
  const code = pairing.current()?.code;
  assert.ok(code);
  const wrong = await send(1, { t: "pair", id: "b", step: "code", code: "nope", token: TOKEN });
  assert.equal(wrong?.ok, false);
  assert.equal(pairedHarbor("laptop"), null);
  const right = await send(1, { t: "pair", id: "c", step: "code", code, token: TOKEN });
  assert.equal(right?.ok, true);
  assert.equal(pairedHarbor("laptop")?.host, "192.168.1.20");
  assert.equal(pairedHarbor("laptop")?.token, TOKEN);
  assert.ok(deviceOptions().peers.includes("laptop"));
  assert.equal(pairing.current(), null);
});

test("the TV refuses streaming-only pairing, outside addresses and dropped computers", async () => {
  const { pairing, replies, receive, send, join } = tv();
  await join(1, "192.168.1.20");
  const streaming = { t: "pair", id: "a", step: "begin", peer: LAPTOP, streamingOnly: true };
  assert.equal((await send(1, streaming))?.ok, false);
  assert.equal(pairing.current(), null);
  await join(2, "8.8.8.8");
  const before = replies.length;
  await send(2, { t: "pair", id: "a", step: "begin", peer: LAPTOP });
  assert.equal(replies.length, before);
  await send(1, { t: "pair", id: "b", step: "begin", peer: LAPTOP });
  assert.ok(pairing.current());
  await receive({ returnValue: true, event: "leave", clientId: 1 });
  assert.equal(pairing.current(), null);
});

test("a computer that types a TV's code trusts the TV instead of dialling it", async (t) => {
  const original = globalThis.WebSocket;
  const hadWindow = "window" in globalThis;
  if (!hadWindow) (globalThis as { window?: unknown }).window = globalThis;
  t.after(() => {
    globalThis.WebSocket = original;
    if (!hadWindow) delete (globalThis as { window?: unknown }).window;
  });
  class Socket {
    onopen?: () => void;
    onmessage?: (event: { data: string }) => void;
    constructor() {
      queueMicrotask(() => this.onopen?.());
    }
    send(raw: string) {
      const frame = JSON.parse(raw);
      const reply =
        frame.t === "hello"
          ? { t: "hello", proto: 1, server: "harbor-remote", trust: "1" }
          : {
              t: "ack",
              id: frame.id,
              ok: true,
              adopted: true,
              peer: { id: "tv", name: "Harbor TV", platform: "webos", version: "1" },
            };
      queueMicrotask(() => this.onmessage?.({ data: JSON.stringify(reply) }));
    }
    close() {}
  }
  globalThis.WebSocket = Socket as unknown as typeof WebSocket & typeof original;
  const session = new LanPairSession({ id: "tv", host: "192.168.1.9", port: 11471 }, LAPTOP);
  t.after(() => session.close());
  assert.equal((await session.open()).ok, true);
  const result = await session.submit("ABCD-EFGH");
  assert.ok(result.ok);
  assert.equal(pairedHarbor("tv"), null);
  assert.equal(hostTrustStore().peer("tv")?.tokenHash, await hashToken(result.peer.token));
});

test("the device list offers a waiting TV but not other devices that refuse control", () => {
  const row = { host: "192.168.1.9", port: 11471, commandable: false, name: "Harbor TV" };
  assert.deepEqual(nearbyDevices([{ ...row, id: "tv", tv: true }], []), [
    { id: "tv", host: "192.168.1.9", name: "Harbor TV", tv: true },
  ]);
  assert.deepEqual(nearbyDevices([{ ...row, id: "pc" }], []), []);
  assert.deepEqual(
    nearbyDevices([{ ...row, id: "tv", tv: true }], [{ peerId: "tv", host: "" }]),
    [],
  );
});

test("the TV helper takes pairing only from desktop Harbor and stops with the page", async (t) => {
  const require = createRequire(import.meta.url);
  type Reply = Record<string, unknown>;
  type Method = { call: (message: object) => void; cancel?: (message: object) => void };
  const methods: Record<string, Method> = {};
  const http = require("node:http");
  let server: import("node:http").Server | undefined;
  let announced = 0;
  const modules: Record<string, unknown> = {
    "webos-service": class {
      register(name: string, call: Method["call"], cancel?: Method["cancel"]) {
        methods[name] = { call, cancel };
      }
    },
    "./discovery.cjs": {
      announce: () => {
        announced += 1;
        return () => (announced -= 1);
      },
    },
    os: {
      networkInterfaces: () => ({
        eth0: [{ family: "IPv4", address: "192.168.1.2", internal: false }],
      }),
    },
    http: {
      createServer(fn: unknown) {
        const made: import("node:http").Server = http.createServer(fn);
        const bind = made.listen.bind(made);
        made.listen = ((_port: number, _host: string, ready: () => void) =>
          bind(0, "127.0.0.1", ready)) as typeof made.listen;
        server = made;
        return made;
      },
    },
  };
  const source = readFileSync(new URL("../webos/setup/service.cjs", import.meta.url), "utf8");
  new Function("require", "__dirname", source)(
    (id: string) => modules[id] ?? require(id),
    "/services",
  );
  assert.deepEqual(Object.keys(methods).sort(), ["discover", "pairing", "reply"]);
  const replies: Reply[] = [];
  const message = {
    sender: "app.harbor.tv",
    uniqueToken: "t",
    isSubscription: true,
    payload: { id: "0".repeat(32), name: "Harbor TV" },
    respond: (reply: Reply) => replies.push(reply),
  };
  methods.pairing.call({ ...message, sender: "other.app" });
  assert.equal(replies.pop()?.returnValue, false);
  methods.pairing.call(message);
  t.after(() => methods.pairing.cancel?.(message));
  assert.ok(server);
  await once(server, "listening");
  assert.equal(announced, 1);
  const { port } = server.address() as { port: number };
  const headers = { host: "192.168.1.2:11471" };
  const url = `ws://127.0.0.1:${port}/api/remote`;
  assert.equal((await fetch(`http://127.0.0.1:${port}/setup`)).status, 404);
  const website = new WebSocket(url, { headers, origin: "http://192.168.1.2:11471" });
  await once(website, "error");
  const desktop = new WebSocket(url, { headers, origin: "http://tauri.localhost" });
  await once(desktop, "open");
  const joined = replies.at(-1);
  assert.equal(joined?.event, "join");
  assert.equal(joined?.host, "127.0.0.1");
  const frame = new Promise<void>((resolve) => {
    const respond = message.respond;
    message.respond = (reply) => {
      const result = respond(reply);
      if (reply.event === "frame" && reply.raw === hello) resolve();
      return result;
    };
  });
  const hello = JSON.stringify({ t: "hello" });
  desktop.send(JSON.stringify({ t: "harborSetup", proto: 1 }));
  desktop.send(hello);
  await frame;
  const frames = replies.filter((r) => r.event === "frame").map((r) => r.raw);
  assert.deepEqual(frames, [hello]);
  const incoming = once(desktop, "message");
  methods.reply.call({ ...message, payload: { clientId: joined?.clientId, frame: { t: "ack" } } });
  assert.deepEqual(JSON.parse(String((await incoming)[0])), { t: "ack" });
  const closed = once(desktop, "close");
  methods.pairing.cancel?.(message);
  await closed;
  assert.equal(announced, 0);
});
