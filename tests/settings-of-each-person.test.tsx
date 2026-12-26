import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import "./_indexeddb-stub.ts";
import "./helpers/harbor-page.tsx";
import { act } from "./helpers/picker-dom.tsx";
import { settle } from "./helpers/window-keys.tsx";

const { createRoot } = await import("react-dom/client");
const { inApp } = await import("./helpers/in-app.tsx");
const { writeSettingsFor } = await import("@/lib/layout-sync/store");
const { useProfiles } = await import("@/lib/profiles");
const { setMappings } = await import("@/lib/profile-sync/id-map");
const { queueEntries } = await import("@/lib/profile-sync/queue");
const { bindAccount } = await import("@/lib/profile-sync/revs");
const { parseDocKey, sectionAdapter } = await import("@/lib/profile-sync/sections");
const { loadSecrets } = await import("@/lib/secret-store");
const { useSettings } = await import("@/lib/settings");
const { sectionsForPatch } = await import("@/lib/settings-sync/dirty");
const { registerPrefsSections } = await import("@/lib/settings-sync/prefs-sections");
const { loadEffective } = await import("@/lib/settings/profile-store");
const { SettingsProfileBridge } = await import("@/lib/settings-profile-bridge");
const { themeKvDelete, themeKvGet, themeKvPut } = await import("@/lib/theme-storage");

const person = (id: string, settingsLinked: boolean) => ({
  id,
  name: id,
  color: "#aa0000",
  avatar: null,
  passwordHash: null,
  hideContent: null,
  createdAt: 1,
  isPrimary: id === "anna",
  settingsLinked,
});

/** Anna is there. Ben has settings of his own; Carl and Dora have those of everybody. */
async function household(t: TestContext, before = () => {}) {
  let first: typeof now | null = null;
  let now!: ReturnType<typeof useSettings> & ReturnType<typeof useProfiles>;
  function Page() {
    now = { ...useSettings(), ...useProfiles() };
    first ??= now;
    return <SettingsProfileBridge />;
  }
  const profiles = [
    person("anna", false),
    person("ben", false),
    person("carl", true),
    person("dora", true),
  ];
  localStorage.clear();
  localStorage.setItem("harbor.profiles.v1", JSON.stringify({ profiles, activeId: "anna" }));
  for (const of of ["", ".shared", ".anna", ".ben"])
    localStorage.setItem(`harbor.settings${of}`, '{"profilePromptInterval":"never"}');
  before();
  // Harbor has its settings once: whoever opens a second time would change those of the first.
  const root = createRoot(document.getElementById("root")!);
  await act(() => root.render(inApp(<Page />)));
  await settle();
  t.after(() => act(() => root.unmount()));
  return {
    now: () => now,
    /** What was there when the page was drawn for the first time. */
    first: () => first!,
    choose: (id: string) => act(() => void now.selectProfile(id)),
    /** What the settings of somebody say on this PC. */
    of: (id: string) => loadEffective(id, id === "carl" || id === "dora"),
    /** What the parts of Harbor read that draw nothing. */
    elsewhere: () => JSON.parse(localStorage.getItem("harbor.settings")!),
  };
}

/** The layouts that wait to be sent to a Harbor account: they travel with the other settings. */
const [LAYOUT] = sectionsForPatch({ homeRows: undefined });
const queued = () =>
  queueEntries()
    .map(({ key }) => parseDocKey(key)!)
    .filter(({ section }) => section === LAYOUT)
    .map(({ scope }) => `home@${scope}`);

test("a setting that takes a while is saved for who made it", async (t) => {
  const home = await household(t);
  const { update } = home.now();
  await home.choose("ben");
  await act(() => update({ svpVpyPath: "of Anna" }));
  assert.equal(home.now().settings.svpVpyPath, "");
  assert.equal(home.of("anna").svpVpyPath, "of Anna");
  assert.equal(home.of("ben").svpVpyPath, "");
  assert.equal(home.elsewhere().svpVpyPath ?? "", "", "Harbor goes on with those of Ben");
  await home.choose("carl");
  await act(() => update({ svpVpyPath: "of Anna again" }));
  assert.deepEqual([home.of("anna").svpVpyPath, home.of("carl").svpVpyPath], ["of Anna again", ""]);
  await home.choose("anna");
  assert.equal(home.now().settings.svpVpyPath, "of Anna again");
});

