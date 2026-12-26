import assert from "node:assert/strict";
import test from "node:test";
import "./_localstorage-stub.ts";
import { patchFromPrefs, readFields } from "../src/lib/settings-sync/fields.ts";
import { DEFAULT } from "../src/lib/settings/defaults.ts";
import { parseStoredSettings } from "../src/lib/settings/load.ts";
import type { Settings } from "../src/lib/settings/types.ts";
import { DEFAULT_CUSTOM_COLORS, getThemeById, type ThemeSettings } from "../src/lib/theme.ts";
import {
  answerNewLook,
  goBackToOldLook,
  newLookCard,
  putOnLook,
  SETUP_LOOKS,
  tryNewLook,
} from "../src/lib/pick-a-look.ts";

const WALLPAPER = "data:image/png;base64,b3duIHBpY3R1cmU=";
const OWN: ThemeSettings = {
  preset: "custom",
  customColors: { ...DEFAULT_CUSTOM_COLORS, accent: "#123456" },
  backgroundImage: WALLPAPER,
  backgroundDim: 0.4,
  fontPair: "plex",
  customFontId: "my-font",
};
const CLASSIC: ThemeSettings = { ...OWN, preset: "cool-grey", backgroundImage: null };
const FREE = { home: true, kid: false, television: false, phone: false, update: false };
const having = (patch: Partial<Settings>): Settings => ({ ...DEFAULT, theme: CLASSIC, ...patch });
const after = (s: Settings, patch: Partial<Settings>): Settings => ({ ...s, ...patch });

test("setup offers today's look first, then the new one, and light ones among the first four", () => {
  const ids = SETUP_LOOKS.map(({ id }) => id as string);
  assert.deepEqual(ids.slice(0, 2), ["cool-grey", "harbor"]);
  assert.equal(new Set(ids).size, 12);
  for (const id of ["cool-grey", "minui", "kawaii", "aurora"]) assert.ok(ids.includes(id), id);
  assert.ok(ids.slice(0, 4).includes("minui"));
  for (const look of SETUP_LOOKS) assert.ok(look.previewImage, `${look.name} has a picture`);
});

test("another look leaves the own colours, picture, font and dimming alone", () => {
  for (const { id } of SETUP_LOOKS)
    assert.deepEqual(putOnLook(OWN, id), { ...OWN, preset: id }, id);
});

test("a background that came with a look goes with it", () => {
  const image = getThemeById("aurora")!.background!.image;
  const aurora = { ...CLASSIC, preset: "aurora" as never, backgroundImage: image };
  assert.equal(putOnLook(aurora, "harbor").backgroundImage, null);
});

test("a look with a background of its own is dimmed as it wants, and only where that shows", () => {
  assert.equal(putOnLook(CLASSIC, "aurora" as never).backgroundDim, 0);
  assert.equal(putOnLook(OWN, "aurora" as never).backgroundDim, 0.4);
  assert.equal(putOnLook(CLASSIC, "nord").backgroundDim, 0.4);
});

test("the look one has on already stays exactly as it is", () => {
  const image = getThemeById("aurora")!.background!.image;
  const aurora = { ...OWN, preset: "aurora" as never, backgroundImage: image, backgroundDim: 0.2 };
  assert.equal(putOnLook(aurora, "aurora" as never), aurora);
});

test("the card is offered once, on Home, to who has another look on", () => {
  assert.equal(newLookCard(having({}), FREE), "offer");
  assert.equal(newLookCard(having({ newLookAnswered: true }), FREE), null);
  assert.equal(newLookCard(having({}), { ...FREE, home: false }), null);
  assert.equal(newLookCard(having({ theme: { ...CLASSIC, preset: "harbor" } }), FREE), null);
  assert.equal(newLookCard(having({ harborMenuKnown: true }), FREE), null, "had it on before");
});

test("no card for a child, on a television, on a phone or beside the update card", () => {
  for (const place of ["kid", "television", "phone", "update"] as const) {
    assert.equal(newLookCard(having({}), { ...FREE, [place]: true }), null, place);
    const trying = after(having({}), tryNewLook(having({})));
    assert.equal(newLookCard(trying, { ...FREE, [place]: true }), null, `${place}, trying`);
  }
});

