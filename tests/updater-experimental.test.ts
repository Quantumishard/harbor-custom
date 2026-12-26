// @ts-expect-error Node test types are intentionally outside the browser-only tsconfig.
import assert from "node:assert/strict";
// @ts-expect-error Node test types are intentionally outside the browser-only tsconfig.
import { readFileSync } from "node:fs";
// @ts-expect-error Node test types are intentionally outside the browser-only tsconfig.
import test from "node:test";
import ts from "typescript";
import * as githubFormat from "../src/lib/updater/github-release-format.ts";
import * as releaseLinks from "../src/lib/updater/release-links.ts";
import * as experimental from "../src/lib/updater/experimental.ts";
import * as installerPlan from "../src/lib/updater/installer-plan.ts";
import ar from "../src/lib/i18n/locales/ar/experimental-updates.ts";
import pt from "../src/lib/i18n/locales/pt/experimental-updates.ts";
import ru from "../src/lib/i18n/locales/ru/experimental-updates.ts";

type Updater = typeof import("../src/lib/updater/use-update");
type Channels = typeof import("../src/lib/updater/channel");
type BackupModule = typeof import("../src/lib/backup");
type BetaReturn = typeof import("../src/lib/updater/beta-return");
type ExperimentalAccess = typeof import("../src/lib/updater/experimental-access");

// Execute the real store with mocked native boundaries. No network requests,
// installer launches, real storage writes, or existing subtitle-test helpers.
function load<T>(
  path: string,
  mocks: Record<string, unknown>,
  globals: Record<string, unknown>,
): T {
  const source = readFileSync(new URL(`../${path}`, import.meta.url), "utf8").replaceAll(
    "import.meta.env.DEV",
    String(globals.__DEV__ === true),
  );
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  });
  const module = { exports: {} };
  const require = (name: string) => {
    assert.ok(Object.hasOwn(mocks, name), `Unexpected native boundary: ${name}`);
    return mocks[name];
  };
  new Function("require", "module", "exports", ...Object.keys(globals), outputText)(
    require,
    module,
    module.exports,
    ...Object.values(globals),
  );
  return module.exports as T;
}

function storage() {
  const data = new Map<string, string>();
  return {
    get length() {
      return data.size;
    },
    key: (i: number) => [...data.keys()][i] ?? null,
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => {
      data.set(k, v);
    },
    removeItem: (k: string) => {
      data.delete(k);
    },
  };
}

function manifest() {
  return {
    channel: "experimental",
    version: "0.9.123",
    experimentalVersion: "0.0.1",
    buildId: "abc1234",
    notes: "Test fixes",
    platforms: {
      "windows-x86_64": {
        url: "https://example.test/0.9.123/Harbor.exe",
        signature: "signed-test-artifact",
      },
      "darwin-aarch64": {
        url: "https://example.test/0.9.123/Harbor.app.tar.gz",
        signature: "signed-mac-artifact",
      },
    },
    installer: {
      "windows-x86_64": {
        url: "https://example.test/0.9.123/Harbor-installer.exe",
        signature: "signed-test-installer",
        payloadVersion: 9123,
        size: 2048,
        recoveryProtocol: 1,
      },
    },
    returnToBeta: [
      {
        channel: "beta",
        version: "0.9.122",
        platformKey: "windows-x86_64",
        dataCompatible: true,
        recoveryProtocol: 1,
        payloadVersion: 9122,
        size: 1024,
        url: "https://example.test/updates/Harbor_0.9.122_x64-installer.exe",
        signature: "beta-signature",
      },
    ],
  };
}

const RELEASES = "https://github.com/HarborCommunity/Harbor/releases/download";

// The latest.json scripts/updater-manifest.mjs writes for one release.
function latestManifest(platform = "windows-x86_64", version = "0.9.123", tag = `v${version}`) {
  const shipyard = `${RELEASES}/${tag}/harbor-shipyard-${tag}-windows.exe`;
  const platforms: Record<string, { url: string; signature: string }> = {
    "windows-x86_64": { url: shipyard, signature: "shipyard-signature" },
    "darwin-aarch64": {
      url: `${RELEASES}/${tag}/Harbor_${version}_macos-apple-silicon-aarch64.app.tar.gz`,
      signature: "mac-signature",
    },
    "linux-x86_64": {
      url: `${RELEASES}/${tag}/Harbor_${version}_amd64.AppImage`,
      signature: "appimage-signature",
    },
  };
  return {
    version,
    notes: "Test fixes",
    pub_date: "2026-12-01T00:00:00Z",
    platforms: { [platform]: platforms[platform] ?? platforms["windows-x86_64"] },
    installer: {
      "windows-x86_64": {
        url: shipyard,
        signature: "shipyard-signature",
        size: 2048,
        payloadVersion: installerPlan.payloadVersionFor(version),
      },
    },
  };
}

test("standalone recovery discovers exact installed approval without account access", async () => {
  const h = harness({ version: "0.9.123" });
  h.config.access = "unavailable";
  const paths: (string | undefined)[] = [];
  const context = await h.betaReturn.discoverBetaReturnContext(
    "0.9.123",
    "windows-x86_64",
    async (path) => {
      paths.push(path);
      return manifest();
    },
  );
  assert.equal(context?.version, "0.9.123");
  assert.equal(context?.targets[0].version, "0.9.122");
  assert.equal(paths.length, 2);
  assert.equal(paths[1], `experimental/0.9.123/${manifest().buildId}/manifest.json`);
});

test("standalone recovery rejects unrelated, missing and unapproved releases", async () => {
  for (const raw of [
    null,
    { ...manifest(), version: "0.9.124" },
    { ...manifest(), returnToBeta: [] },
    { ...manifest(), withdrawn: true },
  ]) {
    const h = harness();
    assert.equal(
      await h.betaReturn.discoverBetaReturnContext("0.9.123", "windows-x86_64", async () => raw),
      null,
    );
    assert.equal(h.betaReturn.readBetaReturnContext("0.9.123"), null);
  }
});

