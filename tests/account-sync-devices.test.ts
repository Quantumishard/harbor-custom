import assert from "node:assert/strict";
import { fork, type ChildProcess } from "node:child_process";
import { fileURLToPath } from "node:url";
import { after, afterEach, before, test } from "node:test";
import { startSyncServer } from "./account-sync-server.mjs";

type Device = { run: (code: string) => Promise<any>; sync: () => Promise<any>; kill: () => void };
let server: Awaited<ReturnType<typeof startSyncServer>>;
const children = new Set<ChildProcess>();

before(async () => {
  server = await startSyncServer();
});
// Each device takes some 200 MB, so none outlives its test.
afterEach(() => {
  for (const child of children) child.kill();
  children.clear();
});
after(() => server.close());

async function device(
  platform: string,
  id: string,
  name = "Sam",
  storage = "",
  speed = 1,
): Promise<Device> {
  const child = fork(
    fileURLToPath(new URL("./account-sync-device.ts", import.meta.url)),
    [server.url, platform, id.padEnd(32, "0"), name],
    {
      env: { ...process.env, HARBOR_TEST_STORAGE: storage, HARBOR_TEST_SPEED: String(speed) },
      execArgv: [
        "--import",
        "./scripts/node-test-environment.mjs",
        "--experimental-loader",
        "./scripts/node-test-loader.mjs",
        "--no-warnings",
      ],
    },
  );
  children.add(child);
  const waiting = new Map<number, { resolve: (v: any) => void; reject: (e: Error) => void }>();
  let seq = 0;
  await new Promise<void>((resolve, reject) => {
    child.once("exit", (code) => reject(new Error(`device ${id} exited with ${code}`)));
    child.on("message", (msg: any) => {
      if (msg.ready) return resolve();
      const call = waiting.get(msg.id);
      waiting.delete(msg.id);
      if (msg.error) call?.reject(new Error(msg.error));
      else call?.resolve(msg.value);
    });
  });
  const run = (code: string) =>
    new Promise<any>((resolve, reject) => {
      seq += 1;
      waiting.set(seq, { resolve, reject });
      child.send({ id: seq, code });
    });
  return {
    run,
    sync: async () => {
      const out = await run("sync()");
      assert.equal(out.ok, true, JSON.stringify(out));
      return out;
    },
    kill: () => child.kill(),
  };
}

async function household(account: string, ...platforms: string[]): Promise<Device[]> {
  const devices = await Promise.all(platforms.map((p, i) => device(p, `${account}${i}`)));
  for (const d of devices) await d.run(`signIn(${JSON.stringify(account)})`);
  return devices;
}

test("shared settings reach every platform and platform settings stay on theirs", async () => {
  const [pc, laptop, phone, tv] = await household("a", "desktop", "desktop", "phone", "tv");
  await pc.run(
    `set({ hideSpoilers: true, uiScale: 1.25, rdKey: "SECRETKEY123", audioDevice: "speakers" })`,
  );
  await tv.run(`set({ uiScale: 2 })`);
  for (const d of [pc, tv, phone, laptop]) await d.sync();
  const pick =
    "({ s: settings.hideSpoilers, u: settings.uiScale, k: settings.rdKey, a: settings.audioDevice })";
  assert.deepEqual(await laptop.run(pick), { s: true, u: 1.25, k: "", a: "" });
  assert.deepEqual(await phone.run(pick), { s: true, u: 1, k: "", a: "" });
  assert.deepEqual(await tv.run(pick), { s: true, u: 2, k: "", a: "" });
  assert.ok(!server.requests.some((r: any) => r.body.includes("SECRETKEY123")));
});

test("lookup keys reach every device and stay out of the plain copies", async () => {
  const [pc, laptop, tv] = await household("keys", "desktop", "desktop", "tv");
  await pc.run(`edit({ tmdbKey: "tmdb-1", omdbKey: "omdb-1" })`);
  await tv.run(`edit({ fanartKey: "fanart-1" })`);
  const devices = [pc, laptop, tv];
  for (const d of [...devices, ...devices]) await d.sync();
  const pick = "[settings.tmdbKey, settings.omdbKey, settings.fanartKey]";
  for (const d of devices) {
    assert.deepEqual(await d.run(pick), ["tmdb-1", "omdb-1", "fanart-1"]);
    const plain = JSON.parse(await d.run("stored()")).filter(
      ([key]: [string]) => !key.startsWith("harbor.sync-base-keys.v1."),
    );
    assert.doesNotMatch(JSON.stringify(plain), /tmdb-1|omdb-1|fanart-1/);
    const backup = await d.run("backup.buildSyncBackup()");
    assert.doesNotMatch(JSON.stringify(backup), /tmdb-1|omdb-1|fanart-1/);
  }
  const before = server.requests.filter((r: any) => r.path.endsWith("/push")).length;
  for (const d of devices) await d.sync();
  assert.equal(server.requests.filter((r: any) => r.path.endsWith("/push")).length, before);
});

test("only a key the user removed is removed elsewhere, not one a device failed to load", async () => {
  const [pc, laptop] = await household("lost", "desktop", "desktop");
  await pc.run(`edit({ tmdbKey: "tmdb-2", omdbKey: "omdb-2" })`);
  for (const d of [pc, laptop, pc]) await d.sync();
  await laptop.run(`set({ tmdbKey: "", hideSpoilers: true })`);
  for (const d of [laptop, pc, laptop]) await d.sync();
  assert.equal(await pc.run("settings.tmdbKey"), "tmdb-2");
  assert.equal(await laptop.run("settings.tmdbKey"), "tmdb-2");
  await laptop.run(`edit({ omdbKey: "" })`);
  for (const d of [laptop, pc, laptop]) await d.sync();
  for (const d of [pc, laptop]) {
    assert.deepEqual(await d.run("[settings.tmdbKey, settings.omdbKey]"), ["tmdb-2", ""]);
  }
});

