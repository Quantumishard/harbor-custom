import assert from "node:assert/strict";
import test from "node:test";
import * as chrome from "../src/lib/player-chrome.ts";
import * as profiles from "../src/lib/player-chrome-profiles.ts";
import { placeControl } from "../src/views/settings/player-layout-panel/config-helpers.ts";
import { chars, fullStore, quotaStorage, type Seed } from "./helpers/quota-storage.ts";

// The move from the old one-layout keys runs once per module load, so every case below either
// comes first in this file or loads its own copy of the module (`?case=`).
const LEGACY_DEFAULT = "harbor.player.chrome.default.v1";
const LEGACY_STREMIO = "harbor.player.chrome.stremio.v1";
const MIRROR_KEY = "harbor.nuvio.watched_items.account.slot.1";
const MIRROR = "w".repeat(20_000);

type Profiles = typeof profiles;
type Storage = ReturnType<typeof quotaStorage>;

function useStorage(storage: Storage) {
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: storage });
}

const editButton = (config: chrome.PlayerChromeConfig) =>
  config.controls.find((c) => c.id === "edit-layout");

const oldLayout = (slot: "bottom-left" | "bottom-right") =>
  JSON.stringify(placeControl(chrome.DEFAULT_DEFAULT_CONFIG, "edit-layout", slot, null));

function storedDb(storage: Storage): profiles.ProfileDb | null {
  const raw = storage.getItem(profiles.PROFILE_DB_KEY);
  return raw ? (JSON.parse(raw) as profiles.ProfileDb) : null;
}

/** Throws a non-quota error for the first `times` writes of the profile list. */
function failListWrites(storage: Storage, times: number) {
  const plainSetItem = storage.setItem;
  let left = times;
  storage.setItem = (key: string, value: string) => {
    if (key === profiles.PROFILE_DB_KEY && left > 0) {
      left -= 1;
      throw new DOMException("Access is denied", "SecurityError");
    }
    plainSetItem(key, value);
  };
}

const freshProfiles = (name: string) =>
  import(`../src/lib/player-chrome-profiles.ts?case=${name}`) as Promise<Profiles>;

test("an old layout survives a full store and moves once there is room", () => {
  const seed: Seed = [
    [LEGACY_DEFAULT, oldLayout("bottom-left")],
    [MIRROR_KEY, MIRROR],
  ];
  const full = fullStore(seed);
  useStorage(full);

  // Nothing can be pruned, so the list can't be written: the old key must stay and keep the layout.
  for (let read = 0; read < 2; read++) {
    assert.equal(editButton(chrome.readPlayerChromeConfig("default"))?.slot, "bottom-left");
  }
  const activeId = profiles.getActiveProfile("default")?.id;
  assert.ok(activeId);
  assert.equal(profiles.getActiveProfile("default")?.id, activeId, "a retry keeps the profile id");
  assert.equal(full.getItem(profiles.PROFILE_DB_KEY), null);
  assert.equal(full.getItem(LEGACY_DEFAULT), oldLayout("bottom-left"), "the only copy stays");

  // Room appears and the user saves an edit.
  const roomy = quotaStorage([...full.values], chars(seed) + 10_000);
  useStorage(roomy);
  const edited = placeControl(
    chrome.readPlayerChromeConfig("default"),
    "edit-layout",
    "bottom-right",
    null,
  );
  assert.deepEqual(chrome.writePlayerChromeConfig("default", edited), { ok: true });
  const db = storedDb(roomy);
  assert.equal(db?.profiles.length, 1, "one moved profile, no copy per retry");
  assert.equal(db?.profiles[0].id, activeId);
  assert.equal(editButton(db!.profiles[0].config)?.slot, "bottom-right");
  assert.equal(roomy.getItem(LEGACY_DEFAULT), null, "the old key goes once the list holds it");
  assert.equal(editButton(chrome.readPlayerChromeConfig("default"))?.slot, "bottom-right");
});