test("standalone recovery requires matching immutable approval", async () => {
  const h = harness();
  assert.equal(
    await h.betaReturn.discoverBetaReturnContext("0.9.123", "windows-x86_64", async (path) =>
      path ? null : manifest(),
    ),
    null,
  );
  assert.equal(h.betaReturn.readBetaReturnContext("0.9.123"), null);
});

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: Error) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}

function harness(
  options: {
    beta?: boolean;
    managed?: boolean;
    platform?: string;
    version?: string;
    dev?: boolean;
    contextReview?: boolean;
  } = {},
) {
  const localStorage = storage();
  localStorage.setItem("harbor.settings", JSON.stringify({ betaUpdates: !!options.beta }));
  const calls = {
    headers: [] as unknown[],
    fetchHeaders: [] as unknown[],
    fetchUrls: [] as string[],
    nativeFetchUrls: [] as string[],
    download: 0,
    install: 0,
    close: 0,
    stage: 0,
    launch: 0,
    relaunch: 0,
    manual: 0,
    manualUrls: [] as string[],
    backup: 0,
  };
  const config = {
    access: "allowed" as "allowed" | "denied" | "unavailable",
    writable: true,
    raw: manifest() as unknown,
    status: 200,
    nativeRaw: null as unknown,
    nativeMissing: false,
    nativeWait: null as Promise<void> | null,
    downloadWait: null as Promise<void> | null,
    installPreparation: null as (() => void) | null,
    signatureFailure: false,
    backupFailure: false,
    launchFailure: false,
    probeMissing: false,
    checkFailure: false,
    checkRejection: null as string | null,
    latest: null as ReturnType<typeof latestManifest> | null,
  };
  const recovery = {
    setItemWithRecovery: (key: string, value: string) => {
      if (!config.writable) return false;
      localStorage.setItem(key, value);
      return true;
    },
  };
  const channel = load<Channels>(
    "src/lib/updater/channel.ts",
    { "@/lib/storage-recovery": recovery },
    { localStorage },
  );
  const betaReturn = load<BetaReturn>(
    "src/lib/updater/beta-return.ts",
    {
      "./experimental": experimental,
      "./channel": channel,
    },
    { localStorage },
  );
  const handle = {
    version: "0.9.123",
    body: "Test fixes",
    get rawJson() {
      return config.nativeRaw ?? config.raw;
    },
    async close() {
      calls.close++;
    },
    async download() {
      calls.download++;
      if (config.downloadWait) await config.downloadWait;
      if (config.signatureFailure) throw new Error("Signature verification failed");
    },
    async install() {
      calls.install++;
    },
  };
  const handoff = {
    async probeHandoff() {
      if (config.probeMissing) return null;
      return {
        supported: !options.platform || options.platform.startsWith("windows"),
        managed: options.managed !== false,
        payloadVersion: 9121,
        installDir: "test",
        platformKey: options.platform ?? "windows-x86_64",
      };
    },
    async readHandoffPlan() {
      return null;
    },
    async stageHandoff() {
      calls.stage++;
      if (config.downloadWait) await config.downloadWait;
      if (config.signatureFailure) throw new Error("Signature verification failed");
    },
    async launchHandoff() {
      calls.launch++;
      if (config.launchFailure) throw new Error("Launch failed");
    },
  };
  const latestRelease = load<typeof import("../src/lib/updater/latest-release")>(
    "src/lib/updater/latest-release.ts",
    {
      "./github-release-format": githubFormat,
      "./installer-plan": installerPlan,
      "./release-links": releaseLinks,
    },
    {},
  );
  const updater = load<Updater>(
    "src/lib/updater/use-update.ts",
    {
      "@/lib/context-review": { isContextReview: () => options.contextReview === true },
      react: { useSyncExternalStore: (_subscribe: unknown, snapshot: () => unknown) => snapshot() },
      "@tauri-apps/plugin-updater": {
        async check(init: unknown) {
          calls.headers.push(init);
          if (config.nativeWait) await config.nativeWait;
          if (config.checkFailure) throw new Error("latest.json unavailable");
          // The plugin's invoke rejects with the Rust error's message as a plain string.
          if (config.checkRejection != null) throw config.checkRejection;
          if (config.nativeMissing) return null;
          const release = config.latest ?? latestManifest(options.platform ?? "windows-x86_64");
          return { ...handle, version: release.version, body: release.notes, rawJson: release };
        },
      },
      "@tauri-apps/plugin-http": {
        async fetch(url: string) {
          calls.nativeFetchUrls.push(url);
          if (config.nativeWait) await config.nativeWait;
          return {
            ok: config.status >= 200 && config.status < 300,
            status: config.status,
            async json() {
              return config.raw;
            },
          };
        },
      },
      "@/lib/safe-fetch": {
        async safeFetch(url: string, init: { headers?: unknown } = {}) {
          calls.fetchUrls.push(url);
          calls.fetchHeaders.push(init.headers);
          if (config.nativeWait) await config.nativeWait;
          return {
            ok: config.status >= 200 && config.status < 300,
            status: config.status,
            async json() {
              return config.raw;
            },
          };
        },
      },
      "@/lib/config/endpoints": { HARBOR_API_BASE: "https://example.test" },
      "@/lib/i18n": { t: (s: string) => s },
      "./latest-release": latestRelease,
      "./release-links": releaseLinks,
      "./channel": channel,
      "./experimental": experimental,
      "./experimental-access": {
        currentExperimentalAccess: () => config.access === "allowed",
        subscribeExperimentalAccess: () => () => {},
        verifyExperimentalAccess: async () => config.access,
      },
      "./beta-return": betaReturn,
      "./handoff": handoff,
      "@/lib/backup": { buildSafetyCopy: async () => '{"format":"harbor-backup"}' },
      "@tauri-apps/api/app": {
        async getVersion() {
          return options.version ?? "0.9.121";
        },
      },
      "@tauri-apps/api/core": {
        async invoke(command: string, args?: { content: string }) {
          if (command === "handoff_save_backup") {
            assert.equal(args?.content, '{"format":"harbor-backup"}');
            calls.backup++;
            if (config.backupFailure) throw new Error("Backup failed");
          }
          config.installPreparation?.();
        },
      },
      "@tauri-apps/plugin-process": {
        async relaunch() {
          calls.relaunch++;
        },
      },
      "@/lib/window": {
        openUrl(url: string) {
          calls.manual++;
          calls.manualUrls.push(url);
        },
      },
    },
    {
      __DEV__: options.dev,
      __APP_VERSION__: "1.0.1",
      localStorage,
      window: {
        __TAURI_INTERNALS__: {},
        location: { search: "" },
        addEventListener() {},
        setInterval() {},
      },
      navigator: { userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)" },
      fetch: async (url: string, init: { headers?: unknown }) => {
        calls.fetchUrls.push(url);
        calls.fetchHeaders.push(init.headers);
        if (url.includes("/experimental/")) throw new TypeError("CORS blocked immutable history");
        if (config.nativeWait) await config.nativeWait;
        return {
          ok: config.status >= 200 && config.status < 300,
          status: config.status,
          async json() {
            return config.raw;
          },
        };
      },
      AbortSignal: {}, // Older supported WebViews have no AbortSignal.timeout.
      setTimeout: (fn: () => void, ms: number) => {
        if (ms === 600) fn();
        return 0;
      },
    },
  );
  return { updater, channel, betaReturn, localStorage, recovery, config, calls, latestRelease };
}