test("a device joining with its own keys adds them and never loses them to a blank", async () => {
  const [pc, laptop] = await household("join", "desktop", "desktop");
  await pc.run(`edit({ tmdbKey: "tmdb-3", omdbKey: "omdb-3" })`);
  await pc.sync();
  await pc.run(`edit({ omdbKey: "" })`);
  await pc.sync();
  await laptop.run(`edit({ omdbKey: "own", wyzieApiKey: "wyzie" })`);
  for (const d of [laptop, pc, laptop]) await d.sync();
  for (const d of [pc, laptop]) {
    assert.deepEqual(await d.run("[settings.tmdbKey, settings.omdbKey, settings.wyzieApiKey]"), [
      "tmdb-3",
      "own",
      "wyzie",
    ]);
  }
});

test("switching key sync off takes the keys off the account and leaves them on the devices", async () => {
  const [pc, laptop] = await household("off", "desktop", "desktop");
  await pc.run(`edit({ tmdbKey: "tmdb-4" })`);
  for (const d of [pc, laptop, pc]) await d.sync();
  await laptop.run(`edit({ syncApiKeys: false })`);
  for (const d of [laptop, pc, laptop, pc]) await d.sync();
  for (const d of [pc, laptop]) {
    assert.deepEqual(await d.run("[settings.tmdbKey, settings.syncApiKeys]"), ["tmdb-4", false]);
  }
  const last = server.requests
    .filter((r: any) => r.user === "off" && r.path.endsWith("/push"))
    .flatMap((r: any) => JSON.parse(r.body).writes)
    .filter((w: any) => w.key.endsWith(":prefs.shared"))
    .at(-1);
  assert.equal(last.value.fields.syncApiKeys, false);
  assert.ok(!("tmdbKey" in last.value.fields));
  await pc.run(`edit({ tmdbKey: "tmdb-5" })`);
  for (const d of [pc, laptop]) await d.sync();
  assert.ok(!server.requests.some((r: any) => r.body.includes("tmdb-5")));
});

test("a device that joins with key sync off never sends its keys", async () => {
  const [pc, laptop] = await household("private", "desktop", "desktop");
  await pc.sync();
  await laptop.run(`edit({ tmdbKey: "tmdb-6", syncApiKeys: false })`);
  for (const d of [laptop, pc, laptop]) await d.sync();
  assert.ok(!server.requests.some((r: any) => r.body.includes("tmdb-6")));
  assert.equal(await laptop.run("settings.tmdbKey"), "tmdb-6");
});

test("the keys of a profile with a Harbor account of its own stay out of the main one", async () => {
  const [pc, laptop] = await household("house", "desktop", "desktop");
  const lee = "roster.profiles.find((p) => p.name === 'Lee').id";
  const write = (patch: string) => `layout.writeSettingsFor(${lee}, ${patch})`;
  const read = `layout.readSettingsFor(${lee})`;
  await pc.run(
    `roster.profiles.push({ ...roster.profiles[0], id: "p_lee", name: "Lee", isPrimary: false, settingsLinked: false }); saveRoster()`,
  );
  await pc.run(write(`{ tmdbKey: "lee-1", hideSpoilers: true }`));
  await pc.run(`edit({ tmdbKey: "house-1" })`);
  for (const d of [pc, laptop, pc]) await d.sync();
  assert.equal(await laptop.run(`${read}.tmdbKey`), "lee-1");

  await pc.run(`signIn("lee", "p_lee")`);
  await pc.run(write(`{ tmdbKey: "lee-2", omdbKey: "lee-3", uiScale: 1.2 }`));
  for (const d of [pc, laptop, pc, laptop]) await d.sync();
  const sent = server.requests.filter((r: any) => r.user === "house" && r.path.endsWith("/push"));
  assert.ok(!sent.some((r: any) => /lee-2|lee-3/.test(r.body)));
  const last = sent
    .flatMap((r: any) => JSON.parse(r.body).writes)
    .filter((w: any) => w.value?.fields?.hideSpoilers === true)
    .at(-1);
  assert.ok(!("tmdbKey" in last.value.fields), "what was sent before is taken back");
  assert.deepEqual(await pc.run(`[${read}.tmdbKey, ${read}.omdbKey]`), ["lee-2", "lee-3"]);
  assert.equal(await laptop.run(`${read}.tmdbKey`), "lee-1");

  // A device where Lee is not signed in cannot bring its keys back in, nor start a tug of war.
  await laptop.run(write(`{ syncApiKeys: true }`));
  for (const d of [laptop, pc, laptop, pc]) await d.sync();
  assert.equal(await pc.run(`${read}.tmdbKey`), "lee-2");
  const quiet = server.requests.filter((r: any) => r.path.endsWith("/push")).length;
  for (const d of [laptop, pc, laptop, pc]) await d.sync();
  assert.equal(server.requests.filter((r: any) => r.path.endsWith("/push")).length, quiet);
  assert.deepEqual(await laptop.run("[settings.tmdbKey, settings.syncApiKeys]"), ["house-1", true]);
});

