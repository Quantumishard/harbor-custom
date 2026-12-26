import assert from "node:assert/strict";
import test from "node:test";
import { JSDOM } from "jsdom";
import "./_indexeddb-stub.ts";
import type { CustomTheme } from "../src/lib/custom-themes.ts";

// What a backup promises to hold and what lives outside the browser storage: self-made themes and
// uploaded fonts (IndexedDB) and the music sign-ins, which the native side keeps in secrets.json.

const THEMES = "harbor.custom-themes.v1";
const SPOTIFY = "harbor.spotify.v1.credentials";
const NAVIDROME = "harbor.subsonic.v1.token";
const TRAKT = "harbor.trakt.session.v1";

const dom = new JSDOM("", { url: "http://localhost" });
Object.assign(globalThis, { window: dom.window, localStorage: dom.window.localStorage });

/** The native side: secrets.json, as src-tauri/src/settings_store.rs treats it. */
let secrets: Record<string, string> = { [SPOTIFY]: "made-up" };
let refuses = false;
let handed: string[] = [];
const native = (key: string) => /^harbor\.(spotify|subsonic)\./.test(key);
const only = (items: Record<string, string>, keep: (key: string) => boolean) =>
  Object.fromEntries(Object.entries(items).filter(([key]) => keep(key)));