test("while one tries the look on, the card is on every page, also after a restart", () => {
  const trying = after(having({}), tryNewLook(having({})));
  assert.equal(trying.theme.preset, "harbor");
  assert.equal(newLookCard(trying, { ...FREE, home: false }), "trying");
  const restarted = parseStoredSettings(JSON.stringify(trying)).settings;
  assert.equal(newLookCard(restarted, FREE), "trying");
});

test("going back gives everything back that was on", () => {
  for (const theme of [OWN, CLASSIC, { ...CLASSIC, preset: "aurora" as never }]) {
    const before = having({ theme, customCss: "a{}", customJs: "1", customHtml: "<i>" });
    const trying = after(before, tryNewLook(before));
    const back = after(trying, goBackToOldLook(trying));
    assert.deepEqual(back.theme, theme);
    assert.deepEqual([back.customCss, back.customJs, back.customHtml], ["a{}", "1", "<i>"]);
    assert.equal(newLookCard(back, FREE), null);
    assert.equal(back.lookBeforeTrying, null);
  }
});

test("what one changes while trying the look on stays after going back", () => {
  const before = having({});
  const trying = after(before, tryNewLook(before));
  const changed = after(trying, { theme: { ...trying.theme, backgroundImage: WALLPAPER } });
  const back = after(changed, goBackToOldLook(changed));
  assert.equal(back.theme.preset, "cool-grey");
  assert.equal(back.theme.backgroundImage, WALLPAPER);
});

test("keeping the look, or closing the card, leaves it on and asks no more", () => {
  const before = having({});
  const kept = after(after(before, tryNewLook(before)), answerNewLook());
  assert.equal(kept.theme.preset, "harbor");
  assert.equal(newLookCard(kept, FREE), null);
  assert.equal(kept.lookBeforeTrying, null);
});

test("whoever picks yet another look in Settings has decided", () => {
  const trying = after(having({}), tryNewLook(having({})));
  const other = after(trying, { theme: { ...trying.theme, preset: "nord" } });
  assert.equal(newLookCard(other, FREE), null);
});

test("the answer goes to the other computers of a person, the way back stays here", () => {
  const trying = after(having({}), tryNewLook(having({})));
  const fields = readFields(after(trying, { newLookAnswered: true }), "platform").fields;
  assert.equal(fields.newLookAnswered, true);
  assert.ok(!("lookBeforeTrying" in fields));
  assert.ok(!("lookBeforeTrying" in readFields(trying, "shared").fields));
  const patch = patchFromPrefs(having({}), { v: 1, fields }, "platform");
  assert.equal(patch.newLookAnswered, true);
});

test("both marks are stored, and broken ones count as not there", () => {
  const load = (blob: object) => parseStoredSettings(JSON.stringify(blob)).settings;
  assert.deepEqual([DEFAULT.newLookAnswered, DEFAULT.lookBeforeTrying], [false, null]);
  assert.equal(load({ newLookAnswered: true }).newLookAnswered, true);
  assert.equal(load({ newLookAnswered: "yes" }).newLookAnswered, false);
  for (const known of ["nord", "custom", "user:mine"])
    assert.equal(load({ lookBeforeTrying: known }).lookBeforeTrying, known);
  for (const broken of [7, "", "no-such-look", {}])
    assert.equal(load({ lookBeforeTrying: broken }).lookBeforeTrying, null);
});

// The texts of the looks are not written in a t() call, where i18n-coverage would find them.
test("every look is described in all languages", async () => {
  const { LANGUAGES } = await import("../src/lib/i18n/languages.ts");
  assert.equal(LANGUAGES.length, 16);
  for (const { code } of LANGUAGES) {
    const file = `../src/lib/i18n/locales/${code}/theme-harbor.ts`;
    const words: Record<string, string> = (await import(file)).default;
    for (const { name, blurb } of SETUP_LOOKS) assert.ok(words[blurb], `${code}: ${name}`);
  }
});