test("development builds leave installed-release update and recovery state untouched", async () => {
  for (const channel of ["stable", "beta", "experimental"] as const) {
    const h = harness({ dev: true, beta: channel === "beta" });
    if (channel === "experimental") h.updater.setExperimentalUpdates(true);
    const pending = JSON.stringify({ version: "999.0.0", channel });
    h.localStorage.setItem("harbor.update.pending", pending);
    h.updater.startUpdateWatcher();
    await h.updater.checkForUpdate(true);
    await h.updater.prepareBetaReturn("0.9.122");
    await h.updater.downloadUpdate();
    await h.updater.installUpdate();
    await new Promise((resolve) => setImmediate(resolve));
    assert.deepEqual(h.calls.headers, []);
    assert.deepEqual(h.calls.fetchUrls, []);
    assert.deepEqual(h.calls.nativeFetchUrls, []);
    assert.equal(
      h.calls.download + h.calls.install + h.calls.stage + h.calls.launch + h.calls.relaunch,
      0,
    );
    assert.equal(h.updater.useUpdate().status, "idle");
    assert.equal(h.localStorage.getItem("harbor.update.pending"), pending);
  }
});

test("account requests use native-aware transport and retry with the refreshed token", async () => {
  let token = "old-test-token";
  const calls: unknown[] = [];
  const controller = new AbortController();
  const mocks = {
    "@/lib/theme-auth": {
      authToken: () => token,
      captureSessionScope: () => () => true,
      refreshToken: async () => {
        token = "new-test-token";
        return true;
      },
    },
    "@/lib/config/endpoints": { HARBOR_API_BASE: "https://example.test" },
    "@/lib/safe-fetch": {
      safeFetch: async (url: string, options: { headers: unknown; signal: unknown }) => {
        calls.push({
          url,
          ...options,
          headers: Object.fromEntries(new Headers(options.headers as HeadersInit)),
        });
        return {
          status: calls.length === 1 ? 401 : 200,
          ok: calls.length > 1,
          json: async () => ({ user: { badges: [{ name: "tester" }] } }),
        };
      },
    },
  };
  const client = load<typeof import("../src/lib/account/client")>(
    "src/lib/account/client.ts",
    {
      ...mocks,
      "./authenticated-fetch": load("src/lib/account/authenticated-fetch.ts", mocks, {}),
    },
    {},
  );
  await client.getJson("/identity/api/me", { bearer: true, signal: controller.signal });
  assert.deepEqual(
    calls,
    ["old-test-token", "new-test-token"].map((value) => ({
      url: "https://example.test/themes/api/identity/api/me",
      headers: { authorization: `Bearer ${value}` },
      signal: controller.signal,
    })),
  );
});

test("verification distinguishes rejected sessions from network failures without trusting cached badges", async () => {
  for (const status of [401, 403, 500, undefined]) {
    const access = load<ExperimentalAccess>(
      "src/lib/updater/experimental-access.ts",
      {
        react: {},
        "@/lib/account/client": {
          getJson: async () => {
            throw Object.assign(new Error("test"), { status });
          },
        },
        "@/lib/theme-auth": {
          currentAuthor: () => ({ badges: [{ name: "dev" }] }),
          applyServerUser() {},
          subscribeAuthor() {},
        },
      },
      {},
    );
    assert.equal(
      await access.verifyExperimentalAccess(),
      status === 401 || status === 403 ? "denied" : "unavailable",
    );
  }
});

test("isolated context review never starts normal or experimental update requests", async () => {
  const h = harness({ contextReview: true });
  h.updater.startUpdateWatcher();
  await h.updater.checkForUpdate(true);
  h.updater.setExperimentalUpdates(true);
  await h.updater.checkForUpdate(true);
  assert.deepEqual(h.calls.headers, []);
  assert.deepEqual(h.calls.fetchUrls, []);
  assert.deepEqual(h.calls.nativeFetchUrls, []);
  assert.equal(h.calls.download, 0);
  assert.equal(h.calls.install, 0);
});

test("experimental access recognizes only the approved Harbor account badges", () => {
  let author: { badges?: Array<{ name: string }> } | null = null;
  const access = load<ExperimentalAccess>(
    "src/lib/updater/experimental-access.ts",
    {
      react: { useSyncExternalStore: (_subscribe: unknown, snapshot: () => unknown) => snapshot() },
      "@/lib/account/client": { getJson: async () => ({ user: author }) },
      "@/lib/theme-auth": {
        applyServerUser() {},
        currentAuthor: () => author,
        subscribeAuthor: () => () => {},
      },
    },
    {},
  );

  for (const name of ["tester", "moderator", "admin", "dev", " Dev "]) {
    assert.equal(access.hasExperimentalAccess({ badges: [{ name }] } as never), true);
  }
  for (const name of ["beta", "contri", "developer", "hod", "verified", ""]) {
    assert.equal(access.hasExperimentalAccess({ badges: [{ name }] } as never), false);
  }
  assert.equal(access.hasExperimentalAccess(null), false);
  assert.equal(access.currentExperimentalAccess(), false);
  author = { badges: [{ name: "tester" }] };
  assert.equal(access.currentExperimentalAccess(), true);
});

