import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { settled } from "./helpers/addon-accounts";
import { nuvioFamily } from "./helpers/nuvio-family";

const { getNuvioAccountId, isNuvioSignedIn, loadNuvioState } =
  await import("../src/lib/nuvio/nuvio-client.ts");
const { signInWithEmailPassword, signOutNuvio } = await import("../src/lib/nuvio/nuvio-auth.ts");
const { createNuvioProfile, pullNuvioProfiles, updateNuvioProfile } =
  await import("../src/lib/nuvio/nuvio-profiles.ts");
const { flushPendingNuvioMutations, markWatchedInNuvio } =
  await import("../src/lib/nuvio/nuvio-sync.ts");

const STATE = "harbor.nuvio.state.v1";
const OF_ONE = {
  "harbor.media-favorites.v1.nuvio-1": '[{"id":"tt1"}]',
  "harbor.nuvio.locked-tabs.1": '["addons"]',
};
const ofOne = () => Object.keys(OF_ONE).filter((name) => localStorage.getItem(name) !== null);
const quiet = (t: TestContext) => {
  for (const kind of ["error", "warn"] as const) t.mock.method(console, kind, () => {});
};

/** Somebody made a Nuvio account and never a profile. Harbor calls them "Primary". */
async function nobodyNamed() {
  const family = nuvioFamily();
  family.unnamed();
  await pullNuvioProfiles();
  assert.deepEqual(loadNuvioState().profiles, []);
  for (const [name, value] of Object.entries(OF_ONE)) localStorage.setItem(name, value);
  return family;
}

/** They see a film without a connection. */
async function seesAFilm(family: Awaited<ReturnType<typeof nobodyNamed>>) {
  family.answers = () => false;
  await markWatchedInNuvio(1, "tt1");
  family.answers = () => true;
}

async function signInRunsOut(family: Awaited<ReturnType<typeof nobodyNamed>>) {
  family.endSignIn();
  await pullNuvioProfiles();
  assert.equal(isNuvioSignedIn(), false);
}

async function signIn() {
  const { ok } = await signInWithEmailPassword("somebody@home.example", "secret");
  assert.ok(ok);
  await flushPendingNuvioMutations();
  await settled();
}

/** What an older Harbor wrote down of the account. */
function asBefore() {
  const { accountId: _, ...older } = JSON.parse(localStorage.getItem(STATE)!);
  localStorage.setItem(STATE, JSON.stringify(older));
  window.dispatchEvent(new CustomEvent("harbor:nuvio-state-changed"));
}

/** Nothing that is kept here has the account in its name. */
function forgetIds() {
  for (const name of Object.keys(localStorage))
    if (name.includes("11111111-1111")) localStorage.removeItem(name);
}

const LEAVES = {
  "the sign-in runs out": signInRunsOut,
  "somebody signs out": () => signOutNuvio(),
};

for (const [what, leave] of Object.entries(LEAVES)) {
  test(`an account without profiles finds everything again after ${what}`, async (t) => {
    quiet(t);
    const family = await nobodyNamed();
    await seesAFilm(family);
    await leave(family);
    assert.deepEqual(ofOne(), Object.keys(OF_ONE));
    await signIn();
    assert.deepEqual(ofOne(), Object.keys(OF_ONE));
    assert.deepEqual(family.of(1).watched, ["tt1"], "what waited is in the account");
  });

  test(`somebody else finds nothing of an account without profiles after ${what}`, async (t) => {
    quiet(t);
    const family = await nobodyNamed();
    await seesAFilm(family);
    await leave(family);
    family.changeAccount("22222222-2222-4222-8222-222222222222");
    await signIn();
    assert.deepEqual(ofOne(), []);
    assert.deepEqual(family.of(1).watched, []);
  });
}

test("without its sign-in an account without profiles still has a name here", async (t) => {
  quiet(t);
  const family = await nobodyNamed();
  const account = getNuvioAccountId();
  await signInRunsOut(family);
  assert.equal(getNuvioAccountId(), account);
  await markWatchedInNuvio(1, "tt2");
  await signIn();
  assert.deepEqual(family.of(1).watched, ["tt2"]);
});

test("nobody loses anything by the update itself", async (t) => {
  quiet(t);
  const family = await nobodyNamed();
  await seesAFilm(family);
  family.endSignIn();
  const account = getNuvioAccountId();
  asBefore();
  await pullNuvioProfiles();
  assert.equal(isNuvioSignedIn(), false);
  assert.equal(getNuvioAccountId(), account, "it is known whose things these are at once");
  await signIn();
  assert.deepEqual([ofOne(), family.of(1).watched], [Object.keys(OF_ONE), ["tt1"]]);
});

test("nor when the sign-in ran out before the update", async (t) => {
  quiet(t);
  for (const waits of [true, false]) {
    const family = await nobodyNamed();
    if (waits) await seesAFilm(family);
    await signInRunsOut(family);
    asBefore();
    if (!waits) forgetIds();
    await signIn();
    assert.deepEqual(ofOne(), Object.keys(OF_ONE), `something waits: ${waits}`);
    assert.deepEqual(family.of(1).watched, waits ? ["tt1"] : []);
  }
});

test("then somebody else finds nothing either, when this PC knows whose it is", async (t) => {
  quiet(t);
  const family = await nobodyNamed();
  await seesAFilm(family);
  await signInRunsOut(family);
  asBefore();
  family.changeAccount("22222222-2222-4222-8222-222222222222");
  await signIn();
  assert.deepEqual(ofOne(), []);
});

test('"Primary" can be renamed, and the account has a profile then', async (t) => {
  quiet(t);
  const family = await nobodyNamed();
  family.tick(1, "tt3", 1);
  assert.equal(await updateNuvioProfile(1, { name: " Ada " }), true);
  assert.deepEqual(family.names, { 1: "Ada" });
  assert.deepEqual(
    loadNuvioState().profiles.map((p) => [p.profile_index, p.name]),
    [[1, "Ada"]],
  );
  assert.deepEqual([ofOne(), family.of(1).watched], [Object.keys(OF_ONE), ["tt3"]]);
});

test("another colour alone keeps the name that Harbor shows", async (t) => {
  quiet(t);
  const family = await nobodyNamed();
  assert.equal(await updateNuvioProfile(1, { avatarColorHex: "#111111" }), true);
  assert.deepEqual(
    [family.about(1).name, family.about(1).avatar_color_hex],
    ["Primary", "#111111"],
  );
});

test("a name that the account did not take is not shown", async (t) => {
  quiet(t);
  const family = await nobodyNamed();
  family.answers = (_, command) => command !== "sync_push_profiles";
  assert.equal(await updateNuvioProfile(1, { name: "Ada" }), false);
  assert.deepEqual([loadNuvioState().profiles, family.names], [[], {}]);
});

test("nobody is called Primary because the account shows nobody for a moment", async (t) => {
  quiet(t);
  const family = nuvioFamily();
  family.showsNobody = true;
  assert.equal(await createNuvioProfile({ name: "Three" }), null);
  assert.equal(await updateNuvioProfile(1, { avatarColorHex: "#111111" }), false);
  assert.deepEqual(family.names, { 1: "One", 2: "Two" });
  assert.deepEqual(
    loadNuvioState().profiles.map((p) => p.name),
    ["One", "Two"],
  );
});

test("only the first place gets a profile by its name", async (t) => {
  quiet(t);
  const family = await nobodyNamed();
  assert.equal(await updateNuvioProfile(2, { name: "Ada" }), false);
  assert.deepEqual(family.names, {});
});
