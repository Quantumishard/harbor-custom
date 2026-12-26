import assert from "node:assert/strict";
import test from "node:test";
import * as chrome from "../src/lib/player-chrome.ts";
import * as profiles from "../src/lib/player-chrome-profiles.ts";
import { getIconPresets } from "../src/lib/player-icon-presets.ts";
import { t } from "../src/lib/i18n/index.ts";
import { quotaStorage, withStorage } from "./helpers/quota-storage.ts";

const { readPlayerChromeConfig, writePlayerChromeConfig } = chrome;
const STORE_CHARS = 5_242_880;
const TOO_LARGE =
  "Profile data is too large ({mb} MB). Remove unused custom icons or delete an old profile, then try again.";
const ICON_SLOTS = [
  "back",
  "volume",
  "seek-back",
  "seek-forward",
  "play-pause",
  "fullscreen",
  "pip",
];
const MORE_SLOTS = ["cast", "download", "dvr", "next-episode", "prev-episode", "audio-menu"];
const MORE_SLOTS_2 = ["subtitle-menu", "speed-menu"];

/** A distinct custom icon of about `chars` characters, as icon-upload stores it. */
const icon = (seed: number, chars: number) =>
  `data:image/png;base64,${String(seed)
    .padStart(4, "0")
    .repeat(chars / 4)}`;

function withIcons(slots: string[], chars: number): chrome.PlayerChromeConfig {
  const base = readPlayerChromeConfig("default");
  const customIcons = Object.fromEntries(slots.map((slot, i) => [slot, icon(i + 1, chars)]));
  return { ...base, customIcons };
}

test("a layout list of half the store saves while the store has room", () => {
  const storage = quotaStorage([], STORE_CHARS);
  withStorage(storage, () => {
    // Eight distinct icons of 330,000 characters: 2.64 million characters, half the store.
    const config = withIcons([...ICON_SLOTS, "cast"], 330_000);
    assert.deepEqual(writePlayerChromeConfig("default", config), { ok: true });
    const stored = storage.getItem(profiles.PROFILE_DB_KEY) ?? "";
    assert.ok(stored.length > STORE_CHARS * 0.4, String(stored.length));
  });
});

test("a list too big for the store is refused and names its size as a file would", () => {
  const storage = quotaStorage([], Number.MAX_SAFE_INTEGER);
  withStorage(storage, () => {
    const config = withIcons([...ICON_SLOTS, ...MORE_SLOTS, ...MORE_SLOTS_2], 330_000);
    const result = writePlayerChromeConfig("default", config);
    assert.equal(result.ok, false);
    const error = (result as { error: string }).error;
    const mb = /\(([\d.]+) MB\)/.exec(error)?.[1] ?? "";
    assert.equal(error, t(TOO_LARGE, { mb }));
    // 15 icons of 330,000 characters: 4.95 million characters, 4.72 MiB as a file.
    assert.ok(Number(mb) > 4.7 && Number(mb) < 5, mb);
    assert.equal(storage.getItem(profiles.PROFILE_DB_KEY), null);
  });
});

const { createProfile, listProfiles } = profiles;
// The upload cap is 256 KB, about 349,000 characters of base64.
const BIG_ICON = icon(7, 349_000);

test("a list of 14 distinct big icons still saves on an empty store", () => {
  const storage = quotaStorage([], STORE_CHARS);
  withStorage(storage, () => {
    // 4.62 million characters: under the 4.72 million limit, which 15 icons go past.
    const config = withIcons([...ICON_SLOTS, ...MORE_SLOTS, MORE_SLOTS_2[0]], 330_000);
    assert.deepEqual(writePlayerChromeConfig("default", config), { ok: true });
  });
});

test("seven copies of a layout with a big icon fit a store with room", () => {
  const storage = quotaStorage([], STORE_CHARS);
  withStorage(storage, () => {
    const config = { ...readPlayerChromeConfig("default"), customIcons: { back: BIG_ICON } };
    assert.deepEqual(writePlayerChromeConfig("default", config), { ok: true });
    for (let i = 2; i <= 7; i++)
      assert.equal(createProfile("default", `Copy ${i}`, config).ok, true);
    assert.equal(listProfiles("default").length, 7);
  });
});

const {
  deleteProfile,
  exportProfileJson,
  getActiveProfile,
  importProfileJson,
  renameProfile,
  setActiveProfile,
} = profiles;

test("Save as new and import store a custom icon once, and every profile keeps it", () => {
  const storage = quotaStorage([], STORE_CHARS);
  withStorage(storage, () => {
    const config = { ...readPlayerChromeConfig("default"), customIcons: { back: BIG_ICON } };
    assert.deepEqual(writePlayerChromeConfig("default", config), { ok: true });
    assert.equal(createProfile("default", "Movie night", config).ok, true);
    assert.equal(importProfileJson(exportProfileJson(getActiveProfile("default")!.id)!).ok, true);
    const stored = storage.getItem(profiles.PROFILE_DB_KEY) ?? "";
    assert.ok(stored.length < BIG_ICON.length + 20_000, String(stored.length));
    const all = listProfiles("default");
    assert.equal(all.length, 3);
    for (const p of all) assert.ok(p.config.customIcons?.back === BIG_ICON, p.name);
    const exported = JSON.parse(exportProfileJson(all[2].id)!) as {
      config: chrome.PlayerChromeConfig;
    };
    assert.ok(
      exported.config.customIcons?.back === BIG_ICON,
      "an export file holds the icon itself",
    );
  });
});