test("experimental enrollment, checks, and installation fail closed without badge access", async () => {
  const h = harness();
  h.config.access = "denied";
  assert.equal(h.updater.setExperimentalUpdates(true), false);
  assert.equal(h.channel.selectedUpdateChannel(), "stable");

  h.config.access = "allowed";
  assert.equal(h.updater.setExperimentalUpdates(true), true);
  h.config.access = "unavailable";
  await h.updater.checkForUpdate(true);
  assert.equal(h.updater.useUpdate().status, "error");
  // Public recovery discovery is allowed; Experimental installation remains gated.
  assert.equal(h.calls.fetchUrls.length, 1);
  assert.equal(h.calls.stage, 0);
  assert.equal(h.channel.selectedUpdateChannel(), "experimental");

  h.config.access = "allowed";
  await h.updater.checkForUpdate(true);
  await h.updater.downloadUpdate();
  h.config.access = "denied";
  await h.updater.installUpdate();
  assert.equal(h.calls.launch, 0);
  assert.equal(h.channel.selectedUpdateChannel(), "stable");
  assert.equal(h.updater.useUpdate().channel, "stable");
});

test("every build checks the single GitHub latest.json without channel headers", async () => {
  for (const beta of [false, true]) {
    const h = harness({ beta });
    await h.updater.checkForUpdate();
    assert.deepEqual(h.calls.headers, [{ timeout: 15_000 }]);
    assert.equal(h.updater.useUpdate().version, "0.9.123");
    assert.equal(h.updater.useUpdate().panelOpen, true);
    assert.deepEqual(h.calls.fetchUrls, []);
  }
});

test("development simulation shows the real prompt and cannot install", async () => {
  const h = harness({ dev: true });
  await h.updater.simulateUpdate();
  assert.equal(h.updater.useUpdate().version, "1.0.2");
  assert.equal(h.updater.useUpdate().panelOpen, true);
  await h.updater.downloadUpdate();
  await h.updater.installUpdate();
  await h.updater.openManualDownload();
  assert.equal(
    h.calls.download + h.calls.install + h.calls.stage + h.calls.launch + h.calls.manual,
    0,
  );
  const production = harness();
  await production.updater.simulateUpdate();
  assert.equal(production.updater.useUpdate().status, "idle");
});

test("consent is durable, restores the previous normal channel, and fails closed on storage failure", () => {
  const h = harness({ beta: true });
  assert.equal(h.channel.selectedUpdateChannel(), "beta");
  assert.ok(h.updater.setExperimentalUpdates(true));
  h.localStorage.setItem("harbor.settings", '{"betaUpdates":false}');
  assert.equal(h.channel.selectedUpdateChannel(), "experimental");
  assert.ok(h.updater.setExperimentalUpdates(false));
  assert.equal(h.channel.selectedUpdateChannel(), "beta");
  h.config.writable = false;
  assert.equal(h.updater.setExperimentalUpdates(true), false);
  assert.equal(h.channel.selectedUpdateChannel(), "beta");
  for (const value of [
    "not-json",
    "{}",
    '{"channel":"preview","normal":"beta"}',
    '{"channel":"stable","normal":"beta"}',
  ]) {
    assert.equal(h.channel.parseChannelPreference(value), null);
  }
});

test("an empty feed reports up to date without another request", async () => {
  const h = harness();
  h.config.nativeMissing = true;
  await h.updater.checkForUpdate(true);
  assert.equal(h.updater.useUpdate().status, "uptodate");
  assert.equal(h.calls.headers.length, 1);
  assert.equal(h.calls.fetchHeaders.length, 0);
});

test("background checks keep a verified download ready until install or channel change", async () => {
  const h = harness();
  h.updater.setExperimentalUpdates(true);
  await h.updater.checkForUpdate();
  await h.updater.downloadUpdate();
  await h.updater.checkForUpdate();
  assert.equal(h.updater.useUpdate().status, "downloaded");
  assert.equal(h.calls.headers.length, 0);
  await h.updater.installUpdate();
  assert.equal(h.calls.launch, 1);
});

test("experimental rejects stable fallback, empty feed, missing platforms and malformed metadata", async () => {
  const invalid: unknown[] = [
    null,
    { version: "0.9.123", platforms: manifest().platforms },
    { ...manifest(), channel: "beta" },
    { ...manifest(), buildId: "" },
    { ...manifest(), experimentalVersion: "0.0.0" },
    { ...manifest(), experimentalVersion: "1.0.0" },
    { ...manifest(), version: "0.9.123-exp.2" },
    { ...manifest(), platforms: {} },
    { ...manifest(), installer: [] },
    { ...manifest(), url: "https://example.test/other.exe" },
  ];
  for (const raw of invalid) {
    const h = harness();
    h.updater.setExperimentalUpdates(true);
    h.config.raw = raw;
    await h.updater.checkForUpdate(true);
    await h.updater.downloadUpdate();
    await h.updater.installUpdate();
    assert.equal(h.updater.useUpdate().status, "unavailable");
    assert.equal(h.calls.headers.length, 0);
    assert.equal(h.calls.install + h.calls.launch + h.calls.download + h.calls.stage, 0);
  }
  for (const status of [204, 404, 503]) {
    const h = harness();
    h.updater.setExperimentalUpdates(true);
    h.config.status = status;
    await h.updater.checkForUpdate();
    assert.equal(h.updater.useUpdate().status, "unavailable");
  }
});

