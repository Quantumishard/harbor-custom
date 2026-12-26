// @ts-expect-error Node test types are intentionally outside the browser-only tsconfig.
import assert from "node:assert/strict";
// @ts-expect-error Node test types are intentionally outside the browser-only tsconfig.
import test from "node:test";
import "./_localstorage-stub.ts";

type Bag = Record<string, unknown>;

// A Rust secrets.json behind a fake Tauri bridge; secrets_write rejects while failuresLeft > 0 and waits on heldWrite.
let secretsFile: string | null = JSON.stringify({
  "harbor.settings-secrets.v1.shared": JSON.stringify({ rdKey: "stored-rd" }),
});
let settingsFile: string | null = null;
let failuresLeft = 0;
let heldWrite: Promise<void> | null = null;
const events = new EventTarget();
(globalThis as { window?: unknown }).window = {
  __TAURI_INTERNALS__: {
    invoke: async (cmd: string, args: { content?: string }) => {
      if (cmd === "secrets_read") return secretsFile;
      if (cmd === "secrets_write") {
        if (heldWrite) await heldWrite;
        if (failuresLeft > 0) {
          failuresLeft--;
          throw new Error("disk full");
        }
        secretsFile = args.content ?? null;
        return null;
      }
      if (cmd === "settings_write") {
        settingsFile = args.content ?? null;
        return null;
      }
      throw new Error(`unexpected command ${cmd}`);
    },
  },
  setTimeout: (fn: () => void, ms: number) => setTimeout(fn, ms),
  clearTimeout: (id: ReturnType<typeof setTimeout>) => clearTimeout(id),
  addEventListener: events.addEventListener.bind(events),
  removeEventListener: events.removeEventListener.bind(events),
  dispatchEvent: events.dispatchEvent.bind(events),
};

const secretStore = await import("../src/lib/secret-store.ts");
const profileStore = await import("../src/lib/settings/profile-store.ts");
const fields = await import("../src/lib/settings/secret-fields.ts");
const restore = await import("../src/lib/settings/backup-restore.ts");
const { importDomains } = await import("../src/lib/profile-import.ts");
const tmdb = await import("../src/lib/settings/tmdb-key.ts");
const { DEFAULT } = await import("../src/lib/settings/defaults.ts");

const SHARED_SCOPE = "harbor.settings-secrets.v1.shared";

function fileSecrets(key: string): Record<string, string> {
  const all = JSON.parse(secretsFile ?? "{}") as Record<string, string>;
  return all[key] ? (JSON.parse(all[key]) as Record<string, string>) : {};
}

function blobOf(key: string): Bag {
  return JSON.parse(localStorage.getItem(key) ?? "{}") as Bag;
}

function settingsWith(over: Bag): typeof DEFAULT {
  return { ...DEFAULT, ...over } as typeof DEFAULT;
}

async function clearStored(...keys: string[]): Promise<void> {
  profileStore.writeSettingsSecrets("default", true, Object.fromEntries(keys.map((k) => [k, ""])));
  await secretStore.flushSecrets();
}

// Every key an older build saved in the settings blob, with a distinct value each.
const OLD_KEYS = Object.fromEntries(fields.SECRET_SETTING_KEYS.map((k) => [k, `old-${k}`]));

test("the serialized blob and settings.json carry none of the provider keys", () => {
  const parsed = JSON.parse(profileStore.serializeSettings(settingsWith(OLD_KEYS))) as Bag;
  for (const key of fields.SECRET_SETTING_KEYS) assert.equal(key in parsed, false, key);
  assert.equal(parsed.posterRadius, DEFAULT.posterRadius);
});

test("an old blob loaded before secrets are ready keeps every key in the blob and in memory", () => {
  localStorage.setItem(profileStore.SHARED_KEY, JSON.stringify({ ...OLD_KEYS, posterRadius: 7 }));
  const loaded = profileStore.loadEffective("default", true);
  for (const [key, value] of Object.entries(OLD_KEYS)) assert.equal(loaded[key as never], value);
  profileStore.persistEffective(loaded, "default", true);
  for (const key of [profileStore.SHARED_KEY, profileStore.MIRROR_KEY]) {
    for (const [field, value] of Object.entries(OLD_KEYS)) assert.equal(blobOf(key)[field], value);
  }
});

