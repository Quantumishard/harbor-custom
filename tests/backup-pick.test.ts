// @ts-expect-error Node test types are intentionally outside the browser-only tsconfig.
import assert from "node:assert/strict";
// @ts-expect-error Node test types are intentionally outside the browser-only tsconfig.
import { readFileSync } from "node:fs";
// @ts-expect-error Node test types are intentionally outside the browser-only tsconfig.
import test from "node:test";
import ts from "typescript";

type BackupModule = typeof import("../src/lib/backup");

// Execute the real backup module with the native boundaries mocked so the
// restore picker can be exercised without Tauri or real file access.
function loadBackup(overrides: Record<string, unknown>): BackupModule {
  const empty = {};
  const mocks: Record<string, unknown> = {
    "@/lib/download-text": empty,
    "@/lib/profile-sync/backup-payload": { buildSyncBackup: () => ({}) },
    "@/lib/theme-storage": empty,
    "@/lib/custom-themes": empty,
    "@/lib/font-storage": empty,
    "@/lib/profiles": { readAllProfilesIdentity: () => [] },
    "@/lib/active-profile-id": { activeProfileId: () => "local" },
    "@/lib/secret-store": empty,
    "@/lib/storage-recovery": empty,
    "@/lib/durable-store": {
      flushDurableStore: async () => "saved",
      durableSnapshot: () => ({}),
      owedDurableKeys: () => [][Symbol.iterator](),
      durableRemoveItem: (key: string) => localStorage.removeItem(key),
    },
    "@/lib/settings/backup-restore": {
      isSettingsBackupBlob: () => false,
      settingsCodeHere: () => ({}),
      isSettingsKey: () => false,
      posterServicesHere: () => ({}),
      restoreSettingsBackup: async () => {},
    },
    "@/lib/local-library": empty,
    "@/lib/theme-js-consent": { THEME_JS_CONSENT_KEY: "harbor.theme-js-consent.v1" },
    "@/lib/settings/secret-fields": { isSettingsSecretsKey: () => false },
    "@/lib/iptv/url-credentials": { URL_SECRET_PLACEHOLDER: "***", hasUrlSecrets: () => false },
    ...overrides,
  };
  const source = readFileSync(new URL("../src/lib/backup.ts", import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  });
  const module = { exports: {} };
  new Function("require", "module", "exports", outputText)(
    (name: string) => {
      assert.ok(Object.hasOwn(mocks, name), `Unexpected native boundary: ${name}`);
      return mocks[name];
    },
    module,
    module.exports,
  );
  return module.exports as BackupModule;
}

test("restore picks through the native dialog with an extension filter", async () => {
  const opened: unknown[] = [];
  const read: string[] = [];
  const picked = "/home/player/Downloads/Harbor Backup/harbor-backup-2026-10-13.harbx";
  const backup = loadBackup({
    "@tauri-apps/plugin-dialog": {
      open: async (options: unknown) => {
        opened.push(options);
        return picked;
      },
    },
    "@tauri-apps/plugin-fs": {
      readTextFile: async (path: string) => {
        read.push(path);
        return '{"format":"harbor-backup"}';
      },
    },
  });

  assert.equal(await backup.pickBackupFile(), '{"format":"harbor-backup"}');
  assert.deepEqual(opened, [
    {
      multiple: false,
      directory: false,
      filters: [{ name: "Harbor backup", extensions: ["harbx", "json"] }],
    },
  ]);
  assert.deepEqual(read, [picked]);
});

test("cancelling the native picker reads nothing", async () => {
  let reads = 0;
  const backup = loadBackup({
    "@tauri-apps/plugin-dialog": { open: async () => null },
    "@tauri-apps/plugin-fs": {
      readTextFile: async () => {
        reads++;
        return "";
      },
    },
  });

  assert.equal(await backup.pickBackupFile(), null);
  assert.equal(reads, 0);
});

test("a file that cannot be read surfaces the failure", async () => {
  const backup = loadBackup({
    "@tauri-apps/plugin-dialog": { open: async () => "/missing.harbx" },
    "@tauri-apps/plugin-fs": {
      readTextFile: async () => {
        throw new Error("ENOENT");
      },
    },
  });

  await assert.rejects(() => backup.pickBackupFile(), /ENOENT/);
});