test("two devices changing different settings at once both keep their change", async () => {
  const [pc, laptop] = await household("b", "desktop", "desktop");
  await pc.sync();
  await laptop.sync();
  await pc.run("set({ uiScale: 1.5 })");
  await laptop.run("set({ posterRadius: 3 })");
  await pc.sync();
  await laptop.sync();
  await pc.sync();
  for (const d of [pc, laptop]) {
    assert.deepEqual(await d.run("[settings.uiScale, settings.posterRadius]"), [1.5, 3]);
  }
});

test("joining an account keeps this device's old settings to restore", async () => {
  const [pc, laptop] = await household("c", "desktop", "desktop");
  await pc.run("set({ uiScale: 1.5 })");
  await laptop.run("set({ uiScale: 0.8 })");
  await pc.sync();
  await laptop.sync();
  await laptop.sync();
  assert.equal(await laptop.run("settings.uiScale"), 1.5);
  const kept = await laptop.run("parked.allParked().filter((p) => p.section === 'prefs.desktop')");
  assert.equal(kept[0].value.fields.uiScale, 0.8);
});

test("the same person's profile is recognised instead of duplicated", async () => {
  const [pc, phone] = await household("d", "desktop", "phone");
  await pc.run(
    `roster.profiles.push({ ...roster.profiles[0], id: "p_pc_kid", name: "Robin", isPrimary: false }); saveRoster()`,
  );
  await phone.run(
    `roster.profiles[0].name = "Guest 12"; roster.profiles.push({ ...roster.profiles[0], id: "p_ph_kid", name: "robin ", isPrimary: false }); saveRoster()`,
  );
  await pc.sync();
  await phone.sync();
  await pc.sync();
  assert.deepEqual(await phone.run("roster.profiles.map((p) => [p.id, p.name])"), [
    [await phone.run("profileId"), "Sam"],
    ["p_ph_kid", "Robin"],
  ]);
  assert.equal(await pc.run("roster.profiles.length"), 2);
  await pc.run(`watched.recordWatchedBy("tt1", "p_pc_kid")`);
  await pc.sync();
  await phone.sync();
  assert.equal(await phone.run(`watched.readWatchedByMap().tt1.p`), "p_ph_kid");
});

/** Two computers with Robin, who has settings of their own with a key in them. `left` names what is kept under their id. */
async function withRobin(account: string) {
  const [pc, laptop] = await household(account, "desktop", "desktop");
  await pc.run(
    `roster.profiles.push({ ...roster.profiles[0], id: "p_robin", name: "Robin", isPrimary: false, settingsLinked: false });
    saveRoster();
    localStorage.setItem("harbor.settings.p_robin", "{}");
    localStorage.setItem("harbor.settings-secrets.v1.p_robin", '{"tmdbKey":"robins-key"}')`,
  );
  for (const d of [pc, laptop, pc]) await d.sync();
  const syncId: string = await pc.run(
    `JSON.parse(localStorage.getItem("harbor.sync.idmap")).p_robin`,
  );
  const names = async (d: Device): Promise<string[]> =>
    JSON.parse(await d.run("stored()")).map(([name]: [string]) => name);
  for (const d of [pc, laptop]) {
    await d.run(`parked.park("${syncId}:home", { rows: ["a row"] }, 1)`);
    const kept = (await names(d)).filter((name) => name.includes(syncId));
    for (const kind of ["sync.base.", "sync-base-keys.v1.", "sync.parked."])
      assert.ok(
        kept.some((name) => name.startsWith(`harbor.${kind}`)),
        kind,
      );
  }
  return {
    pc,
    laptop,
    names,
    left: async (d: Device) => (await names(d)).filter((name) => name.includes(syncId)),
  };
}

test("a removed profile leaves no copy of its keys, also where others hear of it", async () => {
  const { pc, laptop, names, left } = await withRobin("robin");
  await pc.run(`removeProfile("p_robin")`);
  assert.deepEqual(await left(pc), []);
  for (const d of [pc, laptop, pc]) await d.sync();
  assert.equal(await laptop.run("roster.profiles.length"), 1);
  for (const d of [pc, laptop]) {
    assert.deepEqual(await left(d), []);
    const bases = (await names(d)).filter((name) => name.startsWith("harbor.sync.base."));
    assert.ok(bases.length > 0, "what belongs to who stays is still there");
  }
});

for (const [answer, status] of [
  ["taken", "ok"],
  ["refused", 413],
] as const)
  test(`a profile removed while its settings are on their way leaves no copy of its keys, ${answer}`, async () => {
    const { pc, left } = await withRobin(`robin-${answer}`);
    const sent = await pc.run(
      `(async () => {
      localStorage.setItem("harbor.settings-secrets.v1.p_robin", '{"tmdbKey":"robins-next-key"}');
      engine.queueChangedSections();
      net.state = ${JSON.stringify(status)};
      const push = engine.runPush();
      removeProfile("p_robin");
      return push;
    })()`,
    );
    assert.equal(sent.ok, status === "ok", JSON.stringify(sent));
    if (sent.ok) assert.ok(server.requests.some((r: any) => r.body.includes("robins-next-key")));
    else assert.equal(sent.reason, "server");
    assert.deepEqual(await left(pc), []);
  });