test("on first load every old key moves to the store, the stored one wins, and nothing is dropped", async () => {
  await secretStore.loadSecrets();
  const loaded = profileStore.loadEffective("default", true);
  assert.equal(loaded.rdKey, "stored-rd");
  profileStore.persistEffective(loaded, "default", true);
  await secretStore.flushSecrets();
  const stored = fileSecrets(SHARED_SCOPE);
  for (const [key, value] of Object.entries(OLD_KEYS)) {
    assert.equal(stored[key], key === "rdKey" ? "stored-rd" : value, key);
  }
  for (const key of [profileStore.SHARED_KEY, profileStore.MIRROR_KEY]) {
    for (const field of fields.SECRET_SETTING_KEYS)
      assert.equal(field in blobOf(key), false, field);
    assert.equal(blobOf(key).posterRadius, 7);
  }
  const reloaded = profileStore.loadEffective("default", true);
  for (const [key, value] of Object.entries(OLD_KEYS)) {
    assert.equal(reloaded[key as never], key === "rdKey" ? "stored-rd" : value, key);
  }
  assert.equal(tmdb.getTmdbKey(), "old-tmdbKey");
});

test("an empty value persisted later never erases a stored key, an explicit clear does", async () => {
  profileStore.persistEffective(settingsWith({ tvdbKey: "" }), "default", true);
  await secretStore.flushSecrets();
  assert.equal(profileStore.loadEffective("default", true).tvdbKey, "old-tvdbKey");
  profileStore.writeSettingsSecrets("default", true, { tvdbKey: "" });
  await secretStore.flushSecrets();
  assert.equal(fileSecrets(SHARED_SCOPE).tvdbKey, undefined);
  assert.equal(profileStore.loadEffective("default", true).tvdbKey, "");
});

test("while secrets_write fails the blob keeps its keys, and the next successful write drops them", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  t.mock.method(console, "error", () => {});
  await clearStored("omdbKey");
  failuresLeft = 1;
  const settings = settingsWith({ omdbKey: "omdb-new" });
  profileStore.persistEffective(settings, "default", true);
  await secretStore.flushSecrets();
  assert.equal(secretStore.getSecretsWriteStatus().ok, false);
  const json = profileStore.persistEffective(settings, "default", true);
  assert.equal(blobOf(profileStore.MIRROR_KEY).omdbKey, "omdb-new");
  assert.equal(JSON.parse(json).omdbKey, "omdb-new", "settings.json keeps it too");

  t.mock.timers.tick(1000);
  for (let i = 0; i < 5; i++) await new Promise((r) => setImmediate(r));
  assert.equal(secretStore.getSecretsWriteStatus().ok, true);
  assert.equal(fileSecrets(SHARED_SCOPE).omdbKey, "omdb-new");
  assert.equal("omdbKey" in blobOf(profileStore.MIRROR_KEY), false);
  assert.equal(profileStore.loadEffective("default", true).omdbKey, "omdb-new");
});

test("a new key stays in the blob until its secrets_write lands", async () => {
  await clearStored("fanartKey");
  let release = () => {};
  heldWrite = new Promise<void>((r) => (release = r));
  try {
    const settings = settingsWith({ fanartKey: "fanart-new" });
    const json = profileStore.persistEffective(settings, "default", true);
    assert.equal(secretStore.secretsDurable(), false);
    assert.equal(blobOf(profileStore.SHARED_KEY).fanartKey, "fanart-new");
    assert.equal("fanartKey" in JSON.parse(json), false, "settings.json never takes the key");
  } finally {
    heldWrite = null;
    release();
  }
  await secretStore.flushSecrets();
  assert.equal(fileSecrets(SHARED_SCOPE).fanartKey, "fanart-new");
  for (const key of [profileStore.SHARED_KEY, profileStore.MIRROR_KEY]) {
    assert.equal("fanartKey" in blobOf(key), false, key);
  }
});

