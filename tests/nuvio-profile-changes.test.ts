import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { nuvioFamily } from "./helpers/nuvio-family";

const { loadNuvioState, saveNuvioState, updateNuvioState } =
  await import("../src/lib/nuvio/nuvio-client.ts");
const {
  createNuvioProfile,
  deleteNuvioProfile,
  pullNuvioProfiles,
  resolveNuvioAvatar,
  transferPrimaryNuvioProfile,
  updateNuvioProfile,
} = await import("../src/lib/nuvio/nuvio-profiles.ts");

const { changeNuvioProfiles } = await import("../src/lib/nuvio/nuvio-profile-list.ts");

const PHOTO = "data:image/png;base64,iVBORw0KGgo=";
const WEB = "https://pictures.example/new.png";
const KID = "/kids/avatars/fox.webp";

const quiet = (t: TestContext) => {
  for (const kind of ["error", "warn"] as const) t.mock.method(console, kind, () => {});
};
/** What this PC shows of a profile. */
const here = (place: number) =>
  loadNuvioState().profiles.find(({ profile_index }) => profile_index === place);
const wears = (place: number) => resolveNuvioAvatar(here(place));
const forget = () => saveNuvioState({ ...loadNuvioState(), profiles: [] });
const settled = () => new Promise((done) => setTimeout(done, 20));

test("what another device did to the profiles stays when one is changed here", async () => {
  const family = nuvioFamily();
  Object.assign(family.about(1), { avatar_url: "https://pictures.example/one.png" });
  Object.assign(family.about(2), {
    name: "Zoe",
    avatar_id: "cat",
    uses_primary_addons: true,
    uses_primary_plugins: true,
  });
  const [one, two] = [1, 2].map((place) => ({ ...family.about(place) }));

  assert.equal(await updateNuvioProfile(1, { avatarColorHex: "#111111" }), true);
  assert.deepEqual(family.about(1), { ...one, avatar_color_hex: "#111111" });
  assert.deepEqual(family.about(2), two);
  assert.equal(here(2)?.name, "Zoe");

  assert.equal(await updateNuvioProfile(2, { name: " Zoey " }), true);
  assert.deepEqual(family.about(2), { ...two, name: "Zoey" });
});

test("a new picture for one leaves the others theirs", async () => {
  for (const picture of [PHOTO, WEB, KID]) {
    const family = nuvioFamily();
    family.about(2).avatar_id = "cat";
    await pullNuvioProfiles();
    assert.equal(await updateNuvioProfile(1, { avatar_url: picture }), true, picture);
    await settled();
    assert.match(family.about(1).avatar_url!, /^https:/, picture);
    assert.equal(family.about(2).avatar_id, "cat", picture);
  }
});

test("a picture can be taken away", async () => {
  const family = nuvioFamily();
  Object.assign(family.about(2), { avatar_id: "cat" });
  await pullNuvioProfiles();
  assert.equal(await updateNuvioProfile(2, { avatar_url: null }), true);
  assert.deepEqual([family.about(2).avatar_id, here(2)?.avatar_id], [null, null]);
});

test("a picture that was taken away on another device is gone here, too", async () => {
  const family = nuvioFamily();
  family.about(1).avatar_url = "https://pictures.example/one.png";
  await updateNuvioProfile(2, { avatar_url: WEB });
  // Older versions kept a copy of every picture.
  localStorage.setItem("harbor.nuvio.local-avatar.1", "https://pictures.example/one.png");
  for (const place of [1, 2]) family.about(place).avatar_url = null;
  await pullNuvioProfiles();
  assert.deepEqual([wears(1), wears(2)], [null, null]);
});

test("a photo that no server takes stays here until the account has another picture", async (t) => {
  quiet(t);
  const family = nuvioFamily();
  family.answers = (_, command) => command !== "picture";
  assert.equal(await updateNuvioProfile(2, { avatar_url: PHOTO }), true);
  await pullNuvioProfiles();
  assert.deepEqual([wears(2), family.about(2).avatar_url], [PHOTO, null]);
  for (const picture of [WEB, null]) {
    family.about(2).avatar_url = picture;
    await pullNuvioProfiles();
    assert.equal(wears(2), picture);
  }
});

