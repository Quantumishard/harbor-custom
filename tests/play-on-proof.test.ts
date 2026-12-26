import "./_localstorage-stub.ts";
import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";

/** Both ends in one process, joined by a fake network that keeps everything said on it. */
const wire: string[] = [];
type Server = {
  hello: (client: number) => object;
  receive: (msg: any, client: number) => Promise<object | null>;
};
let server: Server;
let nextClient = 1;

class FakeSocket {
  onopen: (() => void) | null = null;
  onclose: (() => void) | null = null;
  onerror: (() => void) | null = null;
  onmessage: ((event: { data: string }) => void) | null = null;
  private readonly client = nextClient++;
  constructor() {
    queueMicrotask(() => {
      this.onopen?.();
      this.deliver(server.hello(this.client));
    });
  }
  private deliver(frame: object) {
    const data = JSON.stringify(frame);
    wire.push(data);
    this.onmessage?.({ data });
  }
  send(data: string) {
    wire.push(data);
    const msg = JSON.parse(data);
    if (msg.t === "hello") return this.deliver(server.hello(this.client));
    void server.receive(msg, this.client).then((reply) => reply && this.deliver(reply));
  }
  close() {}
}

const g = globalThis as Record<string, any>;
g.window ??= globalThis;
g.WebSocket = FakeSocket;

const { HostTrustStore, hostTrustStore } = await import("../src/lib/lan-trust-host.ts");
const { HostPairing } = await import("../src/lib/lan-pair-host.ts");
const { createPlayOnRouter, hostHello } = await import("../src/lib/remote/play-on-route.ts");
const trust = await import("../src/lib/lan-trust.ts");
const { sendToInstance } = await import("../src/components/play-on-send.ts");

const HOST = { id: "host-1", name: "Den PC", platform: "windows", version: "1.0.5" };
const ME = { id: "me-1", name: "Laptop", platform: "linux", version: "1.0.5" };
const TOKEN = "ab".repeat(24);
const target = { host: "192.168.1.20", port: 11480, id: HOST.id };
const instance = { ...HOST, ...target, commandable: true, theme: null, isSelf: false } as never;
const movie = { metaId: "tt1", metaType: "movie", fromInstance: ME.id };

function memory(): Storage {
  const map = new Map<string, string>();
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, String(v)),
  } as Storage;
}

function host() {
  const store = new HostTrustStore(memory());
  const pairing = new HostPairing({ store, identity: async () => HOST });
  const played: unknown[] = [];
  const router = createPlayOnRouter({
    store,
    pairing,
    reply: () => {},
    controlAllowed: () => true,
  });
  const receive: Server["receive"] = async (msg, client) => {
    const result = await router.handle(msg, client, false);
    if (result?.dispatch) played.push(result.dispatch);
    return result?.ack ?? null;
  };
  return { store, pairing, played, receive };
}

const pairWith = (extra: object = {}) =>
  trust.rememberPairing({
    peerId: HOST.id,
    token: TOKEN,
    name: HOST.name,
    platform: HOST.platform,
    version: "",
    host: target.host,
    pairedAt: 1,
    ...extra,
  });

beforeEach(() => {
  wire.length = 0;
});
afterEach(() => {
  trust.forgetPairing(HOST.id);
  hostTrustStore().forget(HOST.id);
});

test("playing on another Harbor never puts the pairing token on the network", async () => {
  const h = host();
  await h.store.remember(ME, TOKEN, 1);
  server = { hello: hostHello, receive: h.receive };
  pairWith();
  assert.deepEqual(await sendToInstance(instance, "playMeta", movie), { ok: true });
  assert.equal(h.played.length, 1);
  assert.equal(wire.join().includes(TOKEN), false);
  assert.equal(wire.join().includes(h.store.peers()[0].tokenHash), false);
  assert.equal(trust.pairedHarbor(HOST.id)?.proofs, true);
});

test("an overheard command cannot be repeated or changed", async () => {
  const h = host();
  await h.store.remember(ME, TOKEN, 1);
  server = { hello: hostHello, receive: h.receive };
  pairWith();
  await sendToInstance(instance, "playMeta", movie);
  const heard = JSON.parse(wire.find((line) => line.includes('"proof"'))!);
  hostHello(900);
  const again = (await h.receive(heard, 900)) as { ok: boolean };
  assert.equal(again.ok, false);
  assert.equal(((await h.receive(heard, 901)) as { ok: boolean }).ok, false, "no challenge given");
  assert.equal(h.played.length, 1);

  const { playOnProof, hashToken } = await import("../src/lib/lan-trust-host.ts");
  const { challenge } = hostHello(902);
  const command = { action: "playMeta", ...movie };
  const proof = await playOnProof(await hashToken(TOKEN), challenge!, "c1", command);
  const changed = { t: "cmd", id: "c1", proof, command: { ...command, metaId: "tt2" } };
  assert.equal(((await h.receive(changed, 902)) as { ok: boolean }).ok, false);
  assert.equal(h.played.length, 1);
});

