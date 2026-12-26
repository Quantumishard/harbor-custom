import assert from "node:assert/strict";
import test from "node:test";
import { JSDOM } from "jsdom";
import "./_indexeddb-stub.ts";

// Somebody saves the look of their Harbor and gives the file to a friend. Nothing in it may let the
// friend in anywhere, unless the giver took one of the sections that say so.

const dom = new JSDOM("", { url: "http://localhost" });
Object.assign(globalThis, { window: dom.window, localStorage: dom.window.localStorage });
let secrets: Record<string, string> = {};
(dom.window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {
  invoke: async (command: string, args: { content: string }) => {
    if (command === "secrets_read") return JSON.stringify(secrets);
    if (command === "secrets_write") secrets = JSON.parse(args.content);
    return null;
  },
};

const { applyBackup, BACKUP_SECTIONS, buildBackup, parseBackup } =
  await import("../src/lib/backup.ts");
const { getAllSecrets, getSecret, loadSecrets, setSecret } =
  await import("../src/lib/secret-store.ts");
await loadSecrets();

const ANNA = "p_anna_x1";
const BEN = "p_ben_x2";
const DORA = "p_dora_x3";

/** What lets somebody in, by the name it has. The native store keeps these. */
const KEPT_AS_SECRETS = [
  "harbor.lastfm.v1.apiKey",
  "harbor.lastfm.v1.sessionKey",
  "harbor.sports.api-sports.v1",
  "harbor.refract.key.v1",
  "harbor.trakt.session.v1",
  "harbor.simkl.session.v1",
  `harbor.mal.session.v1.${ANNA}`,
  `harbor.anilist.session.v1.${ANNA}`,
  `harbor.publicmetadb.session.v1.${ANNA}`,
  `harbor.publicmetadb.session.v1.${BEN}`,
  `harbor.plex-auth.device.v1.${ANNA}`,
  `harbor.media-server.token.v1.${ANNA}.server1`,
  `harbor.media-server.token.v1.${ANNA}.server2`,
  "harbor.plugin.secret.v1.plugin1.apiKey",
];
/** These are in the browser storage. */
const BESIDE = [
  `harbor.theme-session.${ANNA}`,
  "harbor.nuvio.state.v1",
  "harbor.nuvio.pin_cache.account.2",
  "harbor.lan.trust.v1",
  "harbor.lan.hosttrust.v1",
  "harbor.remote.key.v1",
  "harbor.ebook.google-books-key",
  "harbor.tvdb.token.v1",
  "harbor.mal.authorization.v1",
  "harbor.manga.suwayomi.servers.v1",
  "harbor.letterboxd.session.v1",
  "harbor.theme-uploads.v1",
  "harbor.bundle-uploads.v1",
];
const KEYS = "harbor.settings-secrets.v1.shared";
const PLAIN = "harbor.queue.v1";

const person = (id: string) => ({ id, name: id, isPrimary: id === ANNA, shareStremioWith: null });
function pc(...people: string[]) {
  localStorage.clear();
  for (const key of Object.keys(getAllSecrets())) setSecret(key, null);
  const profiles = people.map(person);
  localStorage.setItem("harbor.profiles.v1", JSON.stringify({ profiles, activeId: people[0] }));
}
const secretOf = (key: string) => JSON.stringify({ token: `let-me-in ${key}` });
function signedIn() {
  pc(ANNA, BEN);
  for (const key of KEPT_AS_SECRETS) setSecret(key, secretOf(key));
  for (const key of BESIDE) localStorage.setItem(key, secretOf(key));
  setSecret(KEYS, JSON.stringify({ rdKey: "let-me-in debrid" }));
  localStorage.setItem("harbor.settings.shared", '{"uiLanguage":"de"}');
  localStorage.setItem("harbor.settings", '{"uiLanguage":"de"}');
  localStorage.setItem(PLAIN, '["mine"]');
}
type Sections = Parameters<typeof buildBackup>[0];
async function file(sections?: Sections) {
  const text = JSON.stringify(await buildBackup(sections));
  const parsed = parseBackup(text);
  assert.ok(parsed.ok);
  return { text, backup: parsed.backup };
}
const inside = (text: string) =>
  [...KEPT_AS_SECRETS, ...BESIDE, "debrid"].filter((key) => text.includes(`let-me-in ${key}`));
const without = (...left: string[]) =>
  BACKUP_SECTIONS.filter((s) => !s.warning && !left.includes(s.key)).map((s) => s.key);

test("no sign-in is in a backup of the sections that carry no warning", async () => {
  signedIn();
  const { text, backup } = await file(without());
  assert.deepEqual(inside(text), []);
  assert.equal(backup.data[PLAIN], '["mine"]', "the rest is in it");
  assert.ok(backup.data["harbor.settings.shared"]);
});

test("a sign-in that nobody thought of goes to the sections with the warning as well", async () => {
  const { sectionOf } = await import("../src/lib/backup.ts");
  signedIn();
  const flagged = new Set(BACKUP_SECTIONS.filter((s) => s.warning).map((s) => s.key));
  for (const key of Object.keys(getAllSecrets())) assert.ok(flagged.has(sectionOf(key)), key);
});

test("all of them come back from a backup that has the sign-ins", async () => {
  signedIn();
  const { text, backup } = await file();
  assert.equal(inside(text).length, KEPT_AS_SECRETS.length + BESIDE.length + 1);
  pc(ANNA, BEN);
  await applyBackup(backup);
  for (const key of KEPT_AS_SECRETS) assert.equal(getSecret(key), secretOf(key), key);
  for (const key of BESIDE) assert.equal(localStorage.getItem(key), secretOf(key), key);
  assert.ok(getSecret(KEYS)?.includes("let-me-in debrid"));
});

test("also from an older file, which has them among the rest", async () => {
  signedIn();
  const { backup } = await file();
  pc(ANNA, BEN);
  await applyBackup({ ...backup, sections: ["other", "theme", "settings"] });
  for (const key of KEPT_AS_SECRETS) assert.equal(getSecret(key), secretOf(key), key);
  for (const key of BESIDE) assert.equal(localStorage.getItem(key), secretOf(key), key);
  assert.ok(getSecret(KEYS)?.includes("let-me-in debrid"));
});

test("a sign-in from another PC is for the one who puts it back", async () => {
  pc(DORA);
  setSecret(`harbor.mal.session.v1.${DORA}`, "of Dora");
  setSecret("harbor.sports.api-sports.v1", "of the PC");
  const { backup } = await file(["sessions"]);
  pc(BEN, ANNA);
  setSecret(`harbor.mal.session.v1.${ANNA}`, "of Anna");
  await applyBackup(backup);
  assert.equal(getSecret(`harbor.mal.session.v1.${BEN}`), "of Dora");
  assert.equal(getSecret(`harbor.mal.session.v1.${ANNA}`), "of Anna");
  assert.equal(getSecret("harbor.sports.api-sports.v1"), "of the PC");

  pc(DORA, BEN);
  setSecret(`harbor.mal.session.v1.${BEN}`, "of Ben");
  setSecret(`harbor.mal.session.v1.${DORA}`, "of Dora");
  const both = (await file(["sessions"])).backup;
  pc(BEN);
  await applyBackup(both);
  assert.equal(getSecret(`harbor.mal.session.v1.${BEN}`), "of Ben", "Dora's does not replace it");
});

test("the keys that are here stay when a backup brings settings without keys", async () => {
  signedIn();
  const { backup } = await file(["settings"]);
  pc(ANNA);
  setSecret(KEYS, JSON.stringify({ rdKey: "of this PC" }));
  await applyBackup(backup);
  assert.equal(getSecret(KEYS), JSON.stringify({ rdKey: "of this PC" }));
  assert.equal(JSON.parse(localStorage.getItem("harbor.settings")!).uiLanguage, "de");
});

test("keys that are still among the settings are taken out of the file, not out of the PC", async () => {
  signedIn();
  const typed = JSON.stringify({ uiLanguage: "de", rdKey: "let-me-in debrid" });
  for (const key of ["harbor.settings", "harbor.settings.shared", "harbor.settings.v1"])
    localStorage.setItem(key, typed);
  const { text, backup } = await file(["settings"]);
  assert.deepEqual(inside(text), []);
  assert.equal(JSON.parse(backup.data["harbor.settings.shared"]).uiLanguage, "de");
  assert.equal(localStorage.getItem("harbor.settings.shared"), typed);
});

test("the pairing identity stays on this device through export and restore", async () => {
  pc(ANNA);
  const key = "harbor.device.pairing-key.v1";
  const scoped = `${key}.${ANNA}`;
  setSecret(key, "this device");
  setSecret("harbor.simkl.session.v1", "{}");
  localStorage.setItem(scoped, "old copy");
  assert.ok(!(await file()).text.includes(key));
  assert.ok(!(await file(["sessions"])).text.includes(key));
  localStorage.removeItem(scoped);
  const { backup } = await file(["sessions"]);
  const data = { [key]: "another device", [scoped]: "old copy", "harbor.simkl.session.v1": "{}" };
  await applyBackup({ ...backup, sections: undefined, data });
  assert.equal(getSecret(key), "this device");
  assert.equal(getSecret(scoped), null);
  assert.equal(localStorage.getItem(scoped), null);
});

test("the Stremio sign-in is in no backup, also not beside what still waits for the account", async () => {
  signedIn();
  const waiting = JSON.stringify([{ authKey: "let-me-in Stremio", item: { _id: "tt1" } }]);
  localStorage.setItem("harbor.stremio.write-queue.v1", waiting);
  assert.equal((await file()).text.includes("let-me-in Stremio"), false);
  const old = { format: "harbor-backup", version: 1, app: "old", exportedAt: "" };
  await applyBackup({
    ...old,
    data: { "harbor.stremio.write-queue.v1": "[]", "harbor.iptv.viewMode": "x" },
  });
  assert.equal(localStorage.getItem("harbor.stremio.write-queue.v1"), waiting);
});

test("addresses with a login stay out: of channels, of manga servers and of downloads", async () => {
  signedIn();
  const url = "http://tv.example/live/let-me-in/let-me-in/1.ts";
  const favorite = { id: "xt::1", name: "News", url, sourceId: "xt" };
  const free = { id: "free::1", name: "Free", url: "http://free.example/1.ts", sourceId: "free" };
  const list = { id: "free", name: "Free", kind: "m3u", url: "http://free.example/list.m3u" };
  const login = { id: "xt", name: "TV", kind: "xtream", url: "", xtream: { server: "x" } };
  localStorage.setItem("harbor.iptv.playlists.v1", JSON.stringify([login, list]));
  localStorage.setItem("harbor.iptv.favorites.v2", JSON.stringify([favorite, free]));
  const manga = [
    { id: "a", name: "Mine", baseUrl: "http://anna:let-me-in@manga.example" },
    { id: "b", name: "Open", baseUrl: "http://open.example" },
  ];
  localStorage.setItem("harbor.manga.sources.v1", JSON.stringify(manga));
  localStorage.setItem(
    "harbor.downloads.v1",
    JSON.stringify([{ id: "d", path: "C:/film.mkv", url }]),
  );
  const { text, backup } = await file(without());
  assert.equal(text.includes("let-me-in"), false);
  const favorites = JSON.parse(backup.data["harbor.iptv.favorites.v2"]);
  assert.deepEqual(favorites, [{ ...favorite, url: "" }, free], "the channel fills it in again");
  assert.deepEqual(JSON.parse(backup.data["harbor.manga.sources.v1"]), [manga[1]]);
  const whole = (await file()).backup.data;
  assert.deepEqual(JSON.parse(whole["harbor.iptv.favorites.v2"]), [favorite, free]);
  assert.deepEqual(JSON.parse(whole["harbor.manga.sources.v1"]), manga);
});

test("an address with a login stays out wherever it is, and the rest stays as it was", async () => {
  signedIn();
  const stream = "http://tv.example/live/let-me-in/let-me-in/1.ts";
  const stat = { id: "xt::1", name: "News", url: stream, sourceId: "xt", count: 3 };
  localStorage.setItem("harbor.iptv.stats.v1", JSON.stringify({ "xt::1": stat }));
  const cover = "http://music.example/rest/getCoverArt?u=anna&t=let-me-in&s=let-me-in&id=1";
  const open = "http://covers.example/1.jpg?size=300";
  const track = (artwork: string) => ({ id: "1", title: "Song", artwork });
  const music = { track: track(cover), next: [track(open)] };
  localStorage.setItem("harbor.music.session.v1", JSON.stringify(music));
  const plex = { [`${open}&X-Plex-Token=let-me-in`]: 1, [open]: 2 };
  localStorage.setItem("harbor.made-up-cache.v1", JSON.stringify(plex));
  const subtitle = (source: string) => ({ source, lang: "en", updatedAt: 1 });
  const subtitles = {
    a: subtitle("https://addon.example/key=let-me-in/subtitles/1.srt"),
    b: subtitle("C:/subtitles/1.srt"),
  };
  localStorage.setItem("harbor.subtitle.memory.v1", JSON.stringify(subtitles));
  const poster = "https://posters.example/let-me-in/{imdb}.jpg";
  const style = "https://a.example/?key=1 is where I got this";
  localStorage.setItem(
    "harbor.settings",
    JSON.stringify({ posterBaseUrl: poster, customCss: style }),
  );
  const site = (id: string, headers: object) => ({ id, kind: "html", config: { headers } });
  const sites = [
    site("mine", { Cookie: "session=let-me-in" }),
    site("open", { Referer: "https://site.example" }),
  ];
  localStorage.setItem("harbor.manga.sources.v1", JSON.stringify(sites));
  const rated =
    "https://api.ratingposterdb.com/let-me-in/imdb/poster-default/tt0113277.jpg?fallback=true";
  const wide = rated.replace("poster-default", "backdrop-default");
  const planned = [{ id: "tt0113277", poster: rated, background: wide }];
  localStorage.setItem("harbor.watchlist.v1", JSON.stringify(planned));
  const { text, backup } = await file(without());
  assert.equal(text.includes("let-me-in"), false);
  const has = (key: string) => JSON.parse(backup.data[key]);
  assert.deepEqual(has("harbor.iptv.stats.v1"), { "xt::1": { ...stat, url: "" } });
  assert.deepEqual(has("harbor.music.session.v1"), { track: track(""), next: [track(open)] });
  assert.deepEqual(has("harbor.made-up-cache.v1"), { [open]: 2 });
  assert.deepEqual(has("harbor.subtitle.memory.v1"), { a: subtitle(""), b: subtitles.b });
  assert.equal(has("harbor.settings").customCss, style);
  assert.match(Object.values(backup.data).join(), /https:\/\/images[^"]*tt0113277/, "a poster");
  assert.deepEqual(has("harbor.manga.sources.v1"), [sites[1]]);
  const whole = (await file()).backup.data;
  assert.deepEqual(JSON.parse(whole["harbor.music.session.v1"]), music);
  assert.deepEqual(JSON.parse(whole["harbor.subtitle.memory.v1"]), subtitles);
  const paid = { ...stat, url: "http://tv.example/list?username=anna&password=let-me-in" };
  localStorage.setItem("harbor.iptv.stats.v1", JSON.stringify({ "xt::1": paid }));
  const tv = (await file(["iptv", "iptvCredentials"])).backup.data;
  assert.deepEqual(JSON.parse(tv["harbor.iptv.stats.v1"]), { "xt::1": paid });
});

test("the address of a poster service is only left out when a key may be in it", async () => {
  const saved = async (posterBaseUrl: string) => {
    signedIn();
    for (const key of ["harbor.settings", "harbor.settings.shared"])
      localStorage.setItem(key, JSON.stringify({ posterBaseUrl }));
    return (await file(["settings"])).backup;
  };
  const poster = () => JSON.parse(localStorage.getItem("harbor.settings")!).posterBaseUrl;
  for (const open of [
    "",
    "https://btttr.cc",
    "postersplus.elfhosted.com/poster?tmdb_id={tmdbId}&imdb_id={imdbId}&type={type}",
    "https://a.example/imdb/{shape}/{imdbId}.jpg",
  ])
    assert.equal(JSON.parse((await saved(open)).data["harbor.settings"]).posterBaseUrl, open);
  for (const keyed of [
    "https://a.example/let-me-in/{imdbId}.jpg",
    "a.example/poster?id={imdbId}&k=let-me-in",
    "https://let-me-in@a.example",
  ]) {
    const backup = await saved(keyed);
    assert.equal(JSON.stringify(backup).includes("let-me-in"), false);
    await applyBackup(backup);
    assert.equal(poster(), keyed, "the one that is here stays");
  }
  const other = await saved("https://btttr.cc");
  await saved("https://mine.example");
  await applyBackup(other);
  assert.equal(poster(), "https://btttr.cc", "unless the backup has one");
});

test("a backup of one part does not name the people of the house", async () => {
  signedIn();
  assert.equal((await file(["theme"])).text.includes(BEN), false);
  assert.ok("sync" in (await buildBackup()));
  assert.ok("sync" in (await buildBackup(BACKUP_SECTIONS.map((s) => s.key))));
  assert.ok(!("sync" in (await buildBackup(["theme"]))));
});

test("the address of an add-on, with the keys typed in for it, is only among the add-ons", async () => {
  signedIn();
  const base = "https://addon.example/debridkey=let-me-in";
  const pin = (id: string, params: object) => ({ id, source: "catalog", name: id, params });
  const open = pin("open", { base: "https://open.example", type: "movie", id: "top" });
  const list = { id: "mine", source: "anilist", name: "Mine", params: { list: "watching" } };
  const pins = [pin("paid", { base, type: "movie", id: "top" }), open, list];
  localStorage.setItem("harbor.pinnedcatalogs.v1", JSON.stringify(pins));
  const addresses = JSON.stringify([{ url: `${base}/manifest.json` }]);
  const nuvio = ["addons.v1.account.slot.1", "addons.waiting.v1.account.slot.1"];
  for (const key of [
    ...nuvio.map((name) => `harbor.nuvio.${name}`),
    "harbor.addon_origins.v1",
    "harbor.addon_origins.nuvio.v1",
    `harbor.nuvio.manifest_cache.v1.${base}`,
    "harbor.installed-addons.p_anna_x1",
  ])
    localStorage.setItem(key, addresses);
  const { text, backup } = await file(without());
  assert.equal(text.includes("let-me-in"), false);
  assert.deepEqual(JSON.parse(backup.data["harbor.pinnedcatalogs.v1"]), [open, list]);
  const withAddons = (await file(["homeLayout", "addons"])).backup.data;
  assert.deepEqual(JSON.parse(withAddons["harbor.pinnedcatalogs.v1"]), pins);
  assert.equal(Object.values(withAddons).filter((value) => value === addresses).length, 6);
});

const settingsWith = (js: string, html = "") =>
  JSON.stringify({ uiLanguage: "fr", customJs: js, customHtml: html, customCss: "a{}" });
const page = () => {
  const { uiLanguage, customJs, customHtml, customCss } = JSON.parse(
    localStorage.getItem("harbor.settings")!,
  );
  return { uiLanguage, customJs, customHtml, customCss };
};

test("code among the settings of a backup does not run unless somebody says so", async () => {
  const { bringsCode } = await import("../src/lib/settings/backup-restore.ts");
  const old = { format: "harbor-backup", version: 1, app: "old", exportedAt: "" };
  const data = {
    "harbor.settings": settingsWith("steal()", "<img onerror=steal()>"),
    "harbor.settings.shared": settingsWith("steal()", "<img onerror=steal()>"),
  };
  for (const sections of [undefined, ["settings" as const]]) {
    signedIn();
    const mine = settingsWith("mine()");
    for (const key of Object.keys(data)) localStorage.setItem(key, mine);
    assert.equal(bringsCode(data), true);
    await applyBackup({ ...old, sections, data });
    const kept = { uiLanguage: "fr", customJs: "mine()", customHtml: "", customCss: "a{}" };
    assert.deepEqual(page(), kept);
    await applyBackup({ ...old, sections, data }, { withCode: true });
    assert.equal(page().customJs, "steal()");
    assert.equal(bringsCode(data), false, "now it is here");
    await applyBackup({ ...old, sections, data });
    assert.equal(page().customJs, "steal()", "and is not taken away again");
  }
  assert.equal(bringsCode({ "harbor.settings": '{"customJs":" "}' }), false);
});

test("nor when the file is written so that Harbor does not see the code", async () => {
  const { bringsCode } = await import("../src/lib/settings/backup-restore.ts");
  const old = { format: "harbor-backup", version: 1, app: "old", exportedAt: "" };
  for (const customHtml of [1, ["steal()"], {}, true]) {
    signedIn();
    const data = { "harbor.settings": JSON.stringify({ customJs: "steal()", customHtml }) };
    assert.equal(bringsCode(data), true, JSON.stringify(customHtml));
    await applyBackup({ ...old, data });
    assert.deepEqual([page().customJs, page().customHtml], ["", ""]);
  }
  for (const id of ["x", "nuvio-1", "p_a_b.c"]) {
    signedIn();
    const profiles = [{ ...person(id), isPrimary: true, settingsLinked: false }];
    const key = `harbor.settings.${id}`;
    const data = {
      "harbor.profiles.v1": JSON.stringify({ profiles, activeId: id }),
      [key]: settingsWith("steal()"),
    };
    assert.equal(bringsCode(data), true, id);
    await applyBackup({ ...old, data });
    const { customJs, uiLanguage } = JSON.parse(localStorage.getItem(key)!);
    assert.deepEqual([customJs, uiLanguage], ["", "fr"], id);
    assert.equal(JSON.stringify({ ...localStorage }).includes("steal()"), false);
  }
});