test("a part that does not answer stops an export, but not the copy before an update", async () => {
  const silent = async () => {
    throw new Error("no answer");
  };
  const parts: Record<string, Record<string, unknown>> = {
    "@/lib/secret-store": {
      getAllSecrets: () => ({ "harbor.trakt.session.v1": "{}" }),
      isMusicSignInKey: () => false,
      readMusicSignIns: async () => ({}),
    },
    "@/lib/local-library": { localLibraryReady: async () => {}, readLocalLibrary: () => [] },
    "@/lib/custom-themes": { backupCustomThemes: async () => "[]" },
    "@/lib/font-storage": { loadAllFontData: async () => ({ f1: "a font" }) },
    "@/lib/theme-storage": { loadBgImage: async () => "a picture" },
    "@/lib/profiles": { readAllProfilesIdentity: () => [{ id: "me" }] },
  };
  const held = [
    ["@/lib/secret-store", "readMusicSignIns"],
    ["@/lib/local-library", "localLibraryReady", "harbor.library.local.v1"],
    ["@/lib/custom-themes", "backupCustomThemes", "harbor.custom-themes.v1"],
    ["@/lib/font-storage", "loadAllFontData", "fonts"],
    ["@/lib/theme-storage", "loadBgImage", "bgImages"],
  ];
  const { cleanup } = historyFixture();
  try {
    // Files added while the library could not be read: a restore would take them for all of it.
    localStorage.setItem("harbor.library.local.v1", '["a part"]');
    const inside = async (backup: BackupModule, most?: number) => {
      const { data, fonts = {}, bgImages = {} } = JSON.parse(await backup.buildSafetyCopy(most));
      const names = Object.keys(data);
      if (fonts.f1) names.push("fonts");
      if (bgImages.me) names.push("bgImages");
      return names;
    };
    const whole = loadBackup(parts);
    const all = await inside(whole);
    assert.equal(all.length, 5);
    for (const [from, read, name] of held) {
      const backup = loadBackup({ ...parts, [from]: { ...parts[from], [read]: silent } });
      await assert.rejects(() => backup.buildBackup(), /no answer/);
      const rest = all.filter((key) => key !== name);
      assert.deepEqual(await inside(backup), rest, `everything but what ${read} reads`);
    }

    // The larger the copy may be, the more is in it, and the themes stay longest.
    const { length } = await whole.buildSafetyCopy();
    const without = async (most: number) => {
      const held = await inside(whole, most);
      return all.filter((name) => !held.includes(name));
    };
    assert.deepEqual(await without(length - 1), ["fonts"]);
    assert.deepEqual(await without(length - "a font+".length), ["fonts", "bgImages"]);
    assert.deepEqual(await without(0), ["harbor.custom-themes.v1", "fonts", "bgImages"]);
  } finally {
    cleanup();
  }
});

function historyFixture(failKey?: string) {
  const storage = new Map<string, string>();
  const previous = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: {
      get length() {
        return storage.size;
      },
      key: (i: number) => [...storage.keys()][i] ?? null,
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
      removeItem: (key: string) => storage.delete(key),
    },
  });
  const backup = loadBackup({
    "@/lib/active-profile-id": { activeProfileId: () => "p_target_test" },
    "@/lib/secret-store": {
      getAllSecrets: () => ({}),
      isSecretKey: () => false,
      isMusicSignInKey: () => false,
      readMusicSignIns: async () => ({}),
      restoreMusicSignIns: async () => {},
      flushSecrets: async () => {},
    },
    "@/lib/storage-recovery": {
      setItemWithRecovery: (key: string, value: string) => {
        if (key === failKey) return false;
        storage.set(key, value);
        return true;
      },
    },
  });
  return {
    storage,
    backup,
    cleanup: () => {
      if (previous) Object.defineProperty(globalThis, "localStorage", previous);
      else Reflect.deleteProperty(globalThis, "localStorage");
    },
  };
}

