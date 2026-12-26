import "./_localstorage-stub.ts";
import assert from "node:assert/strict";
import test from "node:test";

Object.assign(globalThis, { location: new URL("https://tauri.localhost") });
const { applyBackup, buildBackup } = await import("../src/lib/backup.ts");
const { readResumeMs, saveResumeMs } = await import("../src/lib/resume.ts");

const MIN = 60_000;
const FILMS = ["tt1", "tt2", "tt3"];

/** Another PC, or another evening: these people are there, and each has an account. */
function household(...names: string[]) {
  localStorage.clear();
  const ids = names.map((name) => `p_${name}_x1y2z3`);
  const profiles = ids.map((id, at) => ({ id, isPrimary: at === 0, shareStremioWith: null }));
  const opens = (name: string) =>
    localStorage.setItem(
      "harbor.profiles.v1",
      JSON.stringify({ profiles, activeId: ids[names.indexOf(name)] }),
    );
  return {
    opens,
    /** Stops the films after so many minutes. */
    stops: (name: string, ...minutes: number[]) => {
      opens(name);
      minutes.forEach((minute, at) => saveResumeMs(FILMS[at], minute * MIN));
    },
    places: (name: string) => {
      opens(name);
      return FILMS.map((film) => readResumeMs(film) / MIN);
    },
  };
}

const history = () => buildBackup(["watchProgress"]);

test("a backup of what was watched gives everybody at this PC their own back", async () => {
  const home = household("anna", "ben");
  home.stops("anna", 10);
  home.stops("ben", 40, 20, 30);
  home.opens("anna");
  const backup = await history();
  for (const key of Object.keys(backup.data)) localStorage.removeItem(key);
  await applyBackup(backup);
  assert.deepEqual(home.places("anna"), [10, 0, 0]);
  assert.deepEqual(home.places("ben"), [40, 20, 30]);
});

test("what one has brought from another PC is for the one who puts it back", async () => {
  const away = household("dora");
  away.stops("dora", 10, 20);
  const backup = await history();
  const home = household("anna", "ben");
  home.opens("ben");
  await applyBackup(backup);
  assert.deepEqual(home.places("anna"), [0, 0, 0]);
  assert.deepEqual(home.places("ben"), [10, 20, 0]);
});

test("and does not come before what they have in the backup themselves", async () => {
  const away = household("anna", "dora");
  away.stops("anna", 10);
  away.stops("dora", 40, 20, 30);
  const backup = await history();
  const home = household("anna", "ben");
  home.opens("anna");
  await applyBackup(backup);
  assert.deepEqual(home.places("anna"), [10, 0, 0]);
});
