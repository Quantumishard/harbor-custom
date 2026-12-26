import "./_localstorage-stub.ts";
import assert from "node:assert/strict";
import test from "node:test";

const MIN = 60_000;
const profiles = [
  { id: "ben", shareStremioWith: null },
  { id: "anna", isPrimary: true, shareStremioWith: null },
  { id: "kim", shareStremioWith: "anna" },
];
const opens = (name: string) =>
  localStorage.setItem("harbor.profiles.v1", JSON.stringify({ profiles, activeId: name }));
const keeps = (store: string, places: Record<string, { ms: number; t: number; source?: string }>) =>
  localStorage.setItem(store, JSON.stringify(places));

// What an older Harbor left behind: every place in one store, and beside it what each has played.
const byAnna = { ms: 10 * MIN, t: 1_000 };
const byBen = { ms: 20 * MIN, t: 2_000 };
const byKim = { ms: 30 * MIN, t: 3_000 };
/** The account has given a place back, and there it is a little newer. */
const again = ({ ms, t }: typeof byAnna) => ({ ms, t: t + 250 });
opens("ben");
keeps("harbor.resume", {
  tt1: byAnna,
  tt2: again(byBen),
  tt3: again(byKim),
  tt4: { ms: 40 * MIN, t: 4_000 },
  tt5: { ms: 50 * MIN, t: 5_000, source: "trakt" },
  tt6: { ms: 60 * MIN, t: 6_000 },
  tt7: again({ ms: 70 * MIN, t: 7_000 }),
});
keeps("harbor.resume.private.v1.anna", { tt1: byAnna, tt7: { ms: 5 * MIN, t: 700 } });
keeps("harbor.resume.private.v1.ben", {
  tt2: byBen,
  tt1: { ms: 1 * MIN, t: 500 },
  tt7: { ms: 70 * MIN, t: 7_000 },
});
keeps("harbor.resume.private.v1.kim", { tt3: byKim });
keeps("harbor.resume.v1.anna", { tt6: { ms: 61 * MIN, t: 6_100 } });

// Whoever uses Nuvio when the new Harbor starts for the first time finds them all later.
localStorage.setItem("harbor.account-provider", "nuvio");
await import("../src/lib/resume.ts?nuvio=1");
localStorage.removeItem("harbor.account-provider");

const { readResumeMs } = await import("../src/lib/resume.ts");
const places = (name: string) => {
  opens(name);
  return ["tt1", "tt2", "tt3", "tt4", "tt5", "tt6", "tt7"].map((id) => readResumeMs(id) / MIN);
};

test("everybody keeps their own places and those of the trackers", () => {
  assert.deepEqual(places("ben"), [1, 20, 0, 0, 50, 0, 70]);
});

test("those who share an account keep each other's, and the first profile the rest", () => {
  assert.deepEqual(places("anna"), [10, 0, 30, 40, 50, 61, 5]);
  assert.deepEqual(places("kim"), [10, 0, 30, 40, 50, 61, 0]);
});