test("so is a key, and one that is taken out is gone", async (t) => {
  await loadSecrets();
  const home = await household(t);
  await act(() => home.now().update({ rpdbKey: "old" }));
  const { update } = home.now();
  await home.choose("ben");
  await act(() => home.now().update({ rpdbKey: "of Ben" }));
  await act(() => update({ rpdbKey: "", tmdbKey: "of Anna" }));
  const keys = (id: string) => [home.of(id).rpdbKey, home.of(id).tmdbKey];
  assert.deepEqual(keys("anna"), ["", "of Anna"]);
  assert.deepEqual(keys("ben"), ["of Ben", ""]);
  await home.choose("anna");
  assert.deepEqual([home.now().settings.rpdbKey, home.now().settings.tmdbKey], ["", "of Anna"]);
});

test("who shares the settings of the house changes them for everybody in it, at any time", async (t) => {
  const home = await household(t);
  await home.choose("carl");
  const { update } = home.now();
  await home.choose("dora");
  await act(() => update({ svpVpyPath: "of the house" }));
  assert.equal(home.now().settings.svpVpyPath, "of the house");
  await home.choose("ben");
  await act(() => update({ svpVpyPath: "new" }));
  assert.equal(home.of("dora").svpVpyPath, "new");
  assert.equal(home.of("ben").svpVpyPath, "");
});

test("somebody who gets own settings meanwhile finds the change there", async (t) => {
  const home = await household(t);
  await home.choose("carl");
  const { update } = home.now();
  await act(() => home.now().setSettingsLinked(false));
  await act(() => update({ svpVpyPath: "of Carl" }));
  assert.equal(home.now().settings.svpVpyPath, "of Carl");
  assert.equal(home.of("dora").svpVpyPath, "");
});

test("a setting that arrives for somebody who was removed brings nothing of them back", async (t) => {
  const home = await household(t);
  await home.choose("ben");
  const { update } = home.now();
  await home.choose("anna");
  await act(() => home.now().deleteProfile("ben"));
  await act(() => update({ svpVpyPath: "of Ben" }));
  assert.equal(localStorage.getItem("harbor.settings.ben"), null);
  assert.equal(home.now().settings.svpVpyPath, "");
});

test("a setting made before there is anybody is that of the first person", async (t) => {
  const home = await household(t, () => localStorage.removeItem("harbor.profiles.v1"));
  setMappings({ [home.now().activeProfile!.id]: "sync-first" });
  const { settings, update } = home.first();
  await act(() => update({ svpVpyPath: "early", homeRows: { ...settings.homeRows } }));
  assert.equal(home.now().settings.svpVpyPath, "early");
  assert.deepEqual(queued(), ["home@sync-first"]);
});

const account = (id: string) => ({ token: "made-up", user: { id, username: id } });
for (const [who, accounts, waits] of [
  ["who made it", {}, ["home@sync-anna"]],
  ["who made it, with the account of the house", { ben: "house" }, ["home@sync-anna"]],
  ["nobody else's account", { anna: "hers", ben: "house" }, []],
  ["its own account", { anna: "house" }, ["home@sync-anna"]],
] as const)
  test(`a layout that is saved late waits for ${who}`, async (t) => {
    const home = await household(t, () => {
      setMappings({ anna: "sync-anna", ben: "sync-ben" });
      bindAccount("house");
      for (const [person, id] of Object.entries(accounts))
        localStorage.setItem(`harbor.theme-session.${person}`, JSON.stringify(account(id)));
    });
    const { settings, update } = home.now();
    await home.choose("ben");
    await act(() => update({ homeRows: { ...settings.homeRows } }));
    assert.deepEqual(queued(), waits);
  });