test("a photo that is only here goes away once the account has let go of it, too", async (t) => {
  quiet(t);
  const family = nuvioFamily();
  family.answers = (_, command) => command !== "picture";
  assert.equal(await createNuvioProfile({ name: "Three", avatarUrl: PHOTO }), 3);
  await pullNuvioProfiles();
  assert.equal(wears(3), PHOTO);

  family.answers = () => false;
  const saving = updateNuvioProfile(3, { avatar_url: null });
  assert.equal(wears(3), null);
  assert.equal(await saving, false);
  family.answers = () => true;
  await pullNuvioProfiles();
  assert.equal(wears(3), PHOTO);

  assert.equal(await updateNuvioProfile(3, { avatar_url: null }), true);
  assert.equal(wears(3), null);
});

test("no photo goes to a public server while the account is silent", async (t) => {
  quiet(t);
  const family = nuvioFamily();
  family.answers = () => false;
  const server = globalThis.fetch;
  const photosWentTo: string[] = [];
  globalThis.fetch = ((address: string, init?: RequestInit) => {
    if (init?.body && typeof init.body !== "string") photosWentTo.push(String(address));
    return server(address, init);
  }) as typeof fetch;
  assert.equal(await updateNuvioProfile(2, { avatar_url: PHOTO }), false);
  assert.deepEqual(photosWentTo, []);
});

test("the later one of two pictures stays, however long the first one takes", async () => {
  const family = nuvioFamily();
  const others = globalThis.fetch;
  globalThis.fetch = (async (address: string, init?: RequestInit) => {
    if (String(address).includes("/storage/")) await settled();
    return others(address, init);
  }) as typeof fetch;
  const first = updateNuvioProfile(2, { avatar_url: PHOTO });
  await updateNuvioProfile(2, { avatar_url: WEB });
  await first;
  assert.equal(family.about(2).avatar_url, WEB);
  assert.equal(here(2)?.avatar_url, WEB);
});

test("nothing is sent while the account does not say who is in it", async (t) => {
  quiet(t);
  const family = nuvioFamily();
  family.answers = (_, command) => command !== "sync_pull_profiles";
  for (const known of [true, false]) {
    if (!known) forget();
    assert.equal(await createNuvioProfile({ name: "Three" }), null);
    assert.equal(await updateNuvioProfile(1, { name: "Uno" }), false);
    assert.equal(await transferPrimaryNuvioProfile(2), false);
    assert.deepEqual(family.names, { 1: "One", 2: "Two" });
  }
});

test("without a sign-in nothing changes here", async () => {
  const family = nuvioFamily();
  localStorage.setItem("harbor.nuvio.kid.2", '{"age":7}');
  localStorage.setItem("harbor.nuvio.local-avatar.1", PHOTO);
  updateNuvioState({ session: null });
  assert.equal(await updateNuvioProfile(1, { avatar_url: null }), false);
  assert.equal(wears(1), PHOTO);
  assert.equal(await updateNuvioProfile(2, { name: "Dos", avatar_url: PHOTO }), false);
  assert.equal(await createNuvioProfile({ name: "Three" }), null);
  assert.equal(await deleteNuvioProfile(2), false);
  assert.equal(await transferPrimaryNuvioProfile(1), false);
  assert.deepEqual([here(1)?.name, here(2)?.name, here(2)?.avatar_url], ["One", "Two", null]);
  assert.ok(localStorage.getItem("harbor.nuvio.kid.2"));
  assert.deepEqual(family.asked, []);
});

test("a child does not become the first profile", async () => {
  const family = nuvioFamily();
  localStorage.setItem("harbor.nuvio.kid.2", '{"age":7}');
  assert.equal(await transferPrimaryNuvioProfile(2), false);
  assert.deepEqual(family.names, { 1: "One", 2: "Two" });
});