test("manifest validation uses exact architecture, HTTPS, signatures and unchanged installer version formula", () => {
  const valid = manifest();
  assert.ok(experimental.parseExperimentalRelease(valid, "darwin-aarch64"));
  assert.equal(
    experimental.parseExperimentalRelease({ ...valid, withdrawn: true }, "windows-x86_64"),
    null,
  );
  for (const platform of ["darwin-x86_64", "linux-x86_64", "android-aarch64"]) {
    assert.equal(experimental.parseExperimentalRelease(valid, platform), null);
  }
  for (const url of [
    "http://example.test/file.exe",
    "https://user:secret@example.test/file.exe",
    "https://example.test/file.exe#fragment",
    "not-a-url",
  ]) {
    const bad = manifest();
    bad.platforms["windows-x86_64"].url = url;
    assert.equal(experimental.parseExperimentalRelease(bad, "windows-x86_64"), null);
  }
  const unsigned = manifest();
  unsigned.platforms["windows-x86_64"].signature = " ";
  assert.equal(experimental.parseExperimentalRelease(unsigned, "windows-x86_64"), null);
  const wrongPayload = manifest();
  wrongPayload.installer["windows-x86_64"].payloadVersion++;
  assert.equal(experimental.parseExperimentalRelease(wrongPayload, "windows-x86_64"), null);
  assert.equal(experimental.experimentalPayloadVersion("0.9.123"), 9123);
  assert.equal(experimental.experimentalPayloadVersion("0.999.1"), 999001);
  assert.equal(experimental.experimentalChannelVersion("0.0.1"), 1);
  for (const version of ["0.1000.1", "0.9.1000", "0.09.123", "0.9.123-beta", "0.9.123.1"]) {
    assert.equal(experimental.experimentalPayloadVersion(version), null);
  }
});

test("legacy NSIS Windows bootstraps through only the verified recoverable installer", async () => {
  const h = harness({ managed: false });
  h.updater.setExperimentalUpdates(true);
  await h.updater.checkForUpdate(true);
  assert.ok(h.updater.useUpdate().handoff?.verifiable);
  assert.deepEqual(h.calls.headers, []);
  assert.deepEqual(h.calls.fetchHeaders, [undefined, undefined]);
  assert.ok(h.calls.fetchUrls[0].endsWith("/updates/latest-experimental.json"));
  await h.updater.downloadUpdate();
  await h.updater.installUpdate();
  assert.equal(h.calls.stage, 1);
  assert.equal(h.calls.backup, 1);
  assert.equal(h.calls.launch, 1);
  assert.equal(h.calls.download + h.calls.install, 0);
});

test("unsupported platforms and missing return approval cannot install experimental", async () => {
  const mac = harness({ platform: "darwin-aarch64", managed: false });
  mac.updater.setExperimentalUpdates(true);
  await mac.updater.checkForUpdate(true);
  assert.equal(mac.updater.useUpdate().status, "unavailable");
  await mac.updater.downloadUpdate();
  await mac.updater.installUpdate();
  assert.equal(mac.calls.install + mac.calls.launch, 0);

  const h = harness();
  h.updater.setExperimentalUpdates(true);
  h.config.raw = { ...manifest(), returnToBeta: [] };
  await h.updater.checkForUpdate();
  assert.equal(h.updater.useUpdate().status, "unavailable");
  assert.equal(h.calls.install + h.calls.launch, 0);
});

test("managed Windows uses only its verified installer, never the legacy NSIS fallback", async () => {
  const h = harness({ managed: true });
  h.updater.setExperimentalUpdates(true);
  await h.updater.checkForUpdate();
  assert.ok(h.updater.useUpdate().handoff?.verifiable);
  assert.equal(h.calls.headers.length, 0);
  await h.updater.downloadUpdate();
  await h.updater.installUpdate();
  assert.equal(h.calls.stage, 1);
  assert.equal(h.calls.launch, 1);
  assert.equal(h.calls.install, 0);
  const missing = harness({ managed: true });
  missing.updater.setExperimentalUpdates(true);
  missing.config.raw = { ...manifest(), installer: {} };
  await missing.updater.checkForUpdate();
  assert.equal(missing.updater.useUpdate().status, "unavailable");
  assert.equal(missing.calls.headers.length, 0);
});

test("signature rejection and unsupported paths never permit an experimental install bypass", async () => {
  for (const managed of [true]) {
    const h = harness({ managed });
    h.updater.setExperimentalUpdates(true);
    await h.updater.checkForUpdate();
    h.config.signatureFailure = true;
    await h.updater.downloadUpdate();
    assert.equal(h.updater.useUpdate().status, "error");
    await h.updater.installUpdate();
    await h.updater.openManualDownload();
    await h.updater.openHandoffDownload();
    assert.equal(h.calls.install + h.calls.launch + h.calls.manual, 0);
  }
});

test("same or older experimental builds are not offered as downgrades", async () => {
  for (const version of ["0.9.123", "0.9.124"]) {
    const h = harness({ version });
    h.updater.setExperimentalUpdates(true);
    await h.updater.checkForUpdate();
    assert.equal(h.updater.useUpdate().status, "uptodate");
    assert.equal(h.calls.headers.length, 0);
  }
});

test("manual downloads open GitHub without guessing another platform's asset", async () => {
  for (const platform of ["darwin-x86_64", "darwin-aarch64", "windows-aarch64", "linux-x86_64"]) {
    const h = harness({ platform });
    await h.updater.openManualDownload();
    assert.deepEqual(h.calls.manualUrls, ["https://github.com/HarborCommunity/Harbor/releases"]);
    assert.equal(h.calls.download + h.calls.install + h.calls.launch, 0);
  }
});

test("switching channels invalidates a late experimental manifest check", async () => {
  const h = harness();
  h.updater.setExperimentalUpdates(true);
  const wait = deferred<void>();
  h.config.nativeWait = wait.promise;
  const check = h.updater.checkForUpdate();
  while (!h.calls.fetchUrls.length) await Promise.resolve();
  assert.ok(h.updater.setExperimentalUpdates(false));
  wait.resolve();
  await check;
  assert.equal(h.updater.useUpdate().status, "idle");
  assert.equal(h.updater.useUpdate().channel, "stable");
  assert.equal(h.calls.launch, 0);
});