test("a layout waits for whoever is there, and never for somebody who was removed", async (t) => {
  const home = await household(t, () => {
    setMappings({ anna: "sync-anna", ben: "sync-ben" });
    // Nothing was sent to it yet.
    localStorage.setItem("harbor.theme-session.anna", JSON.stringify(account("hers")));
  });
  await home.choose("ben");
  const { settings, update } = home.now();
  await home.choose("anna");
  await act(() => home.now().deleteProfile("ben"));
  setMappings({ ben: "sync-ben" });
  await act(() => update({ homeRows: { ...settings.homeRows } }));
  assert.deepEqual(queued(), []);
  await act(() => home.now().update({ homeRows: { ...settings.homeRows } }));
  assert.deepEqual(queued(), ["home@sync-anna"]);
});

test("a layout from the account of somebody who is not there is theirs", async (t) => {
  const home = await household(t);
  const write = (id: string, name: string) =>
    act(() => assert.ok(writeSettingsFor(id, { svpVpyPath: name })));
  await write("ben", "of Ben");
  assert.equal(home.of("ben").svpVpyPath, "of Ben");
  assert.equal(home.of("dora").svpVpyPath, "");
  assert.equal(home.elsewhere().svpVpyPath ?? "", "");
  await home.choose("carl");
  await write("dora", "of the house");
  assert.equal(home.now().settings.svpVpyPath, "of the house", "Carl has the same settings");
});

test("a setting from another device is there at once, also while somebody shares the settings", async (t) => {
  const home = await household(t);
  registerPrefsSections();
  const shared = sectionAdapter("prefs.shared")!;
  const spoilers = () =>
    (shared.read("carl") as { fields: { hideSpoilers: boolean } }).fields.hideSpoilers;
  await home.choose("dora");
  const before = spoilers();
  // The sync reads what it has just written, and sends the difference: not what stood there before.
  await act(() => {
    assert.ok(shared.write("carl", { v: 1, fields: { hideSpoilers: !before } }));
    assert.equal(spoilers(), !before);
  });
  assert.equal(spoilers(), !before);
  assert.equal(home.now().settings.hideSpoilers, !before, "Dora has the same settings");
});

test("a picture that is still being read goes to who chose it", async (t) => {
  const home = await household(t);
  const { settings, update } = home.now();
  await home.choose("ben");
  await act(() => update({ theme: { ...settings.theme, backgroundImage: "data:,new" } }));
  assert.equal(home.now().settings.theme.backgroundImage, null);
  await home.choose("anna");
  await settle();
  assert.equal(home.now().settings.theme.backgroundImage, "data:,new");
  await themeKvDelete("bg_anna");
});

test("also among those who have the same settings", async (t) => {
  const home = await household(t);
  await home.choose("carl");
  const { settings, update } = home.now();
  await home.choose("dora");
  const theme = { ...settings.theme, preset: "noir", backgroundImage: "data:,carl" } as never;
  await act(() => update({ theme }));
  const { backgroundImage, preset } = home.now().settings.theme;
  assert.deepEqual([backgroundImage, preset as string], [null, "noir"]);
  await settle();
  assert.equal(await themeKvGet("bg_carl"), "data:,carl");
  assert.equal(await themeKvGet("bg_dora"), null);
});

test("a background picture that is read at the start stays with its person", async (t) => {
  await themeKvPut("bg_anna", "data:,anna");
  const db = await new Promise<IDBDatabase>((done) => {
    const asked = indexedDB.open("harbor-theme", 1);
    asked.onsuccess = () => done(asked.result);
  });
  let arrive = () => {};
  const { transaction } = db;
  // The first picture that is asked for is a while on its way.
  t.mock.method(db, "transaction", (...how: Parameters<typeof transaction>) => {
    const opened = transaction.apply(db, how);
    const objectStore = opened.objectStore.bind(opened);
    opened.objectStore = (name) => {
      const store = objectStore(name);
      const get = store.get.bind(store);
      store.get = (key) => {
        const read = get(key);
        if (key !== "bg_anna") return read;
        return Object.defineProperty({ result: "data:,anna" } as typeof read, "onsuccess", {
          set(tell: () => void) {
            arrive = tell;
          },
        });
      };
      return store;
    };
    return opened;
  });
  const home = await household(t);
  await home.choose("ben");
  await act(() => arrive());
  await settle();
  assert.equal(home.now().settings.theme.backgroundImage, null);
  assert.equal(await themeKvGet("bg_ben"), null);
});