test("a new profile takes a place that is free in the account", async () => {
  const family = nuvioFamily();
  family.join(3, "Three");
  assert.equal(await createNuvioProfile({ name: "Four", profileIndex: 3 }), 4);
  assert.deepEqual(family.names, { 1: "One", 2: "Two", 3: "Three", 4: "Four" });
  assert.equal(here(4)?.name, "Four");

  family.join(5, "Five");
  assert.equal(await createNuvioProfile({ name: "Six" }), 6);
  assert.equal(await createNuvioProfile({ name: "Seven" }), null);
  assert.equal(Object.keys(family.names).length, 6);
});

test("changes that follow each other quickly all arrive", async () => {
  const family = nuvioFamily();
  const all = [
    updateNuvioProfile(1, { name: "Uno" }),
    updateNuvioProfile(1, { avatarColorHex: "#111111" }),
    createNuvioProfile({ name: "Three" }),
    createNuvioProfile({ name: "Four" }),
    updateNuvioProfile(2, { name: "Dos" }),
  ];
  assert.deepEqual(await Promise.all(all), [true, true, 3, 4, true]);
  assert.deepEqual(family.names, { 1: "Uno", 2: "Dos", 3: "Three", 4: "Four" });
  assert.equal(family.about(1).avatar_color_hex, "#111111");
});

test("a change that is shown stays on the screen until it is saved", async () => {
  nuvioFamily();
  const shown: string[] = [];
  const look = () => shown.push(here(1)!.avatar_color_hex!);
  const before = pullNuvioProfiles();
  window.addEventListener("harbor:nuvio-state-changed", look);
  const changes = ["#111111", "#222222"].map((color) =>
    updateNuvioProfile(1, { avatarColorHex: color }),
  );
  await Promise.all([before, pullNuvioProfiles(), ...changes]);
  window.removeEventListener("harbor:nuvio-state-changed", look);
  assert.deepEqual([...new Set(shown)], ["#111111", "#222222"]);
  assert.equal(shown.lastIndexOf("#111111") < shown.indexOf("#222222"), true, "nothing goes back");
});

test("a change that could not be saved is taken back here", async (t) => {
  quiet(t);
  for (const [picture, before] of [
    [WEB, "https://pictures.example/old.png"],
    [PHOTO, null],
    [null, "https://pictures.example/old.png"],
  ]) {
    const family = nuvioFamily();
    family.about(2).avatar_url = before;
    await pullNuvioProfiles();
    const kept = localStorage.getItem("harbor.nuvio.local-avatar.2");
    family.answers = () => false;
    const saving = updateNuvioProfile(2, { name: "Dos", avatar_url: picture });
    assert.equal(here(2)?.name, "Dos", "it shows at once");
    assert.equal(await saving, false);
    assert.deepEqual([here(2)?.name, here(2)?.avatar_url], ["Two", before]);
    assert.equal(localStorage.getItem("harbor.nuvio.local-avatar.2"), kept);

    assert.equal(await createNuvioProfile({ name: "Three" }), null);
    assert.equal(here(3), undefined);
  }
});

test("a profile that is gone in the account does not come back", async () => {
  const family = nuvioFamily();
  family.join(3, "Three");
  family.join(4, "Four");
  await pullNuvioProfiles();
  for (const change of [
    () => updateNuvioProfile(2, { name: "Dos" }),
    () => deleteNuvioProfile(4),
    () => transferPrimaryNuvioProfile(2),
  ]) {
    family.join(3, "Three");
    await pullNuvioProfiles();
    family.leave(3);
    assert.equal(await change(), true);
    assert.equal(family.names[3], undefined);
    assert.equal(here(3), undefined);
  }
  family.leave(2);
  assert.equal(await updateNuvioProfile(2, { name: "Two" }), false);
  assert.equal(family.names[2], undefined);
});

test("removing a profile leaves the others as another device left them", async () => {
  const family = nuvioFamily();
  family.join(3, "Three");
  await pullNuvioProfiles();
  family.about(1).name = "Uno";
  assert.equal(await deleteNuvioProfile(3), true);
  await settled();
  assert.deepEqual(family.names, { 1: "Uno", 2: "Two" });
  assert.equal(here(3), undefined);
});