test("a newer settings.json without keys never replaces a browser blob that still holds them", async () => {
  await clearStored("nytKey");
  localStorage.setItem(
    profileStore.SHARED_KEY,
    JSON.stringify({ ...DEFAULT, nytKey: "browser-only", _savedAt: 1 }),
  );
  const disk = JSON.stringify({ ...DEFAULT, posterRadius: 3, _savedAt: 2 });
  const recovered = profileStore.recoverSettingsFile(disk, "default", true);
  assert.equal(recovered?.posterRadius, 3);
  assert.equal(recovered?.nytKey, "browser-only");
  assert.equal(blobOf(profileStore.SHARED_KEY).nytKey, "browser-only");
});

test("unlinked profiles keep their own keys, and forking or importing copies them", async () => {
  profileStore.persistEffective(settingsWith({ dlKey: "own-dl" }), "p_aa_aa", false);
  await secretStore.flushSecrets();
  assert.equal(fileSecrets("harbor.settings-secrets.v1.p_aa_aa").dlKey, "own-dl");
  assert.equal(profileStore.loadEffective("p_aa_aa", false).dlKey, "own-dl");
  assert.equal(profileStore.loadEffective("p_bb_bb", true).dlKey, "old-dlKey");

  profileStore.forkToProfile("p_cc_cc");
  assert.equal(profileStore.loadEffective("p_cc_cc", false).dlKey, "old-dlKey");

  await clearStored("pmKey");
  localStorage.setItem(
    profileStore.SHARED_KEY,
    JSON.stringify({ posterRadius: 9, pmKey: "blob-pm" }),
  );
  importDomains("default", "p_dd_dd", ["settings"]);
  await secretStore.flushSecrets();
  const imported = profileStore.loadEffective("p_dd_dd", false);
  assert.equal(imported.pmKey, "blob-pm");
  assert.equal(imported.rdKey, "stored-rd");
  assert.equal("pmKey" in blobOf(profileStore.profileKey("p_dd_dd")), false);
});

test("restoring an older backup moves the keys embedded in its blob into the store", async () => {
  localStorage.clear();
  localStorage.setItem(
    profileStore.PROFILES_KEY,
    JSON.stringify({ activeId: "default", profiles: [] }),
  );
  const old = JSON.stringify({ ...DEFAULT, tbKey: "backup-tb", posterRadius: 5 });
  const plan = restore.planSettingsRestore(
    { [profileStore.MIRROR_KEY]: old },
    {
      profileId: "default",
      linked: true,
    },
  );
  assert.equal(plan?.origins[profileStore.SHARED_KEY], profileStore.MIRROR_KEY);
  await restore.restoreSettingsBackup({ [profileStore.MIRROR_KEY]: old });
  await secretStore.flushSecrets();
  assert.equal(fileSecrets(SHARED_SCOPE).tbKey, "backup-tb");
  assert.equal("tbKey" in blobOf(profileStore.SHARED_KEY), false);
  assert.equal("tbKey" in blobOf(profileStore.MIRROR_KEY), false);
  assert.equal(profileStore.loadEffective("default", true).tbKey, "backup-tb");
  assert.equal("tbKey" in JSON.parse(settingsFile ?? "{}"), false, "settings.json drops the key");
});

test("a new backup restores keys from its secret scope into the active profile's scope", async () => {
  const blob = JSON.stringify({ ...DEFAULT, posterRadius: 6 });
  await restore.restoreSettingsBackup({
    [profileStore.SHARED_KEY]: blob,
    [profileStore.MIRROR_KEY]: blob,
    [SHARED_SCOPE]: JSON.stringify({ jinaKey: "backup-jina" }),
  });
  await secretStore.flushSecrets();
  assert.equal(profileStore.loadEffective("default", true).jinaKey, "backup-jina");
  assert.equal(profileStore.loadEffective("default", true).posterRadius, 6);
});

const HOOKS = {
  ...DEFAULT.webhooks,
  discordUrl: "https://discord.com/api/webhooks/1/discord-token",
  telegramUrl: "https://api.telegram.org/botTG-TOKEN/sendMessage?chat_id=42",
  desktopEnabled: true,
};

