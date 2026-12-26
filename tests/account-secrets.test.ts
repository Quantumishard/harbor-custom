import assert from "node:assert/strict";
import test from "node:test";
import { grant, home, paid, pull, secret, tick, user } from "./helpers/account-secret-device.ts";

test("fresh TV, other profiles, local sign-out, explicit sign-in and a shared profile", async (t) => {
  const { pc, tv, log } = home(t);
  pc.signIn("one-key");
  pc.people[1].shareStremioWith = null;
  pc.signIn("two-key", pc.child);
  pc.stores.trakt.setSession(grant("trakt"));
  pc.stores.mal.setSession(grant("mal"));
  pc.stores.simkl.setSession({ accessToken: "third", username: null });
  pc.stores.anilist.setSession({
    accessToken: "fourth",
    userId: 1,
    userName: "one",
    createdAt: 10,
    expiresAt: Date.now() + 100000,
  });
  assert.equal(tv.sync.useStremioSessionRestore(), "asking");
  await tick();
  await pull();
  assert.equal(tv.sync.useStremioSessionRestore(), "restored");
  assert.equal(tv.local[tv.child].authKey, "two-key");
  assert.equal(tv.people[1].shareStremioWith, null);
  for (const service in tv.stores)
    assert.deepEqual(tv.stores[service].getSession(), pc.stores[service].getSession());
  tv.signOut();
  tv.stores.mal.setSession(null);
  tv.restart();
  await pull();
  assert.ok(!tv.local[tv.main] && !tv.stores.mal.getSession());
  assert.equal(pc.local[pc.main].authKey, "one-key");
  tv.signIn("different-key");
  await pull();
  await pull();
  assert.equal(pc.local[pc.main].authKey, "one-key");
  assert.equal(log.filter((r) => r.action === "save" && r.group === secret).length, 3);
});

test("refusal heals only the same user, transport faults keep local and a second refusal removes conditionally", async (t) => {
  const { pc, tv } = home(t);
  pc.signIn("one-new");
  await tick();
  tv.local[tv.main] = { authKey: "one-old", user: user("one-old") };
  tv.state.unavailable = true;
  await pull();
  assert.equal(tv.local[tv.main].authKey, "one-old");
  tv.state.unavailable = false;
  tv.state.refused.add("one-old");
  await pull();
  assert.equal(tv.local[tv.main].authKey, "one-new");
  tv.state.refused.add("one-new");
  await pull();
  assert.equal(tv.local[tv.main], null);
});

test("server opt-out survives an offline device, re-enable here clears local sign-out", async (t) => {
  const { pc, tv, log } = home(t);
  pc.signIn("one-key");
  await tick();
  await pull();
  tv.state.status = 503;
  await pc.sync.setSecretSwitch("signIns", false);
  await tick();
  assert.equal(pc.local[pc.main].authKey, "one-key");
  const count = log.length;
  tv.state.status = 0;
  await pull();
  assert.ok(!log.slice(count).some((r) => r.action === "save"));
  assert.equal(tv.sync.useSecretSwitches().signIns, false);
  tv.signOut();
  await tv.sync.setSecretSwitch("signIns", true);
  await tick();
  await pull();
  await pull();
  assert.equal(tv.local[tv.main].authKey, "one-key");
});

test("only an enabled device with the main account can receive a late answer", async (t) => {
  const { pc, tv, log } = home(t);
  pc.signIn("one-key");
  pc.stores.simkl.setSession({ accessToken: "sim", username: null });
  tv.state.enabled = false;
  await tick();
  tv.state.enabled = true;
  tv.state.nuvio = true;
  await pull();
  assert.ok(!log.some((r) => r.session.id === "tv"));
  tv.state.nuvio = false;
  tv.privateIds.add(tv.main);
  await pull();
  assert.ok(!tv.local[tv.main]);
  tv.privateIds.clear();
  tv.state.status = 404;
  await pull();
  assert.deepEqual(tv.sync.useSecretSwitches(), { signIns: null, paid: null });
  tv.state.status = 503;
  await pull();
  assert.ok(!tv.local[tv.main]);
  tv.state.status = 0;
  tv.state.afterRead = () => {
    tv.state.account = "someone-else";
  };
  await pull();
  assert.ok(!tv.local[tv.main] && !tv.stores.simkl.getSession());
});