test("something posing as an older Harbor is not given the token", async () => {
  const asked: any[] = [];
  const older = (hello: object): Server => ({
    hello: () => hello,
    receive: async (msg) => {
      asked.push(msg);
      return { t: "ack", id: msg.id, ok: true };
    },
  });
  for (const kind of [{ proofs: true }, { synced: true }]) {
    pairWith(kind);
    for (const hello of [
      { t: "hello", proto: 1, server: "harbor-remote", trust: "1" },
      { t: "hello", proto: 1, server: "harbor-remote", trust: "1", challenge: "short" },
    ]) {
      server = older(hello);
      const result = await sendToInstance(instance, "playMeta", movie);
      assert.deepEqual(result, { ok: false, reason: "untrusted" });
    }
  }
  assert.equal(asked.length, 0);
  assert.equal(wire.join().includes(TOKEN), false);

  // One paired by hand long ago that never took a proof still works the old way.
  trust.forgetPairing(HOST.id);
  pairWith();
  server = older({ t: "hello", proto: 1, server: "harbor-remote", trust: "1" });
  assert.deepEqual(await sendToInstance(instance, "playMeta", movie), { ok: true });
  assert.equal(asked[0].token, TOKEN);
});

test("a pairing the account made is never satisfied by a bare token", async () => {
  const h = host();
  await h.store.remember(ME, TOKEN, 1, false, undefined, true);
  const command = { action: "playMeta", ...movie };
  const reply = (await h.receive({ t: "cmd", id: "c1", token: TOKEN, command }, 7)) as any;
  assert.equal(reply.ok, false);
});

test("pairing with a code sends neither the code nor the token", async () => {
  const h = host();
  server = { hello: hostHello, receive: h.receive };
  const session = new trust.LanPairSession(target, ME);
  assert.equal((await session.open()).ok, true);
  const code = h.pairing.current()!.code;
  assert.deepEqual(await session.submit("00000000"), { ok: false, code: "badCode" });
  const done = await session.submit(code.toLowerCase());
  assert.equal(done.ok, true);
  const { token, proofs } = trust.pairedHarbor(HOST.id)!;
  assert.equal(proofs, true);
  assert.equal(await h.store.verify(ME.id, token), true, "both sides hold the same token");
  assert.equal(wire.join().includes(code), false);
  assert.equal(wire.join().includes(token), false);
});

test("code pairing still works with a Harbor that has not been updated, from either side", async () => {
  const h = host();
  const strip = (msg: any) => ({ ...msg, pub: undefined });
  // An older host ignores the key it is sent.
  server = {
    hello: () => ({ t: "hello", proto: 1, server: "harbor-remote", trust: "1" }),
    receive: (msg, client) => h.receive(strip(msg), client),
  };
  const session = new trust.LanPairSession(target, ME);
  await session.open();
  assert.equal((await session.submit(h.pairing.current()!.code)).ok, true);
  const paired = trust.pairedHarbor(HOST.id)!;
  assert.equal(paired.proofs, undefined);
  assert.equal(await h.store.verify(ME.id, paired.token), true);

  // An older sender offers no key and proposes its token.
  const other = host();
  await other.receive({ t: "pair", step: "begin", id: "b", peer: ME }, 3);
  const code = other.pairing.current()!.code;
  const frame = { t: "pair", step: "code", id: "c", code, token: TOKEN, peer: ME };
  assert.equal(((await other.receive(frame, 3)) as any).adopted, true);
  assert.equal(await other.store.verify(ME.id, TOKEN), true);
});

test("once a key was agreed, the code in the clear is refused", async () => {
  const h = host();
  const { pairExchange } = await import("../src/lib/devices/key-agreement.ts");
  const own = (await pairExchange())!;
  await h.receive({ t: "pair", step: "begin", id: "b", peer: ME, pub: own.publicKey }, 3);
  const { code } = h.pairing.current()!;
  const reply = (await h.receive({ t: "pair", step: "code", id: "c", code, peer: ME }, 3)) as any;
  assert.equal(reply.code, "badCode");
  assert.equal(h.store.peers().length, 0);
});