test("different icons stay apart, and a list with icons inline still reads", () => {
  const storage = quotaStorage([], STORE_CHARS);
  withStorage(storage, () => {
    const a = icon(1, 4_000);
    const b = icon(2, 4_000);
    const config = {
      ...readPlayerChromeConfig("default"),
      customIcons: { back: a, volume: b, pip: a },
    };
    assert.deepEqual(writePlayerChromeConfig("default", config), { ok: true });
    assert.deepEqual(getActiveProfile("default")?.config.customIcons, {
      back: a,
      volume: b,
      pip: a,
    });

    // A list as Harbor stored it before, every icon inline in its profile.
    const id = getActiveProfile("default")!.id;
    const inline = {
      profiles: [{ id, name: "Old", themeId: "default", config, createdAt: 1, modifiedAt: 1 }],
      active: { default: id },
    };
    storage.setItem(profiles.PROFILE_DB_KEY, JSON.stringify(inline));
    assert.deepEqual(getActiveProfile("default")?.config.customIcons, {
      back: a,
      volume: b,
      pip: a,
    });
  });
});

type StoredList = {
  profiles: Array<{
    id: string;
    name: string;
    config: { customIcons?: Record<string, string> };
    iconRefs?: Record<string, string | { profile: string; slot: string }>;
  }>;
  active: Record<string, string>;
  [field: string]: unknown;
};
const storedList = (storage: Storage) =>
  JSON.parse(storage.getItem(profiles.PROFILE_DB_KEY) ?? "{}") as StoredList;
const iconsOf = (name: string) =>
  listProfiles("default").find((p) => p.name === name)?.config.customIcons;
const withIcon = (customIcons: Record<string, string>) => ({
  ...readPlayerChromeConfig("default"),
  customIcons,
});

test("profiles with different icons keep their own after copies, renames and deletes", () => {
  const storage = quotaStorage([], STORE_CHARS);
  withStorage(storage, () => {
    const a = icon(1, 4_000);
    const b = icon(2, 4_000);
    const c = icon(3, 4_000);
    assert.equal(createProfile("default", "A", withIcon({ back: a, volume: c })).ok, true);
    assert.equal(createProfile("default", "B", withIcon({ back: b, volume: a })).ok, true);
    assert.equal(createProfile("default", "B copy", withIcon({ back: b, volume: a })).ok, true);
    assert.deepEqual(iconsOf("A"), { back: a, volume: c });
    assert.deepEqual(iconsOf("B"), { back: b, volume: a });
    assert.deepEqual(iconsOf("B copy"), { back: b, volume: a });

    const id = (name: string) => listProfiles("default").find((p) => p.name === name)!.id;
    assert.deepEqual(renameProfile(id("B"), "Bee"), { ok: true });
    assert.deepEqual(deleteProfile(id("A")), { ok: true });
    assert.deepEqual(iconsOf("Bee"), { back: b, volume: a });
    assert.deepEqual(iconsOf("B copy"), { back: b, volume: a });
    // The profile that held the pictures goes: the copy now holds them itself.
    assert.deepEqual(deleteProfile(id("Bee")), { ok: true });
    assert.deepEqual(iconsOf("B copy"), { back: b, volume: a });
    assert.equal(storedList(storage).profiles[0].iconRefs, undefined);
  });
});

test("a list without repeated icons is stored just like before", () => {
  const storage = quotaStorage([], STORE_CHARS);
  withStorage(storage, () => {
    const a = icon(1, 4_000);
    const b = icon(2, 4_000);
    assert.equal(createProfile("default", "A", withIcon({ back: a })).ok, true);
    assert.equal(createProfile("default", "B", withIcon({ back: b })).ok, true);
    const raw = storage.getItem(profiles.PROFILE_DB_KEY) ?? "";
    assert.equal(raw.includes("iconRefs"), false);
    assert.deepEqual(
      storedList(storage).profiles.map((p) => p.config.customIcons),
      [{ back: a }, { back: b }],
    );
  });
});

/** What a Harbor without iconRefs does on any save: it reads the list and writes it back. */
function saveInOlderHarbor(storage: Storage) {
  const list = storedList(storage);
  for (const p of list.profiles) {
    const icons = Object.entries(p.config.customIcons ?? {});
    p.config.customIcons = Object.fromEntries(icons.filter(([, v]) => v.startsWith("data:image/")));
  }
  storage.setItem(profiles.PROFILE_DB_KEY, JSON.stringify(list));
}