test("a profile that the account did not remove keeps everything here", async (t) => {
  quiet(t);
  const family = nuvioFamily();
  const things = { "harbor.nuvio.kid.2": '{"age":7}', "harbor.search.recent.nuvio-2": '["heat"]' };
  for (const [name, value] of Object.entries(things)) localStorage.setItem(name, value);
  const kept = () => Object.keys(things).filter((name) => localStorage.getItem(name));

  assert.equal(await deleteNuvioProfile(1), false, "the first one cannot go");
  family.answers = (_, command) => command !== "sync_delete_profile_data";
  assert.equal(await deleteNuvioProfile(2), false);
  assert.equal(here(2)?.name, "Two");
  assert.deepEqual(kept(), Object.keys(things));

  family.answers = () => true;
  assert.equal(await deleteNuvioProfile(2), true);
  assert.deepEqual([here(2), kept()], [undefined, []]);
  assert.deepEqual(family.names, { 1: "One" });

  family.answers = (_, command) => command !== "sync_delete_profile_data";
  family.leave(1);
  assert.equal(await deleteNuvioProfile(2), false, "an account without anybody is no answer");
});

test("what the account did counts, even when its answer gets lost", async (t) => {
  quiet(t);
  const family = nuvioFamily();
  family.answers = (_, command) => (/push|delete/.test(command) ? "lost" : true);
  assert.equal(await updateNuvioProfile(1, { name: "Uno" }), true);
  assert.equal(await createNuvioProfile({ name: "Three" }), 3);
  assert.equal(await deleteNuvioProfile(2), true);
  assert.deepEqual(family.names, { 1: "Uno", 3: "Three" });
  assert.deepEqual([here(1)?.name, here(2), here(3)?.name], ["Uno", undefined, "Three"]);
});

test("a saved change stays here when the account falls silent right after it", async (t) => {
  quiet(t);
  const family = nuvioFamily();
  let saved = false;
  family.answers = (_, command) => {
    if (saved) return false;
    saved = command === "sync_push_profiles";
    return true;
  };
  assert.equal(await updateNuvioProfile(1, { name: "Uno" }), true);
  assert.equal(here(1)?.name, "Uno");
});

test("a server that is older than Harbor takes a change as well", async () => {
  const family = nuvioFamily();
  const server = globalThis.fetch;
  globalThis.fetch = (async (address: string, init?: RequestInit) =>
    String(init?.body).includes("p_origin_client_id")
      ? Response.json({ code: "PGRST202" }, { status: 404 })
      : server(address, init)) as typeof fetch;
  assert.equal(await updateNuvioProfile(1, { name: "Uno" }), true);
  assert.equal(family.names[1], "Uno");
});

test("a change ends with the account that it was made in", async (t) => {
  quiet(t);
  const family = nuvioFamily();
  const profiles = [{ id: "x", user_id: "x", profile_index: 1, name: "Xenia" }];
  const session = { ...loadNuvioState().session!, user: { id: "x" } };
  family.anHourLater();
  // Somebody else signs in while the sign-in of before is being renewed for the change.
  family.answers = (request) => {
    if (request === 1) queueMicrotask(() => updateNuvioState({ session, profiles }));
    return true;
  };
  assert.equal(await updateNuvioProfile(1, { name: "Uno" }), false);
  assert.deepEqual(loadNuvioState().profiles, profiles);
  assert.equal(
    family.asked.some((command) => command.endsWith("_profiles")),
    false,
  );
});

test("the next change does not wait for one that broke", async (t) => {
  quiet(t);
  const family = nuvioFamily();
  const broken = changeNuvioProfiles(() => Promise.reject(new Error("broken")));
  assert.equal(await broken, false);
  family.about(1).name = "Uno";
  await pullNuvioProfiles();
  assert.equal(here(1)?.name, "Uno");
});

test("a change to a profile keeps the newest sign-in", async () => {
  for (const change of [
    () => updateNuvioProfile(2, { avatar_url: PHOTO }),
    () => createNuvioProfile({ name: "Three", avatarUrl: PHOTO }),
    () => transferPrimaryNuvioProfile(2),
  ]) {
    const family = nuvioFamily();
    family.anHourLater();
    assert.ok(await change());
    assert.equal(family.knowsThisPc(), true);
  }
});
