// @ts-expect-error Node test types are intentionally outside the browser-only tsconfig.
import assert from "node:assert/strict";
// @ts-expect-error Node test types are intentionally outside the browser-only tsconfig.
import { readFileSync } from "node:fs";
// @ts-expect-error Node test types are intentionally outside the browser-only tsconfig.
import test from "node:test";
import ts from "typescript";

// The real secret store and session helper run over an in-memory localStorage and a fake secrets.json.
const MIRROR = "harbor.stremio.session.v1";
const SESSION = JSON.stringify({ authKey: "fake-key-a", user: { _id: "fixture-a" } });
const OTHER = JSON.stringify({ authKey: "fake-key-b", user: { _id: "fixture-b" } });
const ROSTER = JSON.stringify({
  activeId: "p_main",
  profiles: [{ id: "p_main", isPrimary: true }, { id: "p_kid" }],
});

type Api = {
  loadSecrets: () => Promise<void>;
  flushSecrets: () => Promise<void>;
  getAllSecrets: () => Record<string, string>;
  writeStremioSession: (profileId: string, raw: string | null) => void;
  restoreStremioSessions: () => void;
};

function compile(file: string, require: (name: string) => unknown): Record<string, unknown> {
  const source = readFileSync(new URL(file, import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  });
  const module = { exports: {} as Record<string, unknown> };
  new Function("require", "module", "exports", outputText)(require, module, module.exports);
  return module.exports;
}

function harness({
  local = {} as Record<string, string>,
  secrets = {} as Record<string, string> | null,
} = {}) {
  const values = new Map(Object.entries(local));
  const disk = secrets == null ? null : { ...secrets };
  const g = globalThis as Record<string, unknown>;
  const original = { window: g.window, localStorage: g.localStorage };
  g.window = {
    setTimeout: (fn: () => void) => {
      fn();
      return 1;
    },
    clearTimeout: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => true,
  };
  g.localStorage = {
    get length() {
      return values.size;
    },
    key: (i: number) => [...values.keys()][i] ?? null,
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, String(value)),
    removeItem: (key: string) => void values.delete(key),
  };
  const secretStore = compile("../src/lib/secret-store.ts", (name) => {
    if (name === "@tauri-apps/api/core") {
      return {
        invoke: async (command: string, args: { content: string }) => {
          if (disk == null) throw new Error("not in Tauri");
          if (command === "secrets_read") return JSON.stringify(disk);
          if (command === "secrets_write") {
            for (const key of Object.keys(disk)) delete disk[key];
            Object.assign(disk, JSON.parse(args.content));
          }
          return null;
        },
      };
    }
    if (name === "./active-profile-id") return { profilesForSessionAdoption: () => [] };
    if (name === "./settings/secret-fields") {
      return { SETTINGS_SECRETS_PREFIX: "harbor.settings-secrets.v1" };
    }
    throw new Error(`Unexpected import: ${name}`);
  });
  const session = compile("../src/lib/stremio-session.ts", (name) => {
    if (name === "./secret-store") return secretStore;
    throw new Error(`Unexpected import: ${name}`);
  });
  return {
    api: { ...secretStore, ...session } as unknown as Api,
    values,
    disk,
    restore: () => {
      g.window = original.window;
      g.localStorage = original.localStorage;
    },
  };
}

test("a wiped WebView gets the session of a restored roster profile back from secrets.json", async () => {
  const h = harness({
    local: { "harbor.profiles.v1": ROSTER },
    secrets: { [`${MIRROR}.p_main`]: SESSION },
  });
  try {
    await h.api.loadSecrets();
    h.api.restoreStremioSessions();
    assert.equal(h.values.get("harbor.auth.p_main"), SESSION);
    assert.equal(h.values.has("harbor.auth.p_kid"), false);
  } finally {
    h.restore();
  }
});

test("signing out removes the mirror so a later wipe cannot sign the profile back in", async () => {
  const h = harness({
    local: { "harbor.profiles.v1": ROSTER, "harbor.auth.p_main": SESSION },
    secrets: { [`${MIRROR}.p_main`]: SESSION },
  });
  try {
    await h.api.loadSecrets();
    h.api.writeStremioSession("p_main", null);
    await h.api.flushSecrets();
    assert.equal(h.values.has("harbor.auth.p_main"), false);
    assert.equal(h.disk?.[`${MIRROR}.p_main`], undefined);
    h.values.clear();
    h.values.set("harbor.profiles.v1", ROSTER);
    h.api.restoreStremioSessions();
    assert.equal(h.values.has("harbor.auth.p_main"), false);
  } finally {
    h.restore();
  }
});

test("a sign-in made before secrets.json is read is mirrored once it is", async () => {
  const h = harness({ local: { "harbor.profiles.v1": ROSTER }, secrets: {} });
  try {
    h.api.writeStremioSession("p_kid", OTHER);
    await h.api.loadSecrets();
    await h.api.flushSecrets();
    assert.equal(h.values.get("harbor.auth.p_kid"), OTHER);
    assert.equal(h.disk?.[`${MIRROR}.p_kid`], OTHER);
  } finally {
    h.restore();
  }
});

test("an existing user's session already in localStorage is mirrored at boot", async () => {
  const h = harness({
    local: { "harbor.profiles.v1": ROSTER, "harbor.auth.p_main": SESSION },
    secrets: {},
  });
  try {
    await h.api.loadSecrets();
    h.api.restoreStremioSessions();
    await h.api.flushSecrets();
    assert.equal(h.disk?.[`${MIRROR}.p_main`], SESSION);
    assert.equal(h.values.get("harbor.auth.p_main"), SESSION);
  } finally {
    h.restore();
  }
});