test("an older Harbor shows a copy's icons as default and doesn't lose them", () => {
  const storage = quotaStorage([], STORE_CHARS);
  withStorage(storage, () => {
    const config = withIcon({ back: BIG_ICON });
    assert.equal(createProfile("default", "Main", config).ok, true);
    assert.equal(createProfile("default", "Copy", config).ok, true);
    const list = storedList(storage);
    assert.deepEqual(
      list.profiles.map((p) => p.config.customIcons),
      [{}, {}],
    );
    const id = list.profiles[0].iconRefs?.back;
    assert.equal(typeof id, "string");
    assert.equal(list.profiles[1].iconRefs?.back, id);
    assert.ok(renameProfile(list.profiles[0].id, "Original").ok);
    assert.equal(storedList(storage).profiles[0].iconRefs?.back, id);

    saveInOlderHarbor(storage);
    assert.ok(iconsOf("Original")?.back === BIG_ICON);
    assert.ok(iconsOf("Copy")?.back === BIG_ICON, "back in this Harbor the copy has its icon");
  });
});

for (const action of ["change", "delete"]) {
  test(`a downgrade can ${action} the original profile without changing a copy's icon`, () => {
    const storage = quotaStorage([], STORE_CHARS);
    withStorage(storage, () => {
      const config = { ...withIcon({ back: BIG_ICON }), phoneLayout: true };
      for (const name of ["Main", "Copy"]) assert.ok(createProfile("default", name, config).ok);
      const list = storedList(storage);
      const replacement = icon(2, 4000);
      if (action === "change") list.profiles[0].config.customIcons = { back: replacement };
      else list.profiles.shift();
      storage.setItem(profiles.PROFILE_DB_KEY, JSON.stringify(list));
      saveInOlderHarbor(storage);
      if (action === "change") assert.equal(iconsOf("Main")?.back, replacement);
      assert.ok(iconsOf("Copy")?.back === BIG_ICON);
      const copy = listProfiles("default").find((p) => p.name === "Copy")!;
      assert.equal(copy.config.phoneLayout, true);
      assert.ok(renameProfile(copy.id, "Renamed").ok);
      assert.equal(storedList(storage).icons, undefined);
      assert.ok(iconsOf("Renamed")?.back === BIG_ICON);
    });
  });
}

test("an icon set inline wins over a pointer, and a pointer to a gone profile is dropped", () => {
  const storage = quotaStorage([], STORE_CHARS);
  withStorage(storage, () => {
    const a = icon(1, 4_000);
    const b = icon(2, 4_000);
    const base = readPlayerChromeConfig("default");
    const list = {
      profiles: [
        {
          id: "p1",
          name: "Main",
          themeId: "default",
          config: { ...base, customIcons: { back: a } },
        },
        {
          id: "p2",
          name: "Copy",
          themeId: "default",
          config: { ...base, customIcons: { back: b } },
          iconRefs: {
            back: { profile: "p1", slot: "back" },
            volume: { profile: "p1", slot: "back" },
            pip: { profile: "gone", slot: "back" },
          },
        },
      ],
      active: { default: "p2" },
    };
    storage.setItem(profiles.PROFILE_DB_KEY, JSON.stringify(list));
    assert.deepEqual(getActiveProfile("default")?.config.customIcons, { back: b, volume: a });
  });
});

test("reading the list writes nothing, and a save keeps fields this Harbor doesn't know", () => {
  const storage = quotaStorage([], STORE_CHARS);
  withStorage(storage, () => {
    assert.equal(createProfile("default", "A", withIcon({ back: icon(1, 4_000) })).ok, true);
    const id = getActiveProfile("default")!.id;
    const list = storedList(storage);
    storage.setItem(profiles.PROFILE_DB_KEY, JSON.stringify({ ...list, fromNewerHarbor: 1 }));
    const before = storage.getItem(profiles.PROFILE_DB_KEY);
    const plainSetItem = storage.setItem;
    let writes = 0;
    storage.setItem = (key: string, value: string) => {
      writes++;
      plainSetItem(key, value);
    };
    listProfiles("default");
    getActiveProfile("default");
    assert.equal(writes, 0);
    assert.equal(storage.getItem(profiles.PROFILE_DB_KEY), before);
    storage.setItem = plainSetItem;

    assert.deepEqual(setActiveProfile("default", id), { ok: true });
    assert.equal(storedList(storage).fromNewerHarbor, 1);
  });
});

test("the size limit counts the stored list, so many copies of one big icon still save", () => {
  const storage = quotaStorage([], STORE_CHARS);
  withStorage(storage, () => {
    const config = withIcon({ back: BIG_ICON });
    for (let i = 1; i <= 15; i++)
      assert.equal(createProfile("default", `Copy ${i}`, config).ok, true, `copy ${i}`);
  });
});

test("the built-in icon presets survive a save and reload", () => {
  withStorage(quotaStorage([], STORE_CHARS), () => {
    const { playing, paused } = getIconPresets("play-pause")[0]!.icons;
    const customIcons = { "play-pause:playing": playing!, "play-pause:paused": paused! };
    writePlayerChromeConfig("default", { ...readPlayerChromeConfig("default"), customIcons });
    assert.deepEqual(readPlayerChromeConfig("default").customIcons, customIcons);
  });
});