function leaksWebhookTokens(text: string | null): boolean {
  return (text ?? "").includes("discord-token") || (text ?? "").includes("TG-TOKEN");
}

test("the serialized blob carries no webhook URLs but keeps the other webhook settings", () => {
  const json = profileStore.serializeSettings(settingsWith({ webhooks: HOOKS }));
  const hooks = (JSON.parse(json) as { webhooks: Record<string, unknown> }).webhooks;
  assert.equal("discordUrl" in hooks, false);
  assert.equal("telegramUrl" in hooks, false);
  assert.equal(hooks.desktopEnabled, true);
  assert.deepEqual(hooks.sources, DEFAULT.webhooks.sources);
});

test("webhook URLs left in an old blob move into the store on load and nothing is dropped", async () => {
  localStorage.setItem(
    profileStore.profileKey("p_wl_wl"),
    JSON.stringify({ posterRadius: 5, webhooks: { ...HOOKS, notifyTv: false } }),
  );
  const loaded = profileStore.loadEffective("p_wl_wl", false);
  assert.equal(loaded.webhooks.discordUrl, HOOKS.discordUrl);
  profileStore.persistEffective(loaded, "p_wl_wl", false);
  await secretStore.flushSecrets();
  const blob = blobOf(profileStore.profileKey("p_wl_wl")) as { webhooks: Bag };
  assert.equal(leaksWebhookTokens(JSON.stringify(blob)), false);
  assert.equal(blob.webhooks.notifyTv, false);
  const scope = fileSecrets("harbor.settings-secrets.v1.p_wl_wl");
  assert.equal(scope["webhooks.discordUrl"], HOOKS.discordUrl);
  assert.equal(scope["webhooks.telegramUrl"], HOOKS.telegramUrl);
  const reloaded = profileStore.loadEffective("p_wl_wl", false);
  assert.equal(reloaded.webhooks.discordUrl, HOOKS.discordUrl);
  assert.equal(reloaded.webhooks.telegramUrl, HOOKS.telegramUrl);
  assert.equal(reloaded.webhooks.notifyTv, false);
});

test("clearing a webhook URL deletes it from the secret scope and keeps the other", async () => {
  const before = profileStore.loadEffective("p_wl_wl", false);
  const after = settingsWith({ webhooks: { ...before.webhooks, discordUrl: "" } });
  const changes = fields.changedSecrets(before, after);
  assert.deepEqual(changes, { "webhooks.discordUrl": "" });
  profileStore.writeSettingsSecrets("p_wl_wl", false, changes);
  await secretStore.flushSecrets();
  const scope = fileSecrets("harbor.settings-secrets.v1.p_wl_wl");
  assert.equal("webhooks.discordUrl" in scope, false);
  assert.equal(scope["webhooks.telegramUrl"], HOOKS.telegramUrl);
});

test("while secrets_write fails the blob keeps webhook URLs until a write succeeds", async (t) => {
  t.mock.method(console, "error", () => {});
  failuresLeft = 1;
  secretStore.setSecret("harbor.settings-secrets.v1.p_wf_wf", JSON.stringify({ rdKey: "x" }));
  await secretStore.flushSecrets();
  assert.equal(secretStore.getSecretsWriteStatus().ok, false);
  profileStore.persistEffective(settingsWith({ webhooks: HOOKS }), "p_wf_wf", false);
  assert.equal(leaksWebhookTokens(localStorage.getItem(profileStore.profileKey("p_wf_wf"))), true);
  await secretStore.flushSecrets();
  assert.equal(secretStore.getSecretsWriteStatus().ok, true);
  profileStore.persistEffective(settingsWith({ webhooks: HOOKS }), "p_wf_wf", false);
  await secretStore.flushSecrets();
  assert.equal(leaksWebhookTokens(localStorage.getItem(profileStore.profileKey("p_wf_wf"))), false);
  assert.equal(
    fileSecrets("harbor.settings-secrets.v1.p_wf_wf")["webhooks.discordUrl"],
    HOOKS.discordUrl,
  );
});