test("paid keys require confirmation, fill blanks, respect independent values and clear by revision", async (t) => {
  const { pc, tv, log } = home(t);
  pc.settings.rdKey = "first";
  tv.settings.rdKey = "mine";
  await tick();
  assert.ok(!log.some((r) => r.group === paid && r.action === "save"));
  pc.state.confirm = false;
  await pc.sync.setSecretSwitch("paid", true);
  assert.equal(pc.state.asked, 1);
  assert.equal(pc.sync.useSecretSwitches().paid, false);
  pc.state.confirm = true;
  await pc.sync.setSecretSwitch("paid", true);
  await tick();
  await pull();
  assert.equal(tv.settings.rdKey, "mine");
  tv.settings.rdKey = "";
  await pull();
  assert.equal(tv.settings.rdKey, "first");
  pc.change("second");
  await tick();
  await pull();
  assert.equal(tv.settings.rdKey, "second");
  tv.state.loaded = false;
  tv.settings.rdKey = "";
  await pull();
  assert.equal(pc.settings.rdKey, "second");
  tv.state.loaded = true;
  await pull();
  tv.change("");
  await tick();
  await pull();
  assert.equal(pc.settings.rdKey, "");
  pc.change("last");
  await tick();
  await pc.sync.setSecretSwitch("paid", false);
  await tick();
  assert.equal(pc.settings.rdKey, "last");
  assert.equal(pc.sync.useSecretSwitches().paid, false);
});

for (const service of ["trakt", "mal"]) {
  test(
    service + " simultaneous rotation spends one grant and a lost save survives restart",
    async (t) => {
      const { pc, tv } = home(t);
      pc.stores[service].setSession(grant(service));
      await tick();
      await pull();
      let count = 0;
      const exchange = async () => grant(service, "renewed" + ++count);
      await Promise.all([pc.renew(service, exchange), tv.renew(service, exchange)]);
      assert.equal(count, 1);
      assert.equal(pc.stores[service].getSession().accessToken, "renewed1");
      assert.equal(tv.stores[service].getSession().accessToken, "renewed1");
      pc.state.failSave = true;
      await pc.renew(service, exchange);
      assert.equal(count, 2);
      pc.restart();
      pc.state.failSave = false;
      await pull();
      await tv.renew(service, async () => {
        throw new Error("old token spent twice");
      });
      assert.equal(tv.stores[service].getSession().accessToken, "renewed2");
    },
  );
}

test("expired AniList and a private Trakt client never travel", async (t) => {
  const { pc, tv, log } = home(t);
  pc.stores.anilist.setSession({ accessToken: "old", userId: 1, expiresAt: 100 });
  pc.stores.trakt.setSession(grant("trakt"));
  pc.settings.traktClientSecret = "custom";
  await tick();
  await pull();
  assert.ok(!log.some((r) => r.group === "trackers" && r.action === "save"));
  assert.equal(tv.stores.anilist.getSession(), null);
});

test("an already signed-in PC seeds once and only into an empty account", async (t) => {
  const { pc, log } = home(t);
  pc.local[pc.main] = { authKey: "first-key", user: user("first-key") };
  await pull();
  await pull();
  const saves = log.filter((r) => r.action === "save" && r.group === secret);
  assert.equal(saves.length, 1);
  assert.equal(saves[0].body.onlyIfEmpty, true);
});

test("a switch during the first read cannot seed the next account with existing credentials", async (t) => {
  const { pc, log } = home(t);
  pc.local[pc.main] = { authKey: "one-key", user: user("one-key") };
  pc.stores.mal.setSession(grant("mal"), false);
  pc.settings.rdKey = "original";
  pc.state.afterRead = () => {
    pc.state.account = "different";
  };
  await pull();
  await pull();
  await pc.sync.setSecretSwitch("paid", true);
  await tick();
  assert.ok(!log.some((r) => r.action === "save"));
});

test("a stale device keeps independent credentials when the account clears a field", async (t) => {
  const { pc, tv } = home(t);
  pc.settings.rdKey = "same";
  await tick();
  await pc.sync.setSecretSwitch("paid", true);
  await tick();
  tv.settings.rdKey = "same";
  await pull();
  pc.change("");
  await tick();
  await pull();
  assert.equal(tv.settings.rdKey, "same");
});