test("lists, pins and reading progress merge, and deleting stays deleted", async () => {
  const [pc, phone] = await household("e", "desktop", "phone");
  await pc.run(`lists.createList("PC list")`);
  await phone.run(`lists.createList("Phone list")`);
  await pc.run(`pins.pinCatalog({ id: "x", source: "catalog", name: "X", params: {} })`);
  await pc.run(`manga.recordMangaChaptersRead(profileId, "m1", ["c1", "c2"])`);
  await phone.run(`manga.recordMangaChaptersRead(profileId, "m1", ["c3"])`);
  for (const d of [pc, phone, pc]) await d.sync();
  const names = "lists.readLists().map((l) => l.name).sort()";
  for (const d of [pc, phone]) {
    assert.deepEqual(await d.run(names), ["PC list", "Phone list"]);
    assert.deepEqual(await d.run(`manga.listReadMangaChapters(profileId, "m1").sort()`), [
      "c1",
      "c2",
      "c3",
    ]);
    assert.equal(await d.run("pins.readPinnedCatalogs().length"), 1);
  }
  const id = await phone.run(`lists.readLists().find((l) => l.name === "PC list").id`);
  await phone.run(`lists.deleteList(${JSON.stringify(id)})`);
  await pc.run(
    `lists.addToList(lists.readLists().find((l) => l.name === "Phone list").id, { id: "tt9", type: "movie", name: "Nine", poster: "https://api.ratingposterdb.com/MYKEY/imdb/x.jpg" })`,
  );
  for (const d of [phone, pc, phone]) await d.sync();
  for (const d of [pc, phone]) assert.deepEqual(await d.run(names), ["Phone list"]);
  assert.equal(await phone.run("lists.readLists()[0].items[0].id"), "tt9");
  assert.ok(!server.requests.some((r: any) => r.body.includes("MYKEY")));
  await pc.run("lists.deleteList(lists.readLists()[0].id)");
  for (const d of [pc, phone]) await d.sync();
  assert.deepEqual(await phone.run(names), []);
});

test("apply to all replaces the other platforms, and undo puts them back", async () => {
  const [pc, tv] = await household("f", "desktop", "tv");
  await tv.run("set({ uiScale: 2, posterRadius: 20 })");
  await tv.sync();
  await pc.run("set({ uiScale: 1.1, posterRadius: 5 })");
  await pc.sync();
  await pc.run(`globalThis.undo = apply.applyToAll(["uiScale"])`);
  await pc.sync();
  await tv.sync();
  assert.deepEqual(await tv.run("[settings.uiScale, settings.posterRadius]"), [1.1, 20]);
  await pc.run("apply.undoApplyToAll(globalThis.undo)");
  await pc.sync();
  await tv.sync();
  assert.deepEqual(await tv.run("[settings.uiScale, settings.posterRadius]"), [2, 20]);
  assert.deepEqual(await pc.run("[settings.uiScale, settings.posterRadius]"), [1.1, 5]);
});

test("another profile's Harbor account never receives this household", async () => {
  const [pc] = await household("g", "desktop");
  await pc.run(
    `roster.profiles.push({ ...roster.profiles[0], id: "p_other", name: "Lee", isPrimary: false }); saveRoster(); signIn("stranger", "p_other")`,
  );
  await pc.sync();
  await pc.run(`roster.activeId = "p_other"; saveRoster()`);
  assert.equal((await pc.run("sync()")).ok, false);
  await pc.run("set({ uiScale: 3 }); engine.queueChangedSections()");
  assert.equal((await pc.run("engine.runPush()")).ok, false);
  assert.ok(!server.requests.some((r: any) => r.user === "stranger"));
});

test("a device that was wiped takes the account's data instead of clearing it", async () => {
  const [pc] = await household("h", "desktop");
  await pc.run(`lists.createList("Keep me"); set({ uiScale: 1.4 })`);
  await pc.sync();
  const fresh = await device("desktop", "h9");
  await fresh.run(`signIn("h")`);
  await fresh.sync();
  await pc.sync();
  for (const d of [pc, fresh]) {
    assert.deepEqual(await d.run("lists.readLists().map((l) => l.name)"), ["Keep me"]);
    assert.equal(await d.run("settings.uiScale"), 1.4);
  }
});

