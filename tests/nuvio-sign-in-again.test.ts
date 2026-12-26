import assert from "node:assert/strict";
import test from "node:test";
import { settled } from "./helpers/addon-accounts";
import { nuvioFamily } from "./helpers/nuvio-family";

const { isNuvioSignedIn, loadNuvioState, updateNuvioState } =
  await import("../src/lib/nuvio/nuvio-client.ts");
const { signInWithEmailPassword } = await import("../src/lib/nuvio/nuvio-auth.ts");
const { nuvioKidOf, pullNuvioProfiles } = await import("../src/lib/nuvio/nuvio-profiles.ts");
const { flushPendingNuvioMutations, markWatchedInNuvio } =
  await import("../src/lib/nuvio/nuvio-sync.ts");

const CHILD = { age: 7, curfewMinutes: 60, parentPinHash: "a hash" };
const OF_TWO = {
  "harbor.nuvio.kid.2": JSON.stringify(CHILD),
  "harbor.nuvio.locked-tabs.2": '["addons"]',
  "harbor.nuvio.local-avatar.2": "data:image/webp;base64,AAAA",
};
const ofTwo = () => Object.keys(OF_TWO).filter((name) => localStorage.getItem(name) !== null);

/** Two is a child and sees a film without a connection. Then the sign-in runs out. */
async function signInRunsOut() {
  const family = nuvioFamily();
  for (const [name, value] of Object.entries(OF_TWO)) localStorage.setItem(name, value);
  localStorage.setItem("harbor.theme-session.nuvio", '{"token":"t","user":{"id":"of the family"}}');
  updateNuvioState({ activeProfileIndex: 2 });
  family.answers = () => false;
  await markWatchedInNuvio(2, "tt1");
  family.answers = () => true;
  family.endSignIn();
  await pullNuvioProfiles();
  assert.equal(isNuvioSignedIn(), false);
  return family;
}

/** Somebody signs in, and what waits is sent. */
async function signIn() {
  const { ok } = await signInWithEmailPassword("somebody@home.example", "secret");
  assert.ok(ok);
  await flushPendingNuvioMutations();
  await settled();
}

test("who signs in again finds everything that only this PC has", async () => {
  const family = await signInRunsOut();
  await signIn();
  assert.deepEqual(ofTwo(), Object.keys(OF_TWO));
  assert.deepEqual(nuvioKidOf(2), CHILD, "a child's profile stays one");
  assert.deepEqual(family.of(2).watched, ["tt1"], "what waited is in the account");
  assert.equal(loadNuvioState().activeProfileIndex, 2);
  assert.ok(localStorage.getItem("harbor.theme-session.nuvio"));
});

test("Harbor uses Nuvio from a sign-in on", async () => {
  await signInRunsOut();
  localStorage.setItem("harbor.account-provider", "stremio");
  await signIn();
  assert.equal(localStorage.getItem("harbor.account-provider"), "nuvio");
});

test("somebody else who signs in finds nothing of the family before", async () => {
  const family = await signInRunsOut();
  family.changeAccount("22222222-2222-4222-8222-222222222222");
  for (const place of [1, 2]) family.about(place).name = `Other ${place}`;
  await signIn();
  updateNuvioState({ activeProfileIndex: 2 });
  await flushPendingNuvioMutations();
  assert.deepEqual(
    loadNuvioState().profiles.map((p) => p.name),
    ["Other 1", "Other 2"],
  );
  assert.deepEqual(ofTwo(), []);
  assert.deepEqual(family.of(2).watched, []);
  assert.equal(localStorage.getItem("harbor.theme-session.nuvio"), null);
});

test("the names of the family before do not stay when the first answer fails", async () => {
  const family = await signInRunsOut();
  family.changeAccount("22222222-2222-4222-8222-222222222222");
  family.answers = (_request, command) => !command.endsWith("profiles");
  await signIn();
  assert.deepEqual(loadNuvioState().profiles, []);
  assert.equal(loadNuvioState().activeProfileIndex, 1);
});

test("nothing about a PIN comes to this PC with a sign-in", async () => {
  await signInRunsOut();
  await signIn();
  assert.ok(!JSON.stringify(loadNuvioState()).includes("hash of the PIN"));
});
