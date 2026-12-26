import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { nuvioFamily } from "./helpers/nuvio-family";

const {
  clearNuvioSessionUnlocks,
  createNuvioProfile,
  isNuvioProfileUnlocked,
  knownNuvioPin,
  nuvioKidOf,
  pullNuvioProfiles,
  updateNuvioProfile,
  verifyNuvioPin,
  verifyNuvioPinLocally,
} = await import("../src/lib/nuvio/nuvio-profiles.ts");
const { loadNuvioState, updateNuvioState } = await import("../src/lib/nuvio/nuvio-client.ts");

const PINS = { one: "1111", two: "2222" };
const searches = (place: number) => `harbor.search.recent.nuvio-${place}`;
const picture = (place: number) => `harbor.nuvio.local-avatar.${place}`;
const things = (place: number) => localStorage.getItem(searches(place));

/** One and Two on this PC: both were open since it started, and Two is open now. */
async function family(t: TestContext) {
  for (const kind of ["error", "warn"] as const) t.mock.method(console, kind, () => {});
  clearNuvioSessionUnlocks();
  localStorage.clear();
  const made = nuvioFamily(PINS);
  made.about(2).avatar_color_hex = "#E53935";
  await pullNuvioProfiles();
  for (const [place, pin] of [[1, "1111"] as const, [2, "2222"] as const]) {
    localStorage.setItem(searches(place), made.names[place]);
    await verifyNuvioPin(place, pin, { askAccount: true, skipProfilePull: true });
  }
  updateNuvioState({ activeProfileIndex: 2 });
  return made;
}

/** Which of the two PINs opens a place on this PC, and who is unlocked with which one. */
const opensHere = (place: number) =>
  Promise.all(["1111", "2222"].map((pin) => verifyNuvioPinLocally(place, pin)));
const session = (place: number) => [isNuvioProfileUnlocked(place), knownNuvioPin(place)];
const shown = () => {
  const { profiles, activeProfileIndex } = loadNuvioState();
  const names = Object.fromEntries(profiles.map((p) => [p.profile_index, p.name]));
  return { names, open: activeProfileIndex };
};
const unknown = [
  [false, false],
  [false, undefined],
];

test("somebody new at the place of one who was removed finds nothing of them", async (t) => {
  const of = await family(t);
  localStorage.setItem("harbor.nuvio.kid.2", '{"age":7}');
  // Both before this PC hears of either.
  of.leave(2);
  of.join(2, "Three");
  await pullNuvioProfiles();
  assert.deepEqual(shown().names, { 1: "One", 2: "Three" });
  assert.deepEqual([things(2), nuvioKidOf(2)], [null, null]);
  assert.deepEqual([await opensHere(2), session(2)], unknown);
  assert.deepEqual(
    [things(1), await opensHere(1), session(1)],
    ["One", [true, false], [true, "1111"]],
  );
});

test("somebody who was removed is not unlocked for whoever comes later", async (t) => {
  const of = await family(t);
  of.leave(2);
  await pullNuvioProfiles();
  of.join(2, "Three");
  await pullNuvioProfiles();
  assert.deepEqual([things(2), await opensHere(2), session(2)], [null, ...unknown]);
});

test("other names, colours and pictures make nobody new", async (t) => {
  const of = await family(t);
  Object.assign(of.about(1), { name: "Uno", avatar_color_hex: "#43A047" });
  Object.assign(of.about(2), { name: "One", avatar_url: "https://pictures.example/2.png" });
  await pullNuvioProfiles();
  assert.deepEqual([things(1), things(2)], ["One", "Two"]);
  assert.deepEqual(
    [session(1), session(2)],
    [
      [true, "1111"],
      [true, "2222"],
    ],
  );
  assert.deepEqual(
    [await opensHere(1), await opensHere(2)],
    [
      [true, false],
      [false, true],
    ],
  );
});

test("a profile made here keeps its things when the account answers later", async (t) => {
  const of = await family(t);
  let asked = 0;
  // The account takes the new one, and does not say who is there after that.
  of.answers = (_, command) => command !== "sync_pull_profiles" || ++asked < 2;
  assert.equal(await createNuvioProfile({ name: "Three" }), 3);
  localStorage.setItem(searches(3), "Three");
  of.answers = () => true;
  await pullNuvioProfiles();
  assert.deepEqual([shown().names[3], things(3)], ["Three", "Three"]);
});