for (const service of ["trakt", "mal"]) {
  test(service + " rechecks a refused grant before disconnecting", async (t) => {
    const { pc, tv } = home(t);
    pc.stores[service].setSession(grant(service));
    await tick();
    await pull();
    await tv.renew(service, async () => {
      pc.stores[service].setSession(grant(service, "signed-in-again"));
      await tick();
      return "refused";
    });
    assert.equal(tv.stores[service].getSession()?.accessToken, "signed-in-again");
  });

  test(
    service + " waits for real expiry offline, then saves the pending rotation on reconnect",
    async (t) => {
      const { pc, tv } = home(t);
      const future = Math.ceil(Date.now() / 1000) + 3600;
      const valid = service === "mal" ? { expiresAt: future * 1000 } : { createdAt: future };
      pc.stores[service].setSession({ ...grant(service), ...valid });
      await tick();
      await pull();
      pc.state.status = 503;
      await pc.renew(service, async () => {
        throw new Error("renewed early");
      });
      pc.stores[service].setSession(grant(service), false);
      await pc.renew(service, async () => grant(service, "offline"));
      pc.state.status = 0;
      await pull();
      await tv.renew(service, async () => {
        throw new Error("spent grant");
      });
      assert.equal(tv.stores[service].getSession().accessToken, "offline");
    },
  );
}

test("paid fields have a private scope and cannot enter a preferences document", async () => {
  const { PAID_FIELDS, SETTING_SCOPES } = await import("../src/lib/settings-sync/scopes.ts");
  const { parsePrefs, readFields } = await import("../src/lib/settings-sync/fields.ts");
  assert.deepEqual([...PAID_FIELDS].sort(), [
    "adKey",
    "aiGroqKey",
    "aiSearchKey",
    "auddApiKey",
    "auddKey",
    "dlKey",
    "jinaKey",
    "keenableKey",
    "pmKey",
    "rdKey",
    "songIdAiKey",
    "tbKey",
    "tvdbPin",
  ]);
  assert.equal(SETTING_SCOPES.traktClientSecret, "secret");
  assert.equal(SETTING_SCOPES.togetherCfToken, "secret");
  const fields = Object.fromEntries(
    [...PAID_FIELDS, "traktClientSecret", "togetherCfToken"].map((field) => [field, "credential"]),
  );
  assert.deepEqual(parsePrefs({ v: 1, fields })?.fields, {});
  for (const scope of ["shared", "platform"] as const)
    assert.deepEqual(readFields(fields as never, scope).fields, {});
});

test("a private profile and a linked Stremio profile never upload their own sessions", async (t) => {
  const { pc, tv, log } = home(t);
  pc.signIn("shared-hidden", pc.child);
  await tick();
  assert.ok(!log.some((r) => r.action === "save"));
  pc.people[1].shareStremioWith = null;
  pc.privateIds.add(pc.child);
  tv.privateIds.add(tv.child);
  pc.signIn("own-hidden", pc.child);
  await tick();
  assert.ok(!log.some((r) => r.action === "save"));
  pc.privateIds.clear();
  pc.signIn("independent-key", pc.child);
  await pull();
  await pull();
  assert.ok(!tv.local[tv.child]);
});

test("no account credentials are requested while the native secret store is unreadable", async (t) => {
  const { pc, tv, log } = home(t);
  tv.stop();
  Object.assign(window, { __TAURI_INTERNALS__: {} });
  try {
    pc.signIn("one-key");
    await pull();
    assert.equal(log.length, 0);
  } finally {
    Reflect.deleteProperty(window, "__TAURI_INTERNALS__");
  }
});

test("a rotation finishing after an account switch waits in the secret store for its owner", async (t) => {
  const { pc, tv, log } = home(t);
  tv.stop();
  pc.stores.mal.setSession(grant("mal"));
  await tick();
  const previous = log.length;
  await pc.renew("mal", async () => {
    pc.state.account = "elsewhere";
    return grant("mal", "spent-once");
  });
  await pull();
  assert.equal(pc.stores.mal.getSession().accessToken, "first");
  assert.ok(!log.slice(previous).some((r) => r.action === "save"));
  pc.restart();
  pc.state.account = "home";
  await pull();
  assert.equal(pc.stores.mal.getSession().accessToken, "spent-once");
});

test("an unavailable account backs off without sending paid keys or overwriting a sign-in", async (t) => {
  const { pc, tv, log, delays } = home(t);
  tv.stop();
  pc.state.status = 503;
  pc.signIn("offline-key");
  pc.change("not-enabled");
  await tick();
  await tick();
  await tick();
  assert.equal(log.length, 0);
  assert.deepEqual(delays.slice(-3), [8000, 16000, 32000]);
  assert.equal(pc.local[pc.main].authKey, "offline-key");
  pc.state.status = 0;
  await tick();
  assert.equal(log.filter((r) => r.action === "save").length, 1);
  assert.equal(log.find((r) => r.action === "save")?.group, secret);
});

