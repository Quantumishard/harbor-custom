import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";

const flush = async () => {
  for (let i = 0; i < 30; i += 1) await Promise.resolve();
};

/** The module with its server, native side and clock replaced. */
function load({ android = false, reply, refused = () => false } = {}) {
  const requests = [];
  const native = [];
  const users = [];
  const timers = new Map();
  let now = 1_000_000;
  let seq = 0;
  let checks = 0;
  const { outputText } = ts.transpileModule(
    readFileSync(new URL("../src/lib/discord/account-link.ts", import.meta.url), "utf8"),
    { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } },
  );
  const modules = {
    react: { useSyncExternalStore: () => null },
    "@/lib/account/identity": { fetchMe: async () => void (checks += 1) },
    "@/lib/account/client": {
      postJson: async (path, body, options) => {
        requests.push({ path: path.split("/").pop(), body, options });
        return reply(path.split("/").pop(), requests.length);
      },
    },
    "@/lib/platform": { usesAndroidMpv: () => android },
    "@/lib/theme-auth": {
      applyServerUser: (user) => users.push(user),
      currentAuthor: () => null,
      subscribeAuthor: () => () => {},
    },
    "@tauri-apps/api/core": {
      invoke: async (cmd, args) => {
        if (cmd === "discord_account_refused") return refused();
        if (args?.request?.cmd === "status")
          return refused() ? { status: "error", reason: "gateway -1" } : { status: "ready" };
        native.push(android ? args.request.token : args.token);
      },
    },
  };
  const exports = {};
  new Function(
    "exports",
    "require",
    "Date",
    "setTimeout",
    "clearTimeout",
    "setInterval",
    "clearInterval",
    outputText,
  )(
    exports,
    (name) => modules[name],
    { now: () => now },
    (fn, wait) => (timers.set(++seq, { fn, due: now + wait }), seq),
    (id) => timers.delete(id),
    () => 0,
    () => {},
  );
  const advance = async (ms) => {
    const end = now + ms;
    for (;;) {
      const next = [...timers].filter(([, t]) => t.due <= end).sort((a, b) => a[1].due - b[1].due);
      if (!next.length) break;
      const [id, timer] = next[0];
      timers.delete(id);
      now = timer.due;
      timer.fn();
      await flush();
    }
    now = end;
  };
  return { ...exports, requests, native, users, timers, advance, checks: () => checks };
}

const linked = { id: "a", username: "a", discordPresence: { name: "sam" } };
const MINUTE = 60_000;

test("a linked account turns the card on until somebody switches it off", () => {
  const { discordCardOn, discordCardChoice } = load();
  const fresh = { discordRichPresence: false, discordPresenceOff: false };
  assert.equal(discordCardOn(fresh, null), false, "nothing is shared without a link");
  assert.equal(discordCardOn(fresh, { ...linked, discordPresence: null }), false);
  assert.equal(discordCardOn(fresh, linked), true);
  assert.equal(discordCardOn(discordCardChoice(false), linked), false);
  assert.equal(discordCardOn(discordCardChoice(true), null), true, "the Discord app needs no link");
});

test("the device gets access, renews it before it ends and forgets it when stopped", async () => {
  const app = load({ reply: (_, n) => ({ accessToken: `t${n}`, expiresIn: 3600 }) });
  const stop = app.keepDiscordConnected();
  await flush();
  assert.deepEqual(app.native, ["t1"]);
  await app.advance(54 * MINUTE);
  assert.equal(app.requests.length, 1, "a token that still works is not asked for again");
  await app.advance(3 * MINUTE);
  assert.deepEqual(app.native, ["t1", "t2"]);
  stop();
  await flush();
  assert.deepEqual(app.native, ["t1", "t2", null]);
  await app.advance(180 * MINUTE);
  assert.equal(app.requests.length, 2);
  // The server learns that a device wants access, never what is being watched.
  assert.deepEqual(
    app.requests.map((r) => r.body),
    [{}, {}],
  );
  assert.ok(app.requests.every((r) => r.options.bearer === true));
});

for (const android of [false, true]) {
  test(`a refused token is replaced, less and less often (${android ? "Android" : "computer"})`, async () => {
    const app = load({
      android,
      refused: () => true,
      reply: (_, n) => ({ accessToken: `t${n}`, expiresIn: 3600 }),
    });
    const stop = app.keepDiscordConnected();
    await flush();
    await app.advance(MINUTE);
    assert.deepEqual(app.requests[1].body, { refused: true });
    assert.deepEqual(app.native, ["t1", "t2"]);
    await app.advance(59 * MINUTE);
    assert.ok(app.requests.length <= 8, `${app.requests.length} requests in an hour`);
    stop();
  });
}

test("losing the server keeps trying; an ended link is dropped", async () => {
  let error = "discord_unreachable";
  const app = load({
    reply: () => {
      throw new Error(error);
    },
  });
  app.keepDiscordConnected();
  await flush();
  await app.advance(10 * MINUTE);
  assert.ok(app.requests.length >= 3);
  assert.equal(app.checks(), 0);
  error = "relink_needed";
  await app.advance(20 * MINUTE);
  assert.equal(app.checks(), 1, "the account is read again, which shows it is not linked");
  assert.equal(app.timers.size, 0);
});

test("linking opens only Discord's own page and applies the answer", async () => {
  let url = "https://discord.com/activate?user_code=ABCD-EFGH";
  let status = "pending";
  const app = load({
    reply: (path) =>
      path === "start"
        ? { id: "r1", userCode: "ABCD-EFGH", url, expiresIn: 300, interval: 5 }
        : { status, user: linked },
  });
  const request = await app.startDiscordLink();
  assert.equal(await app.pollDiscordLink(request.id), false);
  assert.deepEqual(app.users, []);
  status = "linked";
  assert.equal(await app.pollDiscordLink(request.id), true);
  assert.deepEqual(app.users, [linked]);
  assert.deepEqual(
    app.requests.map((r) => r.body),
    [{}, { id: "r1" }, { id: "r1" }],
  );
  url = "https://discord.com.example/activate";
  await assert.rejects(app.startDiscordLink());
});