function partitionedHistory(profile: string): Record<string, string> {
  const progress = `harbor.mangaread.v1.${profile}`;
  const read = `harbor.mangaread.chapters.v1.${profile}`;
  const data: Record<string, string> = { [progress]: '{"sharded":1}', [read]: '{"sharded":1}' };
  for (let i = 0; i < 32; i++) {
    data[`${progress}.bucket.${i}`] =
      i === 0
        ? JSON.stringify([{ id: "first", chapterId: "c1", updatedAt: 1 }])
        : i === 31
          ? JSON.stringify([{ id: "last", chapterId: "c2", updatedAt: 2 }])
          : "[]";
    data[`${read}.bucket.${i}`] = i === 5 ? JSON.stringify({ first: ["c1", "c2"] }) : "{}";
  }
  return data;
}

const mangaBackup = (data: Record<string, string>) => ({
  format: "harbor-backup" as const,
  version: 1 as const,
  app: "test",
  exportedAt: "",
  sections: ["manga" as const],
  data,
});

test("manga backups export portable history and restore older bucket backups to the active profile", async () => {
  const h = historyFixture();
  try {
    const source = partitionedHistory("p_source_test");
    for (const [k, v] of Object.entries(source)) h.storage.set(k, v);
    const exported = await h.backup.buildBackup(["manga"]);
    assert.equal(
      Object.keys(exported.data).some((k) => k.includes(".bucket.")),
      false,
    );
    assert.deepEqual(
      JSON.parse(exported.data["harbor.mangaread.v1.p_source_test"]).map((e: any) => e.id),
      ["last", "first"],
    );
    h.storage.clear();
    for (const [k, v] of Object.entries(partitionedHistory("p_target_test"))) h.storage.set(k, v);
    await h.backup.applyBackup(mangaBackup(source));
    assert.deepEqual(
      JSON.parse(h.storage.get("harbor.mangaread.v1.p_target_test")!).map((e: any) => e.id),
      ["last", "first"],
    );
    assert.deepEqual(JSON.parse(h.storage.get("harbor.mangaread.chapters.v1.p_target_test")!), {
      first: ["c1", "c2"],
    });
    assert.equal(
      [...h.storage.keys()].some((k) => k.includes(".bucket.") || k.includes("p_source_test")),
      false,
    );
  } finally {
    h.cleanup();
  }
});

test("incomplete bucket backup is rejected before touching destination history", async () => {
  const h = historyFixture();
  try {
    const source = partitionedHistory("p_source_test");
    delete source["harbor.mangaread.v1.p_source_test.bucket.31"];
    h.storage.set("harbor.mangaread.v1.p_target_test", '[{"id":"existing"}]');
    const before = [...h.storage];
    await assert.rejects(
      h.backup.applyBackup(mangaBackup(source)),
      /Incomplete manga history backup/,
    );
    assert.deepEqual([...h.storage], before);
  } finally {
    h.cleanup();
  }
});

test("failed history replacement preserves destination shards even during legacy full restore", async () => {
  const key = "harbor.mangaread.v1.p_target_test";
  const h = historyFixture(key);
  try {
    for (const [k, v] of Object.entries(partitionedHistory("p_target_test"))) h.storage.set(k, v);
    const before = [...h.storage].filter(([k]) => k === key || k.startsWith(key + ".bucket."));
    const incoming = mangaBackup({ "harbor.mangaread.v1.p_source_test": "[]" });
    await assert.rejects(
      h.backup.applyBackup({ ...incoming, sections: undefined }),
      /Could not restore manga history/,
    );
    assert.deepEqual(
      [...h.storage].filter(([k]) => k === key || k.startsWith(key + ".bucket.")),
      before,
    );
  } finally {
    h.cleanup();
  }
});