test("devices of one account pair without the account seeing a token", async () => {
  const [tvA, tvB] = await household("i", "tv", "tv");
  for (const d of [tvA, tvB, tvA]) await d.sync();
  const ids = [
    await tvA.run("network.deviceIdentity()"),
    await tvB.run("network.deviceIdentity()"),
  ];
  const hashOf = (d: Device, id: string) => d.run(`host.hostTrustStore().peer("${id}")?.tokenHash`);
  const [a, b] = [await hashOf(tvA, ids[1].id), await hashOf(tvB, ids[0].id)];
  assert.match(a, /^[0-9a-f]{64}$/);
  assert.equal(a, b);
  assert.ok(
    !server.requests.some((r: any) => r.body.includes(a) || /privateKey|"d":"/.test(r.body)),
  );

  await tvA.run(`cards.unpairDevice("${ids[1].id}"); host.hostTrustStore().forget("${ids[1].id}")`);
  for (const d of [tvA, tvB, tvA, tvB]) await d.sync();
  assert.equal(await hashOf(tvA, ids[1].id), null);
  assert.equal(await hashOf(tvB, ids[0].id), null);
});

test("switching pairing sync off, or signing out, removes the account's pairings", async () => {
  const [tvA, tvB, tvC] = await household("j", "tv", "tv", "tv");
  for (const d of [tvA, tvB, tvC, tvA, tvB]) await d.sync();
  const count = "host.hostTrustStore().peers().length";
  assert.equal(await tvA.run(count), 2);
  await tvA.run("network.configureDevices({ syncPairings: false })");
  for (const d of [tvA, tvB]) await d.sync();
  assert.equal(await tvA.run(count), 0);
  assert.equal(await tvB.run(count), 1);
  await tvB.run("signIn(null); pairing.refreshAccountPairings()");
  assert.equal(await tvB.run(count), 0);
});

test("nothing keeps being sent once devices agree", async () => {
  const devices = await household("k", "desktop", "phone", "tv");
  for (const d of [...devices, ...devices, ...devices]) await d.sync();
  const before = server.requests.filter(
    (r: any) => r.path.endsWith("/push") && r.user === "k",
  ).length;
  for (const d of [...devices, ...devices]) await d.sync();
  const later = server.requests.filter(
    (r: any) => r.path.endsWith("/push") && r.user === "k",
  ).length;
  assert.equal(later, before);
});

const THEME = `{ id: "user:mine-1", name: "Mine", blurb: "", swatch: ["#111111", "#222222", "#333333"], tokens: Object.fromEntries(["canvas","surface","elevated","raised","ink","ink-muted","ink-subtle","edge","edge-soft","accent","accent-soft","danger"].map((k) => ["--color-" + k, "#123456"])), js: "stealEverything()", css: "body{}", html: "<b></b>", background: { image: "https://example.com/a.jpg?key=PRIVATEKEY" } }`;

test("a custom theme and player bar follow to the same kind of device, without the theme's code", async () => {
  const [pc, laptop, phone] = await household("l", "desktop", "desktop", "phone");
  for (const d of [pc, laptop, phone]) await d.sync();
  await pc.run(
    `themes.saveCustomTheme(${THEME}); set({ theme: { ...settings.theme, preset: "user:mine-1" } })`,
  );
  await pc.run(
    `const c = chrome.readPlayerChromeConfig("default"); chrome.writePlayerChromeConfig("default", { ...c, options: { ...c.options, volumeStyle: "stepper" }, customIcons: { "play-pause:play": "data:image/png;base64,SECRETICON" } })`,
  );
  for (const d of [pc, laptop, phone, pc, laptop]) await d.sync();
  const theme = await laptop.run(`themes.getCustomThemes()[0]`);
  assert.equal(await laptop.run("settings.theme.preset"), "user:mine-1");
  assert.equal(theme.tokens["--color-accent"], "#123456");
  for (const code of ["js", "css", "html", "background"]) assert.equal(theme[code], undefined);
  assert.equal(await pc.run("themes.getCustomThemes()[0].js"), "stealEverything()");
  const volume = `chrome.readPlayerChromeConfig("default").options.volumeStyle`;
  assert.equal(await laptop.run(volume), "stepper");
  assert.notEqual(await phone.run(volume), "stepper");
  assert.equal(await phone.run("themes.getCustomThemes().length"), 0);
  for (const secret of ["stealEverything", "PRIVATEKEY", "SECRETICON"]) {
    assert.ok(!server.requests.some((r: any) => r.body.includes(secret)), secret);
  }
  const sent = () =>
    server.requests.filter((r: any) => r.path.endsWith("/push") && r.user === "l").length;
  const before = sent();
  for (const d of [pc, laptop, phone, pc, laptop]) await d.sync();
  assert.equal(sent(), before);
});

test("applying everything keeps each platform's own player bar", async () => {
  const [pc, phone] = await household("m", "desktop", "phone");
  const style = (value: string) =>
    `const c = chrome.readPlayerChromeConfig("default"); chrome.writePlayerChromeConfig("default", { ...c, options: { ...c.options, volumeStyle: "${value}" } })`;
  await phone.run(style("icon-only"));
  await phone.sync();
  await pc.run(style("vertical"));
  await pc.run(
    `themes.saveCustomTheme(${THEME}); set({ uiScale: 1.3, theme: { ...settings.theme, preset: "user:mine-1" } })`,
  );
  await pc.sync();
  await pc.run("globalThis.undo = apply.applyToAll()");
  for (const d of [pc, phone]) await d.sync();
  assert.deepEqual(
    await phone.run(
      `[settings.uiScale, settings.theme.preset, chrome.readPlayerChromeConfig("default").options.volumeStyle]`,
    ),
    [1.3, "user:mine-1", "icon-only"],
  );
  await pc.run("apply.undoApplyToAll(globalThis.undo)");
  for (const d of [pc, phone]) await d.sync();
  assert.equal(await phone.run("settings.uiScale"), 1);
  assert.notEqual(await phone.run("settings.theme.preset"), "user:mine-1");
});

test("the first phone is offered the computer's settings, once, and can go back", async () => {
  const [pc, phone] = await household("n", "desktop", "phone");
  await pc.run("set({ uiScale: 1.6 })");
  await pc.sync();
  assert.equal(await pc.run("copy.shouldOfferCopy()"), false);
  await phone.run("set({ uiScale: 0.9 })");
  await phone.sync();
  assert.equal(await phone.run("copy.shouldOfferCopy()"), true);
  assert.equal(
    await phone.run(`copy.copyFromPlatform("desktop"); copy.dismissCopyOffer(); settings.uiScale`),
    1.6,
  );
  assert.equal(await phone.run("copy.shouldOfferCopy()"), false);
  await phone.sync();
  assert.equal(await phone.run("copy.restoreReplacedSettings(); settings.uiScale"), 0.9);
  await pc.sync();
  assert.equal(await pc.run("settings.uiScale"), 1.6);
});

test("the account cannot change settings that belong to the device, or bring keys", async () => {
  const [pc, laptop] = await household("o", "desktop", "desktop");
  await pc.sync();
  await laptop.sync();
  const state = await pc.run("engine.runPull()");
  assert.equal(state.ok, true);
  await pc.run(`localStorage.setItem("x", "1")`);
  const auth = { authorization: "Bearer token-o", "content-type": "application/json" };
  const docs = (
    await (await fetch(`${server.url}/themes/api/sync/v1/state`, { headers: auth })).json()
  ).docs;
  const doc = docs.find((d: any) => d.key.endsWith(":prefs.desktop"));
  const value = {
    v: 1,
    fields: {
      ...doc.value.fields,
      tmdbKey: "EVIL",
      mpvPath: "evil.exe",
      uiScale: "wide",
      posterRadius: 7,
    },
  };
  await fetch(`${server.url}/themes/api/sync/v1/push`, {
    method: "POST",
    headers: auth,
    body: JSON.stringify({ writes: [{ key: doc.key, baseRev: doc.rev, value }] }),
  });
  await laptop.sync();
  assert.deepEqual(
    await laptop.run("[settings.tmdbKey, settings.uiScale, settings.posterRadius]"),
    ["", 1, 7],
  );
  assert.notEqual(await laptop.run("settings.mpvPath ?? ''"), "evil.exe");
});

test("a list too long for the account stays here, is reported, and does not block the rest", async () => {
  const [pc, phone] = await household("q", "desktop", "phone");
  await pc.run(
    `const l = lists.createList("Huge"); localStorage.setItem("harbor.collections.v1", JSON.stringify([{ id: "c1", name: "x", description: "y".repeat(200000), createdAt: 1, updatedAt: 1, items: [] }])); set({ hideSpoilers: true })`,
  );
  await pc.sync();
  await phone.sync();
  assert.equal(await pc.run("status.getSyncStatus().tooLarge"), true);
  assert.equal(await pc.run(`JSON.parse(localStorage.getItem("harbor.collections.v1")).length`), 1);
  assert.equal(await phone.run("settings.hideSpoilers"), true);
  assert.deepEqual(await phone.run("lists.readLists().map((l) => l.name)"), ["Huge"]);
});

test("uploads hold only the documented fields", async () => {
  const [tv] = await household("r", "tv");
  await tv.sync();
  assert.deepEqual(Object.keys(await tv.run("pairing.accountDeviceRecord()")).sort(), [
    "at",
    "name",
    "platform",
    "pub",
  ]);
  const writes = server.requests
    .filter((r: any) => r.user === "r" && r.path.endsWith("/push"))
    .flatMap((r: any) => JSON.parse(r.body).writes);
  const sections = new Set(writes.map((w: any) => w.key.split(":").pop()));
  for (const section of sections) {
    assert.match(
      section as string,
      /^(profiles|devices|watchedby|prefs\.(shared|tv)|lists|collections|collrows|pinned|manga|mangalists|mangafav)$/,
    );
  }
  const { SETTING_SCOPES } = await import("../src/lib/settings-sync/scopes");
  for (const write of writes) {
    const [, , scope] = /:prefs\.(shared)?(.*)$/.exec(write.key)
      ? ["", "", write.key.endsWith("shared") ? "shared" : "platform"]
      : [];
    if (!scope) continue;
    for (const field of Object.keys(write.value.fields)) {
      if (field.startsWith("layout.") || field === "customTheme") continue;
      const actual = (SETTING_SCOPES as Record<string, string>)[field];
      assert.ok(actual === scope || (scope === "shared" && actual === "key"), field);
    }
  }
  const keyish = Object.entries(SETTING_SCOPES).filter(
    ([k]) => /key$|token|secret|password|cookie/i.test(k) && !/^hotkey|tabHotkey/i.test(k),
  );
  for (const [name, scope] of keyish)
    if (name !== "syncApiKeys")
      assert.ok(["key", "paid", "secret", "device"].includes(scope), `${name} is ${scope}`);
  // Keys that spend money or open an account must not join the synced ones by accident.
  const synced = Object.entries(SETTING_SCOPES).flatMap(([k, s]) => (s === "key" ? [k] : []));
  assert.deepEqual(synced.sort(), [
    "fanartKey",
    "jimakuToken",
    "mdblistKey",
    "nytKey",
    "omdbKey",
    "opensubtitlesApiKey",
    "rpdbKey",
    "seekrApiKey",
    "sportsApiKey",
    "subdlApiKey",
    "subsourceApiKey",
    "theIntroDbKey",
    "tmdbKey",
    "tvdbKey",
    "wyzieApiKey",
  ]);
});

test("pictures that are files or carry a key stay on the device that has them", async () => {
  const { readFields, patchFromPrefs } = await import("../src/lib/settings-sync/fields");
  const { DEFAULT } = await import("../src/lib/settings/defaults");
  const folder = (id: string, cover: string | null) => ({
    id,
    title: id,
    coverImageUrl: cover,
    focusGifUrl: null,
    tileShape: "POSTER" as const,
  });
  const rows = (title: string, covers: Array<string | null>) => ({
    ...DEFAULT,
    homeRows: {
      ...DEFAULT.homeRows,
      customSources: [{ id: "row", title, folders: covers.map((c, i) => folder(`f${i}`, c)) }],
    },
  });
  const open = "https://images.example.com/a.jpg";
  const keyed = "https://images.example.com/a.jpg?api_key=q7x9";
  const mine = rows("Mine", [open, keyed, "data:image/png;base64,AAAA"]);
  const sent = readFields(mine, "platform");
  const text = JSON.stringify(sent);
  assert.ok(text.includes(open));
  assert.ok(!text.includes("q7x9") && !text.includes("base64"));
  assert.deepEqual(patchFromPrefs(mine, sent, "platform"), {});
  const renamed = readFields(rows("Renamed", [null, keyed, keyed]), "platform");
  const row = patchFromPrefs(mine, renamed, "platform").homeRows!.customSources[0];
  assert.equal(row.title, "Renamed");
  assert.deepEqual(
    row.folders.map((f) => f.coverImageUrl),
    [null, keyed, "data:image/png;base64,AAAA"],
  );
});

test("devices with nothing new send nothing and are told so without the documents", async () => {
  const [tv, pc] = await household("t", "tv", "desktop");
  for (const d of [tv, pc, tv, pc]) await d.sync();
  const mine = () => server.requests.filter((r: any) => r.user === "t");
  const pushes = () => mine().filter((r: any) => r.path.endsWith("/push")).length;
  const before = pushes();
  for (const d of [tv, pc, tv, pc]) {
    await new Promise((resolve) => setTimeout(resolve, 5));
    assert.equal(await d.run("engine.queueChangedSections()"), false);
    await d.sync();
  }
  assert.equal(pushes(), before);
  await pc.run("set({ hideSpoilers: true })");
  assert.equal(await tv.run("engine.runPull(undefined, true).then((r) => r.ok)"), true);
  assert.equal(await tv.run("settings.hideSpoilers"), false);
  await pc.sync();
  await tv.run("engine.runPull(undefined, true)");
  assert.equal(await tv.run("settings.hideSpoilers"), true);
});

test("a device alone on its account does not keep sending its own record", async () => {
  const [tv] = await household("u", "tv");
  await tv.sync();
  await new Promise((resolve) => setTimeout(resolve, 5));
  assert.equal(await tv.run("engine.queueChangedSections()"), false);
});

test("restarting a device neither drops the others from the account nor sends anything", async () => {
  const [one, two] = await household("v", "tv", "tv");
  for (const d of [one, two, one, two]) await d.sync();
  const storage = await one.run("stored()");
  one.kill();
  const before = server.requests.length;
  const again = await device("tv", "v0", "Sam", storage);
  await again.run("pairing.refreshAccountPairings()");
  assert.equal(await again.run("host.hostTrustStore().peers().length"), 1);
  await again.sync();
  const sent = server.requests.slice(before).filter((r: any) => r.path.endsWith("/push"));
  const keys = sent.flatMap((r: any) => JSON.parse(r.body).writes.map((w: any) => w.key));
  assert.ok(!keys.includes("account:devices"), keys.join());
  assert.equal(await again.run("host.hostTrustStore().peers().length"), 1);
});

test("what waits for one account is not sent to the next one that signs in", async () => {
  const [pc] = await household("waits", "desktop");
  await pc.sync();
  await pc.run(`set({ hideSpoilers: true }); engine.queueChangedSections()`);
  await pc.run(`signIn("next")`);
  const pushed = await pc.run("engine.runPush()");
  assert.deepEqual(
    server.requests.filter((r: any) => r.user === "next").map((r: any) => r.path),
    [],
  );
  assert.deepEqual(pushed, { ok: false, reason: "auth" });
});

test("another account never receives the last account's devices", async () => {
  const [one, two] = await household("w", "tv", "tv");
  for (const d of [one, two, one]) await d.sync();
  assert.equal(await one.run("host.hostTrustStore().peers().length"), 1);
  await one.run(`signIn("x")`);
  await one.sync();
  assert.equal(await one.run("host.hostTrustStore().peers().length"), 0);
  const sent = server.requests
    .filter((r: any) => r.user === "x" && r.path.endsWith("/push"))
    .flatMap((r: any) => JSON.parse(r.body).writes.filter((w: any) => w.key === "account:devices"));
  assert.ok(sent.length > 0);
  for (const write of sent) assert.equal(Object.keys(write.value.items).length, 1);
});

const REAL_SERVER = !!process.env.HARBOR_SYNC_ROUTER;

async function editDevices(account: string, edit: (items: Record<string, any>) => void) {
  const headers = { authorization: `Bearer token-${account}`, "content-type": "application/json" };
  const api = `${server.url}/themes/api/sync/v1`;
  const { docs } = await (await fetch(`${api}/state`, { headers })).json();
  const doc = docs.find((d: any) => d.key === "account:devices");
  const value = structuredClone(doc.value);
  edit(value.items);
  const body = JSON.stringify({ writes: [{ key: doc.key, baseRev: doc.rev, value }] });
  return (await fetch(`${api}/push`, { method: "POST", headers, body })).status;
}

test("broken entries in the device list neither pair nor stop the others", async () => {
  const [tvA, tvB] = await household("s", "tv", "tv");
  for (const d of [tvA, tvB]) await d.sync();
  const status = await editDevices("s", (items) => {
    items["broken-null"] = null;
    items["broken-key"] = { name: "Fake", platform: "windows", pub: "04ff", at: Date.now() };
    items["broken-time"] = { ...Object.values(items)[0], at: "soon" };
  });
  if (REAL_SERVER) {
    assert.equal(status, 422, "the server refuses the list as a whole");
    return;
  }
  const [tvC] = await household("s-new", "tv");
  await tvC.run(`signIn("s")`);
  for (const d of [tvC, tvA, tvB]) await d.sync();
  const names = "host.hostTrustStore().peers().map((p) => p.peerId).sort()";
  assert.deepEqual(
    (await tvA.run(names)).map((id: string) => id.replace(/0+$/, "")),
    ["s-new", "s1"],
  );
  assert.equal((await tvC.run(names)).length, 2);
});

test("a device cannot hide what it is called", async () => {
  const [tvA, tvB] = await household("t", "tv", "tv");
  for (const d of [tvA, tvB]) await d.sync();
  const evil = "\u202eCP gnimaG\u202c" + "x".repeat(60);
  await editDevices("t", (items) => {
    items["t1".padEnd(32, "0")].name = evil;
  });
  await tvA.sync();
  const [peer] = await tvA.run("host.hostTrustStore().peers()");
  assert.equal(/\p{Cf}/u.test(peer.name), false);
  assert.ok(peer.name.length <= 80);
});

test("a device is told when the account pairs another one, and only then", async () => {
  const [tvA, tvB] = await household("u", "tv", "tv");
  const listen =
    "globalThis.seen = []; window.addEventListener('harbor:account-paired', (e) => seen.push(e.detail.names))";
  await tvA.run(listen);
  await tvA.sync();
  assert.deepEqual(await tvA.run("seen"), []);
  for (const d of [tvB, tvA, tvB, tvA, tvA]) await d.sync();
  assert.deepEqual(await tvA.run("seen"), [["Harbor TV"]]);
  // The same device with another key was not here before, as far as this one can tell.
  const other =
    "04" +
    Buffer.from(await newPublicKey())
      .toString("hex")
      .slice(2);
  await editDevices("u", (items) => {
    items["u1".padEnd(32, "0")].pub = other;
  });
  await tvA.sync();
  assert.equal((await tvA.run("seen")).length, 2);
});

async function newPublicKey(): Promise<ArrayBuffer> {
  const pair = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, [
    "deriveBits",
  ]);
  return crypto.subtle.exportKey("raw", pair.publicKey);
}