test("channel changes are blocked during verification; external changes invalidate download completion", async () => {
  for (const managed of [true]) {
    const h = harness({ managed });
    if (managed) h.updater.setExperimentalUpdates(true);
    await h.updater.checkForUpdate();
    const wait = deferred<void>();
    h.config.downloadWait = wait.promise;
    const download = h.updater.downloadUpdate();
    while (h.calls.stage + h.calls.download === 0) await Promise.resolve();
    assert.equal(h.updater.setExperimentalUpdates(false), false);
    assert.equal(h.channel.selectedUpdateChannel(), managed ? "experimental" : "stable");
    h.channel.writeUpdateChannel(managed ? "stable" : "beta");
    wait.resolve();
    await download;
    await h.updater.installUpdate();
    assert.equal(h.updater.useUpdate().status, "idle");
    assert.equal(h.calls.install + h.calls.launch, 0);
  }
});

test("switching after download or during native preparation prevents stale installation", async () => {
  const h = harness();
  h.updater.setExperimentalUpdates(true);
  await h.updater.checkForUpdate();
  await h.updater.downloadUpdate();
  h.config.installPreparation = () => {
    h.channel.writeUpdateChannel("stable");
  };
  await h.updater.installUpdate();
  assert.equal(h.calls.install + h.calls.launch, 0);
  assert.equal(h.updater.useUpdate().status, "error");
  assert.equal(h.localStorage.getItem("harbor.update.pending"), null);
  h.updater.setExperimentalUpdates(true);
  await h.updater.checkForUpdate();
  await h.updater.downloadUpdate();
  h.updater.setExperimentalUpdates(false);
  await h.updater.installUpdate();
  assert.equal(h.calls.install, 0);
});

test("explicit return verifies the exact approved target, backs up, and does not change channels before restart", async () => {
  const h = harness({ version: "0.9.123" });
  h.updater.setExperimentalUpdates(true);
  h.betaReturn.saveBetaReturnContext(
    "0.9.123",
    "0.0.1",
    "abc1234",
    "windows-x86_64",
    manifest().returnToBeta,
  );
  await h.updater.prepareBetaReturn("0.9.122");
  assert.equal(h.updater.useUpdate().intent, "return-beta");
  assert.equal(h.updater.useUpdate().handoff?.version, "0.9.122");
  assert.deepEqual(h.calls.fetchUrls, []);
  assert.deepEqual(h.calls.nativeFetchUrls, [
    "https://example.test/updates/experimental/0.9.123/abc1234/manifest.json",
  ]);
  await h.updater.downloadUpdate();
  await h.updater.installUpdate();
  assert.equal(h.calls.stage, 1);
  assert.equal(h.calls.backup, 1);
  assert.equal(h.calls.launch, 1);
  assert.equal(h.channel.selectedUpdateChannel(), "experimental");
  assert.equal(JSON.parse(h.localStorage.getItem("harbor.update.pending")!).intent, "return-beta");
});

test("failed approval, signature, backup or launch never silently switches to beta", async () => {
  for (const failure of ["approval", "signature", "backup", "launch"]) {
    const h = harness({ version: "0.9.123" });
    h.updater.setExperimentalUpdates(true);
    h.betaReturn.saveBetaReturnContext(
      "0.9.123",
      "0.0.1",
      "abc1234",
      "windows-x86_64",
      manifest().returnToBeta,
    );
    if (failure === "approval") h.config.raw = { ...manifest(), returnToBeta: [] };
    h.config.signatureFailure = failure === "signature";
    h.config.backupFailure = failure === "backup";
    h.config.launchFailure = failure === "launch";
    await h.updater.prepareBetaReturn("0.9.122");
    await h.updater.downloadUpdate();
    await h.updater.installUpdate();
    assert.equal(h.updater.useUpdate().status, "error");
    assert.equal(h.channel.selectedUpdateChannel(), "experimental");
    assert.equal(h.calls.launch, failure === "launch" ? 1 : 0);
  }
});

test("return preferences update all profile mirrors only at the exact beta version and can undo a failed launch", () => {
  const h = harness({ version: "0.9.123" });
  h.updater.setExperimentalUpdates(true);
  h.localStorage.setItem("harbor.settings.shared", '{"betaUpdates":false,"volume":73}');
  h.localStorage.setItem("harbor.settings.profile1", '{"betaUpdates":false,"volume":55}');
  h.localStorage.setItem(
    "harbor.update.pending",
    '{"intent":"return-beta","version":"0.9.122","recoverable":true}',
  );
  h.betaReturn.completeBetaReturnPreferences("0.9.123");
  assert.equal(h.channel.selectedUpdateChannel(), "experimental");
  assert.equal(h.betaReturn.returnedToExactVersion("0.9.123", "0.9.122"), false);
  h.betaReturn.completeBetaReturnPreferences("0.9.122");
  assert.equal(h.channel.selectedUpdateChannel(), "beta");
  assert.deepEqual(JSON.parse(h.localStorage.getItem("harbor.settings.shared")!), {
    betaUpdates: true,
    volume: 73,
  });
  h.localStorage.setItem("harbor.settings.shared", '{"betaUpdates":true,"volume":80}');
  h.betaReturn.completeBetaReturnPreferences("0.9.123");
  assert.equal(h.channel.selectedUpdateChannel(), "experimental");
  assert.deepEqual(JSON.parse(h.localStorage.getItem("harbor.settings.shared")!), {
    betaUpdates: false,
    volume: 80,
  });
});

test("return parsing rejects untested, wrong-channel, duplicate, unsigned and newer targets", () => {
  const h = harness();
  const target = manifest().returnToBeta[0];
  for (const patch of [
    { channel: "stable" },
    { dataCompatible: false },
    { recoveryProtocol: 0 },
    { signature: "" },
    { version: "0.9.124", payloadVersion: 9124 },
    { url: "http://example.test/file.exe" },
    { payloadVersion: 9000 },
  ])
    assert.deepEqual(
      h.betaReturn.parseBetaReturnTargets([{ ...target, ...patch }], "0.9.123", "windows-x86_64"),
      [],
    );
  assert.deepEqual(
    h.betaReturn.parseBetaReturnTargets([target, target], "0.9.123", "windows-x86_64"),
    [],
  );
  assert.deepEqual(h.betaReturn.parseBetaReturnTargets([target], "0.9.123", "darwin-aarch64"), []);
});