test("a session already in localStorage is never overwritten by its mirror", async () => {
  const h = harness({
    local: { "harbor.profiles.v1": ROSTER, "harbor.auth.p_main": OTHER },
    secrets: { [`${MIRROR}.p_main`]: SESSION },
  });
  try {
    await h.api.loadSecrets();
    h.api.restoreStremioSessions();
    await h.api.flushSecrets();
    assert.equal(h.values.get("harbor.auth.p_main"), OTHER);
    assert.equal(h.disk?.[`${MIRROR}.p_main`], OTHER, "the mirror follows the working copy");
  } finally {
    h.restore();
  }
});

test("no session is restored for a profile missing from the roster", async () => {
  const h = harness({
    local: { "harbor.profiles.v1": ROSTER },
    secrets: { [`${MIRROR}.p_gone`]: SESSION, [`${MIRROR}.default`]: OTHER },
  });
  try {
    await h.api.loadSecrets();
    h.api.restoreStremioSessions();
    assert.equal(h.values.has("harbor.auth.p_gone"), false);
    assert.equal(h.values.has("harbor.auth.default"), false);
  } finally {
    h.restore();
  }
});

const MARKER_ROSTER = JSON.stringify({
  activeId: "migrated.v1",
  profiles: [{ id: "migrated.v1" }],
});

test("the legacy migration marker is never mirrored", async () => {
  const h = harness({
    local: { "harbor.profiles.v1": MARKER_ROSTER, "harbor.auth.migrated.v1": "1" },
    secrets: {},
  });
  try {
    await h.api.loadSecrets();
    h.api.restoreStremioSessions();
    h.api.writeStremioSession("migrated.v1", "1");
    await h.api.flushSecrets();
    assert.deepEqual(h.api.getAllSecrets(), {});
  } finally {
    h.restore();
  }
});

test("the legacy migration marker is never restored", async () => {
  const h = harness({
    local: { "harbor.profiles.v1": MARKER_ROSTER },
    secrets: { [`${MIRROR}.migrated.v1`]: "1" },
  });
  try {
    await h.api.loadSecrets();
    h.api.restoreStremioSessions();
    assert.equal(h.values.has("harbor.auth.migrated.v1"), false);
  } finally {
    h.restore();
  }
});

test("backups always omit Stremio and include Trakt only with service sign-ins", async () => {
  const h = harness({ local: { "harbor.profiles.v1": ROSTER, "harbor.auth.p_main": SESSION } });
  const mirror = { [`${MIRROR}.p_main`]: SESSION, "harbor.trakt.session.v1": "{}" };
  const empty = {};
  const mocks: Record<string, unknown> = {
    "@/lib/download-text": empty,
    "@/lib/profile-sync/backup-payload": { buildSyncBackup: () => ({}) },
    "@/lib/theme-storage": { loadBgImage: async () => null },
    "@/lib/custom-themes": { backupCustomThemes: async () => "[]" },
    "@/lib/font-storage": { loadAllFontData: async () => ({}) },
    "@/lib/profiles": { readAllProfilesIdentity: () => [] },
    "@/lib/active-profile-id": { activeProfileId: () => "p_main" },
    "@/lib/secret-store": {
      getAllSecrets: () => ({ ...mirror }),
      isSecretKey: (key: string) => key in mirror,
      isMusicSignInKey: () => false,
      readMusicSignIns: async () => ({}),
      STREMIO_SESSION_SECRET_PREFIX: MIRROR,
    },
    "@/lib/storage-recovery": empty,
    "@/lib/durable-store": { flushDurableStore: async () => {}, durableSnapshot: () => ({}) },
    "@/lib/settings/backup-restore": { isSettingsKey: () => false },
    "@/lib/theme-js-consent": { THEME_JS_CONSENT_KEY: "harbor.theme-js-consent.v1" },
    "@/lib/settings/secret-fields": { isSettingsSecretsKey: () => false },
    "@/lib/iptv/url-credentials": { URL_SECRET_PLACEHOLDER: "***", hasUrlSecrets: () => false },
    "@/lib/local-library": {
      localLibraryReady: async () => {},
      readLocalLibrary: () => ({}),
    },
  };
  try {
    const backup = compile("../src/lib/backup.ts", (name) => {
      assert.ok(Object.hasOwn(mocks, name), `Unexpected import: ${name}`);
      return mocks[name];
    }) as { buildBackup: (sections?: string[]) => Promise<{ data: Record<string, string> }> };
    for (const sections of [undefined, ["sessions"], ["settings"]]) {
      const { data } = await backup.buildBackup(sections);
      assert.equal(data[`${MIRROR}.p_main`], undefined);
      assert.equal(data["harbor.auth.p_main"], undefined);
      const withSignIns = !sections || sections.includes("sessions");
      assert.equal(data["harbor.trakt.session.v1"], withSignIns ? "{}" : undefined);
    }
  } finally {
    h.restore();
  }
});

test("off Tauri the session stays in localStorage alone, with no mirror key", async () => {
  const h = harness({ local: { "harbor.profiles.v1": ROSTER }, secrets: null });
  try {
    await h.api.loadSecrets();
    h.api.writeStremioSession("p_main", SESSION);
    h.api.restoreStremioSessions();
    assert.deepEqual([...h.values.keys()].sort(), ["harbor.auth.p_main", "harbor.profiles.v1"]);
  } finally {
    h.restore();
  }
});