(dom.window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {
  invoke: async (command: string, args: { content: string; items: Record<string, string> }) => {
    if (command === "secrets_read") return JSON.stringify(secrets);
    if (command === "secrets_write")
      secrets = {
        ...only(JSON.parse(args.content), (key) => !native(key)),
        ...only(secrets, native),
      };
    if (command === "secrets_restore") {
      handed = Object.keys(args.items);
      if (refuses) throw new Error("used by another program");
      secrets = { ...only(args.items, native), ...secrets };
    }
    return null;
  },
};

const { applyBackup, buildBackup, buildSafetyCopy, parseBackup, sectionOf } =
  await import("../src/lib/backup.ts");
const themes = await import("../src/lib/custom-themes.ts");
const consent = await import("../src/lib/theme-js-consent.ts");
const { themeKvPut, themeKvRead } = await import("../src/lib/theme-storage.ts");
const fonts = await import("../src/lib/font-storage.ts");
const secretStore = await import("../src/lib/secret-store.ts");
await secretStore.loadSecrets();

const TOKENS =
  "canvas surface elevated raised ink ink-muted ink-subtle edge edge-soft accent accent-soft danger";
const theme = (id: string, name = id, css = "") =>
  ({
    id: `user:${id}`,
    name,
    blurb: "",
    swatch: ["#000000", "#111111", "#222222"],
    tokens: Object.fromEntries(TOKENS.split(" ").map((token) => [`--color-${token}`, "#000000"])),
    css,
  }) as unknown as CustomTheme;

const stored = async (): Promise<CustomTheme[]> =>
  JSON.parse((await themeKvRead("custom-themes")) ?? "[]");
const looks = async () => (await stored()).map((t) => `${t.name}: ${t.css}`).sort();

/** The PC the backup goes to: `mine` are the themes it has. */
async function otherPc(mine: CustomTheme[]) {
  localStorage.clear();
  for (const t of themes.getCustomThemes()) themes.removeCustomTheme(t.id);
  for (const t of mine) themes.saveCustomTheme(t);
  await themeKvPut("custom-themes", JSON.stringify(mine));
}
/** As a file: written, picked and read again. */
async function backupFile(sections?: Parameters<typeof buildBackup>[0]) {
  localStorage.setItem("harbor.queue.v1", '["mine"]');
  const parsed = parseBackup(JSON.stringify(await buildBackup(sections)));
  assert.ok(parsed.ok);
  return parsed.backup;
}

test.beforeEach(async () => {
  secrets = {};
  refuses = false;
  await otherPc([]);
});

test("self-made themes come back from a backup", async () => {
  await otherPc([theme("mine", "Mine", "a{}"), theme("second", "Second")]);
  const backup = await backupFile();
  await otherPc([]);
  await applyBackup(backup);
  assert.deepEqual(await looks(), ["Mine: a{}", "Second: "]);
  assert.equal(localStorage.getItem(THEMES), null, "big themes do not fill the browser storage");
});

test("themes that are only on this PC stay, and a changed one is kept beside the restored one", async () => {
  await otherPc([theme("mine", "Mine", "then"), theme("same", "Same")]);
  const backup = await backupFile();
  await otherPc([theme("mine", "Mine", "now"), theme("same", "Same"), theme("new", "New")]);
  await applyBackup(backup);
  const after = ["Mine (2): now", "Mine: then", "New: ", "Same: "];
  assert.deepEqual(await looks(), after);
  assert.equal((await stored()).find((t) => t.id === "user:mine")?.css, "then");
  assert.equal(new Set((await stored()).map((t) => t.id)).size, 4);
  assert.deepEqual(themes.getCustomThemes(), await stored(), "the open page has them as well");

  await applyBackup(backup);
  assert.deepEqual(await looks(), after, "a second time adds nothing");
});

test("old backups: one without themes leaves them alone, one from the browser storage still counts", async () => {
  const old = { format: "harbor-backup", version: 1, app: "old", exportedAt: "" };
  await otherPc([theme("mine", "Mine")]);
  await applyBackup({ ...old, data: { "harbor.theme-client-id": "made-up" } });
  assert.deepEqual(await looks(), ["Mine: "]);
  await applyBackup({ ...old, data: { [THEMES]: JSON.stringify([theme("old", "Old")]) } });
  assert.deepEqual(await looks(), ["Mine: ", "Old: "]);
});

test("a backup without the theme section holds no themes", async () => {
  await otherPc([theme("mine")]);
  assert.deepEqual(Object.keys((await backupFile(["miscState"])).data), ["harbor.queue.v1"]);
});

test("uploaded fonts come back from a backup, and one that is there is left alone", async () => {
  await fonts.saveFontData("f1", "data:font/ttf;base64,AAAA");
  await fonts.saveFontData("f2", "data:font/ttf;base64,BBBB");
  await fonts.saveFontData("f3", "data:font/ttf;base64,DDDD");
  await otherPc([theme("mine")]);
  const backup = await backupFile();
  await fonts.deleteFontData("f1");
  await fonts.deleteFontData("f3");
  await fonts.saveFontData("f2", "data:font/ttf;base64,CCCC");
  await applyBackup(backup);
  assert.deepEqual(
    await Promise.all(["f1", "f2", "f3"].map(fonts.loadFontData)),
    ["AAAA", "CCCC", "DDDD"].map((data) => `data:font/ttf;base64,${data}`),
  );
});

test("settings that name an uploaded font bring it along, and no other one", async () => {
  await otherPc([theme("mine")]);
  await fonts.saveFontData("named", "data:font/ttf;base64,AAAA");
  await fonts.saveFontData("spare", "data:font/ttf;base64,BBBB");
  const named = [{ id: "named", name: "Mine", format: "truetype" }];
  localStorage.setItem(
    "harbor.settings",
    JSON.stringify({ customFonts: named, subFontFamily: "custom:named" }),
  );
  const settings = await backupFile(["settings"]);
  assert.deepEqual(Object.keys(settings.fonts ?? {}), ["named"]);
  assert.equal(THEMES in settings.data, false);
  assert.equal((await backupFile(["miscState"])).fonts, undefined);
  await fonts.deleteFontData("named");
  await applyBackup(settings);
  assert.equal(await fonts.loadFontData("named"), "data:font/ttf;base64,AAAA");
  for (const id of ["named", "spare"]) await fonts.deleteFontData(id);
  localStorage.removeItem("harbor.settings");
});

test("the copy before an update leaves out the largest fonts when it gets too large", async () => {
  await otherPc([theme("mine", "Mine")]);
  for (const id of ["f1", "f2", "f3"]) await fonts.deleteFontData(id);
  await fonts.saveFontData("small", "s".repeat(1_000));
  await fonts.saveFontData("large", "l".repeat(40_000));
  localStorage.setItem("harbor.queue.v1", '["é"]');
  const read = async (most?: number) => {
    const text = await buildSafetyCopy(most);
    if (most) assert.ok(Buffer.byteLength(text) <= most, `${Buffer.byteLength(text)} of ${most}`);
    const parsed = parseBackup(text);
    assert.ok(parsed.ok);
    const { data, fonts = {} } = parsed.backup;
    return [data["harbor.queue.v1"], THEMES in data, Object.keys(fonts).sort()];
  };
  const all = Buffer.byteLength(await buildSafetyCopy());
  assert.deepEqual(await read(), ['["é"]', true, ["large", "small"]]);
  assert.deepEqual(await read(all), ['["é"]', true, ["large", "small"]], "all of it fits exactly");
  assert.deepEqual(await read(all - 1), ['["é"]', true, ["small"]]);
  assert.deepEqual(await read(all - 41_000), ['["é"]', true, []]);
  await fonts.deleteFontData("small");
  await fonts.deleteFontData("large");
});

test("music sign-ins come back to where the native side looks for them", async () => {
  // The page knew the first one when it started, the others came later.
  secrets = { [SPOTIFY]: "made-up", [NAVIDROME]: "made-up too", [TRAKT]: "another window's" };
  const backup = await backupFile(["sessions"]);
  assert.deepEqual(Object.keys(backup.data).sort(), [SPOTIFY, NAVIDROME]);
  backup.data[TRAKT] = "from the backup";
  localStorage.clear();
  secrets = {};
  await applyBackup(backup);
  assert.deepEqual(Object.keys(localStorage).filter(native), []);
  assert.deepEqual(only(secrets, native), { [SPOTIFY]: "made-up", [NAVIDROME]: "made-up too" });
  assert.deepEqual(handed.sort(), [SPOTIFY, NAVIDROME]);
  assert.equal(sectionOf(SPOTIFY), sectionOf(TRAKT), "chosen and marked like the other sign-ins");
});

test("a music sign-in that cannot be written is named, after the rest was restored", async () => {
  secrets = { [NAVIDROME]: "made-up" };
  const backup = await backupFile(["sessions", "miscState"]);
  secrets = {};
  localStorage.clear();
  refuses = true;
  await assert.rejects(applyBackup(backup), new RegExp(NAVIDROME.replaceAll(".", "\\.")));
  assert.equal(localStorage.getItem("harbor.queue.v1"), '["mine"]');
  assert.deepEqual(Object.keys(localStorage).filter(native), []);
});

test("a music sign-in an older restore left in the browser storage is cleared at the start", async () => {
  localStorage.setItem(SPOTIFY, "left behind");
  const fresh: typeof secretStore = await import(`../src/lib/secret-store.ts?start=${"again"}`);
  await fresh.loadSecrets();
  assert.equal(localStorage.getItem(SPOTIFY), null);
  assert.deepEqual(secrets, {});
});

const scripted = (id: string, js: string, more: Partial<CustomTheme> = {}) => ({
  ...theme(id),
  js,
  ...more,
});
const runs = async (id: string) =>
  consent.canRunThemeJs((await stored()).find((t) => t.id === `user:${id}`)!);

test("the script of a theme from somebody's backup waits for a yes", async () => {
  await otherPc([scripted("gift", "gift()")]);
  const allowed = scripted("other", "other()", { origin: "imported" });
  themes.saveCustomTheme(allowed);
  consent.grantThemeJsConsent(allowed);
  const backup = await backupFile();
  assert.equal(await runs("gift"), true, "the one who made it is not asked");
  await otherPc([]);
  consent.revokeThemeJsConsent("user:other");
  await applyBackup({
    ...backup,
    data: { ...backup.data, [consent.THEME_JS_CONSENT_KEY]: JSON.stringify({ "user:gift": "x" }) },
  });
  assert.equal(await runs("gift"), false);
  assert.equal(await runs("other"), false, "the yes was given on another PC");
  assert.equal(backup.data[consent.THEME_JS_CONSENT_KEY], undefined);
  const asked = (await stored()).find((t) => t.id === "user:gift")!;
  consent.grantThemeJsConsent(asked);
  assert.equal(await runs("gift"), true);
});

test("a script that waits here is not let in by a second theme that has it", async () => {
  await otherPc([scripted("twin", "twin()")]);
  const backup = await backupFile();
  await otherPc([scripted("waiting", "twin()", { origin: "imported" })]);
  await applyBackup(backup);
  assert.equal(await runs("twin"), false);
});

test("a script that runs here already goes on after a restore, a changed one waits", async () => {
  const allowed = scripted("allowed", "a()", { origin: "imported" });
  const mine = [scripted("made", "m()"), allowed, scripted("changed", "then()")];
  await otherPc(mine);
  consent.grantThemeJsConsent(allowed);
  const backup = await backupFile();
  await otherPc([mine[0], { ...allowed, name: "renamed" }, scripted("changed", "now()")]);
  await applyBackup(backup);
  assert.equal(await runs("made"), true);
  assert.equal(await runs("allowed"), true);
  assert.equal(await runs("changed"), false);
  const beside = (await stored()).filter((t) => t.name.endsWith("(2)"));
  assert.deepEqual(
    beside.map((t) => [t.name, consent.canRunThemeJs(t)]),
    [
      ["renamed (2)", true],
      ["changed (2)", true],
    ],
  );
  await applyBackup(backup);
  assert.equal((await stored()).length, 5, "a second time adds nothing");
});