test("a storage error that is not about space keeps the old layout too", async () => {
  const p = await freshProfiles("not-quota");
  const storage = quotaStorage([[LEGACY_DEFAULT, oldLayout("bottom-left")]], 1_000_000);
  failListWrites(storage, Number.POSITIVE_INFINITY);
  useStorage(storage);
  for (let read = 0; read < 2; read++) {
    assert.equal(editButton(p.getActiveProfile("default")!.config)?.slot, "bottom-left");
  }
  assert.equal(storage.getItem(LEGACY_DEFAULT), oldLayout("bottom-left"));
});

test("both old layouts move in one write and both old keys go", async () => {
  const p = await freshProfiles("both");
  const stremio = JSON.stringify(
    placeControl(chrome.DEFAULT_STREMIO_CONFIG, "edit-layout", "bottom-left", null),
  );
  const storage = quotaStorage(
    [
      [LEGACY_DEFAULT, oldLayout("bottom-right")],
      [LEGACY_STREMIO, stremio],
    ],
    1_000_000,
  );
  useStorage(storage);
  assert.equal(editButton(p.getActiveProfile("default")!.config)?.slot, "bottom-right");
  const db = storedDb(storage);
  assert.equal(db?.profiles.length, 2);
  assert.deepEqual(db?.profiles.map((x) => x.themeId).sort(), ["default", "stremio"]);
  assert.equal(editButton(p.getActiveProfile("stremio")!.config)?.slot, "bottom-left");
  assert.equal(storage.getItem(LEGACY_DEFAULT), null);
  assert.equal(storage.getItem(LEGACY_STREMIO), null);
});

test("a save that lands after the move failed stores the layout once and drops the old key", async () => {
  const p = await freshProfiles("save-after-failed-move");
  const storage = quotaStorage([[LEGACY_DEFAULT, oldLayout("bottom-left")]], 1_000_000);
  // The move's write fails on both reads (the first look and the save's own read); the save's
  // write right after them goes through.
  failListWrites(storage, 2);
  useStorage(storage);
  const edited = placeControl(
    p.getActiveProfile("default")?.config ?? chrome.DEFAULT_DEFAULT_CONFIG,
    "edit-layout",
    "bottom-right",
    null,
  );
  assert.equal(p.updateActiveProfileConfig("default", edited).ok, true);
  assert.equal(storage.getItem(LEGACY_DEFAULT), null, "the list now holds the moved layout");
  for (let read = 0; read < 2; read++) {
    const db = p.readProfileDb();
    assert.equal(db.profiles.length, 1, "no second copy of the moved layout");
    assert.equal(editButton(p.getActiveProfile("default")!.config)?.slot, "bottom-right");
  }
  assert.equal(storedDb(storage)?.profiles.length, 1);
});

test("a move that failed is retried on later reads without sweeping the store again", async (t) => {
  const seed: Seed = [
    [LEGACY_DEFAULT, oldLayout("bottom-left")],
    [MIRROR_KEY, MIRROR],
  ];
  const storage = quotaStorage(seed, chars(seed));
  useStorage(storage);
  t.mock.method(console, "warn", () => {});
  t.mock.method(console, "info", () => {});
  // Storage recovery walks every key to find what it can free; a plain write doesn't.
  const key = t.mock.method(storage, "key");
  const fresh = await freshProfiles("retry-plain");

  fresh.getActiveProfile("default");
  const sweep = key.mock.callCount();
  assert.ok(sweep > 0, "the first try goes through storage recovery");
  for (let read = 0; read < 5; read++) fresh.getActiveProfile("default");
  assert.equal(key.mock.callCount(), sweep, "later reads try a plain write only");
  assert.equal(storage.getItem(LEGACY_DEFAULT), oldLayout("bottom-left"));

  // Room appears: the next read's plain write lands and the old key goes.
  storage.removeItem(MIRROR_KEY);
  const id = fresh.getActiveProfile("default")?.id;
  assert.equal(storedDb(storage)?.profiles[0].id, id);
  assert.equal(storage.getItem(LEGACY_DEFAULT), null);
});