test("startup never reports a failed downgrade as success just because experimental is newer", async () => {
  const h = harness({ version: "0.9.123" });
  h.updater.setExperimentalUpdates(true);
  h.localStorage.setItem(
    "harbor.update.pending",
    JSON.stringify({
      intent: "return-beta",
      handoff: true,
      recoverable: true,
      version: "0.9.122",
      payloadVersion: 9122,
    }),
  );
  h.updater.startUpdateWatcher();
  for (let i = 0; i < 30 && h.updater.useUpdate().status !== "error"; i++) await Promise.resolve();
  assert.equal(h.updater.useUpdate().status, "error");
  assert.equal(h.updater.useUpdate().installFailed, true);
  // The retired experimental channel falls back to stable, never silently to beta.
  assert.equal(h.channel.selectedUpdateChannel(), "stable");
  assert.equal(h.calls.headers.length, 0);
});

test("backups neither enroll another device nor erase this device's channel or staged state", async () => {
  const h = harness();
  h.updater.setExperimentalUpdates(true);
  h.localStorage.setItem("harbor.update.pending", "local-pending");
  const empty = {};
  const backup = load<BackupModule>(
    "src/lib/backup.ts",
    {
      "@/lib/download-text": empty,
      "@/lib/profile-sync/backup-payload": { buildSyncBackup: () => ({}) },
      "@/lib/theme-storage": empty,
      "@/lib/custom-themes": { backupCustomThemes: async () => "[]" },
      "@/lib/font-storage": { loadAllFontData: async () => ({}) },
      "@/lib/profiles": { readAllProfilesIdentity: () => [] },
      "@/lib/active-profile-id": { activeProfileId: () => "local" },
      "@/lib/secret-store": {
        getAllSecrets: () => ({}),
        isSecretKey: () => false,
        isMusicSignInKey: () => false,
        readMusicSignIns: async () => ({}),
        restoreMusicSignIns: async () => {},
        flushSecrets: async () => {},
      },
      "@/lib/storage-recovery": h.recovery,
      "@/lib/durable-store": {
        flushDurableStore: async () => "saved",
        durableSnapshot: () => ({}),
        owedDurableKeys: () => [][Symbol.iterator](),
        durableRemoveItem: (key: string) => h.localStorage.removeItem(key),
      },
      "@/lib/settings/backup-restore": {
        isSettingsBackupBlob: () => false,
        settingsCodeHere: () => ({}),
        isSettingsKey: () => false,
        posterServicesHere: () => ({}),
        restoreSettingsBackup: async () => {},
      },
      "@/lib/theme-js-consent": { THEME_JS_CONSENT_KEY: "harbor.theme-js-consent.v1" },
      "@/lib/settings/secret-fields": { isSettingsSecretsKey: () => false },
      "@/lib/iptv/url-credentials": { URL_SECRET_PLACEHOLDER: "***", hasUrlSecrets: () => false },
      "@/lib/local-library": {
        localLibraryReady: async () => {},
        readLocalLibrary: () => ({}),
        restoreLocalLibrary() {},
      },
    },
    { localStorage: h.localStorage },
  );
  const exported = await backup.buildBackup();
  assert.ok(!Object.keys(exported.data).some((key) => key.startsWith("harbor.update.")));
  const imported = {
    ...exported,
    sections: undefined,
    data: {
      "harbor.example": "value",
      "harbor.update.pending": "foreign-pending",
      [h.channel.UPDATE_CHANNEL_KEY]: '{"channel":"stable","normal":"stable"}',
    },
  };
  const parsed = backup.parseBackup(JSON.stringify(imported));
  assert.ok(parsed.ok);
  if (parsed.ok) assert.deepEqual(parsed.backup.data, { "harbor.example": "value" });
  await backup.applyBackup(imported);
  assert.equal(h.channel.selectedUpdateChannel(), "experimental");
  assert.equal(h.localStorage.getItem("harbor.update.pending"), "local-pending");
});

test("experimental copy has matching translation keys and interpolation tokens", () => {
  for (const translated of [pt, ru])
    assert.deepEqual(Object.keys(translated).sort(), Object.keys(ar).sort());
  for (const translated of [ar, pt, ru]) {
    for (const [key, value] of Object.entries(translated)) {
      assert.deepEqual(value.match(/\{\w+\}/g)?.sort() ?? [], key.match(/\{\w+\}/g)?.sort() ?? []);
    }
  }
});

test("the updates page offers no channel or experimental controls that need the retired API", () => {
  const source = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
  const updates = source("src/views/settings/updates-panel.tsx");
  const navigation = source("src/views/settings/nav.tsx");
  assert.ok(!updates.includes("BetaChannelRow"));
  assert.ok(!updates.includes("ExperimentalBuildsSection"));
  assert.doesNotMatch(navigation, /label:\s*"Experimental builds"/);
  assert.doesNotMatch(navigation, /label:\s*"Get beta updates"/);
});

test("a failed latest.json check reports an error instead of claiming up to date", async () => {
  const h = harness();
  h.config.checkFailure = true;
  await h.updater.checkForUpdate(true);
  assert.equal(h.updater.useUpdate().status, "error");
});

test("a newest release without latest.json reads as up to date", async () => {
  const h = harness();
  h.config.checkRejection = "Could not fetch a valid release JSON from the remote";
  await h.updater.checkForUpdate(true);
  assert.equal(h.updater.useUpdate().status, "uptodate");
  assert.equal(h.updater.useUpdate().error, null);
});

test("a newest release without a build for this platform reads as up to date", async () => {
  for (const [platform, targets] of [
    ["darwin-x86_64", '["darwin-x86_64-app", "darwin-x86_64"]'],
    ["darwin-x86_64", '["darwin-x86_64"]'],
    ["linux-x86_64", '["linux-x86_64-appimage", "linux-x86_64"]'],
  ]) {
    const h = harness({ platform, managed: false });
    h.config.checkRejection = `None of the fallback platforms \`${targets}\` were found in the response \`platforms\` object`;
    await h.updater.checkForUpdate(true);
    assert.equal(h.updater.useUpdate().status, "uptodate", targets);
    assert.equal(h.updater.useUpdate().error, null, targets);
  }
});