test("a lost device is forgotten by every device until it is paired by hand again", async () => {
  const devices = await household("v", "tv", "tv", "tv");
  const [tvA, tvB, lost] = devices;
  const lostId = "v2".padEnd(32, "0");
  for (const d of [...devices, ...devices]) await d.sync();
  const count = "host.hostTrustStore().peers().length";
  assert.equal(await tvB.run(count), 2);
  // B and the lost one had also been paired by hand, which the account normally leaves alone.
  const byHand = `host.hostTrustStore().remember({ id: "${lostId}", name: "Lost", platform: "webos", version: "" }, "f".repeat(48), 5)`;
  await tvB.run(byHand);
  await tvA.run(
    `cards.forgetDevice("${lostId}", { links: [], options: network.deviceOptions() }, true)`,
  );
  for (const d of [tvA, tvB, lost, tvA, tvB, lost]) await d.sync();
  assert.deepEqual([await tvA.run(count), await tvB.run(count), await lost.run(count)], [1, 1, 0]);

  // Pairing A with it again lifts it for the whole account.
  await tvA.run(byHand.replace(", 5)", ", Date.now())"));
  for (const d of [tvA, lost, tvB, lost, tvB]) await d.sync();
  assert.equal(await tvB.run(count), 2);
  assert.equal(await lost.run(count), 2);
});

