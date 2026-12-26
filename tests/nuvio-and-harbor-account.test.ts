import assert from "node:assert/strict";
import test from "node:test";
import { nuvioFamily } from "./helpers/nuvio-family.ts";

const { signOutNuvio } = await import("../src/lib/nuvio/nuvio-auth.ts");
const { pullNuvioProfiles, setActiveNuvioProfile } =
  await import("../src/lib/nuvio/nuvio-profiles.ts");
const { dmDraft, rememberDmDraft } = await import("../src/lib/social/dm-drafts.ts");
await import("../src/lib/social/dm-store.ts");
const { captureSessionScope, currentAuthor, reloadSession } =
  await import("../src/lib/theme-auth.ts");

/** One is signed in to Harbor as well, and has written half a message. */
function writing() {
  const family = nuvioFamily();
  const session = { token: "made-up", user: { id: "one", username: "one" } };
  localStorage.setItem("harbor.theme-session.nuvio", JSON.stringify(session));
  reloadSession(true);
  rememberDmDraft("a friend", { text: "Are you", replyTo: null, image: null });
  return { family, isCurrent: captureSessionScope() };
}
const written = () => dmDraft("a friend").text;

test("Nuvio renews its sign-in: nobody else has come to the Harbor account", async () => {
  const { family, isCurrent } = writing();
  family.anHourLater();
  await pullNuvioProfiles();
  assert.ok(family.asked.includes("token"));
  assert.deepEqual([isCurrent(), written()], [true, "Are you"]);
});

test("another profile opens: what the one before did is over", () => {
  const { isCurrent } = writing();
  setActiveNuvioProfile(2);
  assert.deepEqual([isCurrent(), written()], [false, ""]);
});

test("Nuvio is signed out: the Harbor account that belonged to it is, too", async () => {
  const { isCurrent } = writing();
  await signOutNuvio();
  assert.deepEqual([isCurrent(), written(), currentAuthor()], [false, "", null]);
});