test("a network failure during the latest.json check still reports an error", async () => {
  const h = harness();
  h.config.checkRejection =
    "error sending request for url (https://github.com/HarborCommunity/Harbor/releases/latest/download/latest.json)";
  await h.updater.checkForUpdate(true);
  assert.equal(h.updater.useUpdate().status, "error");
});

test("other errors that mention platforms are still reported", async () => {
  for (const message of [
    "missing field `platforms` at line 1 column 42",
    "the platform `darwin-x86_64` was not found in the response `platforms` object",
    'update failed: None of the fallback platforms `["darwin-x86_64"]` were found in the response `platforms` object',
  ]) {
    const h = harness({ platform: "darwin-x86_64" });
    h.config.checkRejection = message;
    await h.updater.checkForUpdate(true);
    assert.equal(h.updater.useUpdate().status, "error", message);
  }
});

test("managed Windows installs stage the signed Shipyard installer from latest.json", async () => {
  const h = harness({ managed: true });
  await h.updater.checkForUpdate();
  const handoff = h.updater.useUpdate().handoff;
  assert.equal(handoff?.url, `${RELEASES}/v0.9.123/harbor-shipyard-v0.9.123-windows.exe`);
  assert.equal(handoff?.signature, "shipyard-signature");
  assert.equal(handoff?.payloadVersion, 9123);
  assert.equal(handoff?.size, 2048);
  await h.updater.downloadUpdate();
  await h.updater.installUpdate();
  assert.equal(h.calls.stage, 1);
  assert.equal(h.calls.launch, 1);
  assert.equal(h.calls.download + h.calls.install, 0);
});

test("the Shipyard block is refused when it is unsigned, off GitHub or for another version", () => {
  const { readLatestRelease } = harness().latestRelease;
  const probe = {
    supported: true,
    managed: true,
    payloadVersion: 9121,
    installDir: "test",
    platformKey: "windows-x86_64",
  };
  const valid = latestManifest();
  assert.ok(readLatestRelease(valid, "0.9.123", null, probe).handoff);
  for (const patch of [
    { signature: " " },
    { url: "https://example.test/harbor-shipyard.exe" },
    { payloadVersion: 9124 },
  ]) {
    const manifest = latestManifest();
    Object.assign(manifest.installer["windows-x86_64"], patch);
    assert.equal(readLatestRelease(manifest, "0.9.123", null, probe).handoff, null);
  }
  assert.equal(
    readLatestRelease(valid, "0.9.123", null, { ...probe, payloadVersion: 9123 }).handoff,
    null,
  );
  assert.equal(
    readLatestRelease(valid, "0.9.123", null, { ...probe, managed: false }).handoff,
    null,
  );
});

test("unmanaged Windows opens the installer download instead of installing the Shipyard exe in place", async () => {
  const h = harness({ managed: false });
  await h.updater.checkForUpdate();
  assert.equal(h.updater.useUpdate().handoff, null);
  await h.updater.downloadUpdate();
  assert.equal(h.calls.download + h.calls.install, 0);
  assert.deepEqual(h.calls.manualUrls, [
    `${RELEASES}/v0.9.123/harbor-shipyard-v0.9.123-windows.exe`,
  ]);
});

test("macOS and the Linux AppImage install the Tauri update in place", async () => {
  for (const platform of ["darwin-aarch64", "linux-x86_64"]) {
    const h = harness({ platform, managed: false });
    await h.updater.checkForUpdate();
    assert.equal(h.updater.useUpdate().handoff, null);
    await h.updater.downloadUpdate();
    await h.updater.installUpdate();
    assert.equal(h.calls.download, 1, platform);
    assert.equal(h.calls.install, 1, platform);
    assert.equal(h.calls.relaunch, 1, platform);
    assert.deepEqual(h.calls.manualUrls, [], platform);
  }
});

test("the release channel follows the tag of the release latest.json points at", async () => {
  const h = harness();
  h.config.latest = latestManifest("windows-x86_64", "1.0.5", "v1.0.5-beta");
  await h.updater.checkForUpdate();
  assert.equal(h.updater.useUpdate().channel, "beta");
  const stable = harness();
  stable.config.latest = latestManifest("windows-x86_64", "1.0.5", "v1.0.5");
  await stable.updater.checkForUpdate();
  assert.equal(stable.updater.useUpdate().channel, "stable");
});

test("a saved experimental channel falls back to the normal feed at startup", async () => {
  const h = harness();
  h.updater.setExperimentalUpdates(true);
  h.updater.startUpdateWatcher();
  for (let i = 0; i < 30 && h.updater.useUpdate().status !== "available"; i++)
    await Promise.resolve();
  assert.equal(h.channel.selectedUpdateChannel(), "stable");
  assert.equal(h.updater.useUpdate().version, "0.9.123");
  assert.deepEqual(h.calls.fetchUrls, []);
});

test("the GitHub installer signature is fetched only when staging", async () => {
  const requests: string[] = [];
  let staged: Record<string, unknown> | null = null;
  const handoff = load<typeof import("../src/lib/updater/handoff")>(
    "src/lib/updater/handoff.ts",
    {
      "@tauri-apps/api/core": {
        Channel: class {
          onmessage: unknown = null;
        },
        invoke: async (_command: string, args: Record<string, unknown>) => {
          staged = args;
        },
      },
      "@/lib/config/endpoints": { HARBOR_API_BASE: "https://example.test" },
      "@/lib/safe-fetch": {
        safeFetch: async (url: string) => {
          requests.push(url);
          return { ok: true, status: 200, text: async () => "test-signature" };
        },
      },
      "./github-releases": { githubInstallerFor: async () => null },
      "./release-links": releaseLinks,
      "./installer-plan": { payloadVersionFor: () => 1 },
    },
    {},
  );

  await handoff.stageHandoff(
    {
      version: "1.0.1",
      notes: null,
      url: "https://example.test/Harbor.exe",
      signature: "",
      signatureUrl: "https://example.test/Harbor.exe.sig",
      size: 10,
      payloadVersion: 1000001,
      verifiable: true,
    },
    () => {},
  );

  assert.deepEqual(requests, ["https://example.test/Harbor.exe.sig"]);
  assert.equal(staged?.signature, "test-signature");
});