test("the first new profile of an account without any does not take the place of Primary", async (t) => {
  const of = await family(t);
  of.unnamed();
  await pullNuvioProfiles();
  assert.deepEqual(loadNuvioState().profiles, []);
  const slot = await createNuvioProfile({ name: "Child", avatarColorHex: "#43A047" });
  assert.equal(slot, 2);
  assert.deepEqual(of.names, { 1: "Primary", 2: "Child" });
  assert.equal(shown().names[1], "Primary");
  assert.equal(things(1), "One");
  // And the next one is one more.
  assert.equal(await createNuvioProfile({ name: "Guest" }), 3);
  assert.deepEqual(of.names, { 1: "Primary", 2: "Child", 3: "Guest" });
  assert.equal(await updateNuvioProfile(1, { name: "Me" }), true);
  assert.deepEqual(of.names, { 1: "Me", 2: "Child", 3: "Guest" });
});

test("two who changed places on another device have done so here", async (t) => {
  const of = await family(t);
  localStorage.setItem(picture(2), "data:image/png;base64,Two");
  Object.assign(of.about(1), { avatar_id: "one.png" });
  await pullNuvioProfiles();
  let told = 0;
  const count = () => (told += 1);
  window.addEventListener("harbor:active-profile-changed", count);
  of.exchange();
  await pullNuvioProfiles();
  // What is there now stays as it is.
  await pullNuvioProfiles();
  window.removeEventListener("harbor:active-profile-changed", count);
  assert.equal(told, 1);
  assert.deepEqual(shown(), { names: { 1: "Two", 2: "One" }, open: 1 });
  assert.deepEqual([things(1), things(2)], ["Two", "One"]);
  assert.deepEqual(
    [await opensHere(1), await opensHere(2)],
    [
      [false, true],
      [true, false],
    ],
  );
  assert.deepEqual(
    [session(1), session(2)],
    [
      [true, "2222"],
      [true, "1111"],
    ],
  );
  const [two, one] = loadNuvioState().profiles;
  assert.deepEqual([two.avatar_url, one.avatar_id], ["data:image/png;base64,Two", "one.png"]);
  assert.deepEqual(
    [localStorage.getItem(picture(1)), localStorage.getItem(picture(2))],
    ["data:image/png;base64,Two", null],
  );
});

test("a child that became the first one on another device is none here", async (t) => {
  const of = await family(t);
  localStorage.setItem("harbor.nuvio.kid.2", '{"age":7}');
  of.exchange();
  await pullNuvioProfiles();
  assert.deepEqual([nuvioKidOf(1), nuvioKidOf(2)], [null, null]);
  assert.equal(localStorage.getItem("harbor.nuvio.kid.1"), null);
});

test("one matching row cannot move a missing person's PIN or history", async (t) => {
  const of = await family(t);
  Object.assign(of.about(1), of.about(2));
  of.leave(2);
  await pullNuvioProfiles();
  assert.deepEqual(shown(), { names: { 1: "Two" }, open: 1 });
  assert.deepEqual([things(1), things(2)], ["One", null]);
  assert.deepEqual([await opensHere(1), session(1)], unknown);
  assert.deepEqual([await opensHere(2), session(2)], unknown);
});

test("no kept PIN opens a place when it is not sure who is there", async (t) => {
  const of = await family(t);
  of.exchange();
  of.about(2).name = "New";
  await pullNuvioProfiles();
  assert.deepEqual([things(1), things(2)], ["One", "Two"]);
  for (const place of [1, 2])
    assert.deepEqual([await opensHere(place), session(place)], unknown, `place ${place}`);
  // The account still opens both.
  assert.equal((await verifyNuvioPin(2, "1111")).unlocked, true);
});

test("without room for the change no kept PIN opens the other one", async (t) => {
  const of = await family(t);
  of.exchange();
  const { setItem } = window.Storage.prototype;
  t.mock.method(window.Storage.prototype, "setItem", function (this: Storage, name, value) {
    if (name === searches(1)) throw new Error("The storage is full");
    setItem.call(this, name, value);
  });
  await pullNuvioProfiles();
  for (const place of [1, 2])
    assert.deepEqual([await opensHere(place), session(place)], unknown, `place ${place}`);
});

test("no kept PIN opens a place after two changes that are heard of at once", async (t) => {
  const of = await family(t);
  of.join(3, "Three");
  of.about(3).avatar_color_hex = "#43A047";
  await pullNuvioProfiles();
  of.exchange();
  const [two, three] = [{ ...of.about(1) }, { ...of.about(3) }];
  Object.assign(of.about(1), three);
  Object.assign(of.about(3), two);
  await pullNuvioProfiles();
  assert.deepEqual(shown().names, { 1: "Three", 2: "One", 3: "Two" });
  for (const place of [1, 2, 3])
    assert.deepEqual([await opensHere(place), session(place)], unknown, `place ${place}`);
});