test("the two account switches follow free keys and explain consent in every language", async () => {
  const { readFileSync, readdirSync } = await import("node:fs");
  for (const view of ["settings/account/sync-tab.tsx", "big-picture/bp-sync-rows.tsx"]) {
    const source = readFileSync(new URL("../src/views/" + view, import.meta.url), "utf8");
    const free = source.indexOf('t("Sync API keys")');
    const accounts = source.indexOf('t("Sync sign-ins")');
    const paid = source.indexOf('t("Sync paid API keys")');
    assert.ok(free > 0 && free < accounts && accounts < paid, view);
    assert.match(source, /sync\.signIns !== null/);
    assert.match(source, /sync\.paid !== null/);
  }
  const locales = new URL("../src/lib/i18n/locales/", import.meta.url);
  for (const lang of readdirSync(locales, { withFileTypes: true })) {
    if (!lang.isDirectory()) continue;
    const url = new URL(lang.name + "/account-sync.ts", locales);
    const { default: words } = await import(url.href);
    for (const key of [
      "Sync sign-ins",
      "Sync paid API keys",
      "sync.deviceHint",
      "sync.signInsHint",
      "sync.paidHint",
      "sync.paidWarning",
    ])
      assert.ok(words[key]?.trim(), lang.name + " " + key);
    for (const service of ["Stremio", "Trakt", "AniList", "MyAnimeList", "Simkl"])
      assert.ok(words["sync.signInsHint"].includes(service), lang.name + " " + service);
  }
});

test("changing the main profile cannot move its shared stores to another Harbor account", async (t) => {
  const { pc, tv, log } = home(t);
  tv.stop();
  pc.linkSettings();
  pc.stores.trakt.setSession(grant("trakt"));
  pc.stores.simkl.setSession({ accessToken: "first", username: null });
  pc.settings.rdKey = "original";
  await tick();
  await pc.sync.setSecretSwitch("paid", true);
  await tick();
  assert.equal(log.filter((r) => r.action === "save").length, 3);
  const before = log.length;
  pc.promoteChild();
  pc.state.account = "elsewhere";
  await pull();
  assert.ok(!log.slice(before).some((r) => r.action === "save"));
});

test("a refused Stremio revision stays out across restarts until the same user signs in again", async (t) => {
  const { pc, tv } = home(t);
  pc.signIn("one-old");
  await tick();
  await pull();
  tv.state.refused.add("one-old");
  tv.state.failRemove = true;
  await pull();
  const count = tv.state.lookups;
  tv.restart();
  await pull();
  assert.equal(tv.state.lookups, count);
  assert.ok(!tv.local[tv.main]);
  pc.signIn("two-other");
  await pull();
  await pull();
  assert.ok(!tv.local[tv.main]);
  pc.signIn("one-new");
  await pull();
  await pull();
  assert.equal(tv.local[tv.main].authKey, "one-new");
});

for (const service of ["trakt", "mal"]) {
  test(service + " refusal skips the rejected revision but accepts a new PC sign-in", async (t) => {
    const { pc, tv } = home(t);
    pc.stores[service].setSession(grant(service));
    await tick();
    await pull();
    tv.state.failRemove = true;
    await tv.renew(service, async () => "refused");
    tv.restart();
    await pull();
    assert.ok(!tv.stores[service].getSession());
    const next = grant(service, "next");
    pc.stores[service].setSession(next);
    await pull();
    await pull();
    assert.deepEqual(tv.stores[service].getSession(), next);
  });
}

test("a delayed TV setup sign-in seeds an empty account but cannot replace the PC's key", async (t) => {
  const { pc, tv, log } = home(t);
  tv.signIn("one-from-phone", tv.main, true);
  await tick();
  await pull();
  assert.equal(pc.local[pc.main].authKey, "one-from-phone");
  assert.equal(log.find((r) => r.action === "save" && r.group === secret)?.body.onlyIfEmpty, true);
  pc.signIn("one-recent");
  await pull();
  const before = log.length;
  tv.signIn("one-from-phone", tv.main, true);
  await pull();
  assert.ok(!log.slice(before).some((r) => r.group === secret && r.action === "save"));
  tv.state.refused.add("one-from-phone");
  await pull();
  assert.equal(tv.local[tv.main].authKey, "one-recent");
});