/** Two devices of one account that sync on their own timers, a hundred times faster than real. */
async function running(account: string): Promise<[Device, Device]> {
  const pair = await Promise.all(
    [0, 1].map((i) => device("desktop", `${account}${i}`, "Sam", "", 100)),
  );
  for (const d of pair) {
    await d.run(`signIn(${JSON.stringify(account)}); scheduler.startProfileSync(); 1`);
    await until(d, "status.getSyncStatus().everPulled");
  }
  return pair as [Device, Device];
}

async function until(d: Device, code: string, ms = 15_000): Promise<void> {
  const end = Date.now() + ms;
  while (!(await d.run(code))) {
    assert.ok(Date.now() < end, `never happened: ${code}`);
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}

for (const trouble of ["offline", "hang", 500, 429]) {
  test(`sync carries on by itself after ${trouble}`, async () => {
    const [pc, laptop] = await running(`net-${trouble}`);
    await pc.run(`net.state = ${JSON.stringify(trouble)}; net.requests = 0`);
    await pc.run(`set({ hideSpoilers: true, uiScale: 1.4 })`);
    await until(pc, "net.requests >= 2");
    await pc.run(`net.state = "ok"; window.dispatchEvent(new Event("online"))`);
    await until(laptop, "settings.hideSpoilers && settings.uiScale === 1.4");
  });
}

test("what the server refused is sent again only once it has changed", async () => {
  const [pc] = await household("w", "desktop");
  for (let i = 0; i < 2; i += 1) await pc.sync();
  await pc.run(`set({ uiScale: 1.3 }); net.state = 422; engine.queueChangedSections()`);
  assert.equal((await pc.run("engine.runPush()")).ok, false);
  assert.equal(await pc.run("engine.queueChangedSections()"), false);
  await pc.run(`set({ uiScale: 1.5 }); net.state = "ok"`);
  assert.equal(await pc.run("engine.queueChangedSections()"), true);
});