/** The browser storage of a PC with room for `room` characters. */
function fullStorage(room: number, held: Record<string, string>) {
  const h = historyFixture();
  for (const [key, value] of Object.entries(held)) h.storage.set(key, value);
  const signIns: string[] = [];
  const backup = loadBackup({
    "@/lib/active-profile-id": { activeProfileId: () => "p_target_test" },
    "@/lib/secret-store": {
      getAllSecrets: () => ({}),
      isSecretKey: (key: string) => key.startsWith("harbor.trakt.session"),
      secretKeyForProfile: (key: string) => key,
      setSecret: (key: string) => signIns.push(key),
      isMusicSignInKey: () => false,
      readMusicSignIns: async () => ({}),
      restoreMusicSignIns: async () => {},
      flushSecrets: async () => {},
    },
    "@/lib/storage-recovery": {
      isRebuildable: (key: string) => key.startsWith("harbor.discover.rows."),
      setItemWithRecovery: (key: string, value: string) => {
        const others = [...h.storage].filter(([k]) => k !== key);
        const used = others.reduce((sum, [k, v]) => sum + k.length + v.length, 0);
        if (used + key.length + value.length > room) return false;
        h.storage.set(key, value);
        return true;
      },
    },
  });
  return { ...h, backup, signIns };
}
const oldFullBackup = (data: Record<string, string>) => ({
  ...mangaBackup(data),
  sections: undefined,
});

test("a full backup that does not fit keeps what is there and says so", async () => {
  const mine = '["mine"]';
  const h = fullStorage(200, { "harbor.queue.v1": mine, "harbor.reminders.v1": "old" });
  try {
    await assert.rejects(
      h.backup.applyBackup(
        oldFullBackup({
          "harbor.queue.v1": "x".repeat(400),
          "harbor.reminders.v1": "new",
          "harbor.trakt.session.v1": "made-up",
        }),
      ),
      /harbor\.queue\.v1/,
    );
    assert.equal(h.storage.get("harbor.queue.v1"), mine);
    assert.equal(h.storage.get("harbor.reminders.v1"), "new", "what fits is restored");
    assert.deepEqual(h.signIns, ["harbor.trakt.session.v1"]);
  } finally {
    h.cleanup();
  }
});

test("a full backup that fits once the old entries are replaced is restored whole", async () => {
  const h = fullStorage(200, {
    "harbor.queue.v1": "x".repeat(130),
    "harbor.reminders.v1": "old",
    "harbor.voyage.v1": "gone in the backup",
  });
  try {
    await h.backup.applyBackup(
      oldFullBackup({ "harbor.queue.v1": "y".repeat(80), "harbor.reminders.v1": "z".repeat(70) }),
    );
    assert.deepEqual(Object.fromEntries(h.storage), {
      "harbor.queue.v1": "y".repeat(80),
      "harbor.reminders.v1": "z".repeat(70),
    });
  } finally {
    h.cleanup();
  }
});

test("a cache that does not fit is left out without a word", async () => {
  const h = fullStorage(100, {});
  try {
    await h.backup.applyBackup(
      oldFullBackup({ "harbor.discover.rows.v2": "x".repeat(400), "harbor.reminders.v1": "new" }),
    );
    assert.deepEqual([...h.storage], [["harbor.reminders.v1", "new"]]);
  } finally {
    h.cleanup();
  }
});

test("the launch animation's switch and hints stay on their device", async () => {
  const h = historyFixture();
  try {
    h.storage.set("harbor.launch-animation.v1", "off");
    h.storage.set("harbor.boot-hints.v1", '{"uiScale":1.5,"bigPicture":true}');
    h.storage.set("harbor.example", "kept");
    const exported = await h.backup.buildBackup(["other"]);
    assert.equal(exported.data["harbor.example"], "kept");
    assert.equal(exported.data["harbor.launch-animation.v1"], undefined);
    assert.equal(exported.data["harbor.boot-hints.v1"], undefined);
    // A full backup from a device where the switch is on carries no key for it, and an older
    // file may carry that device's hints: neither touches this device's.
    await h.backup.applyBackup({
      ...exported,
      sections: undefined,
      data: { "harbor.example": "restored", "harbor.boot-hints.v1": '{"bigPicture":false}' },
    });
    assert.equal(h.storage.get("harbor.example"), "restored");
    assert.equal(h.storage.get("harbor.launch-animation.v1"), "off");
    assert.equal(h.storage.get("harbor.boot-hints.v1"), '{"uiScale":1.5,"bigPicture":true}');
  } finally {
    h.cleanup();
  }
});
