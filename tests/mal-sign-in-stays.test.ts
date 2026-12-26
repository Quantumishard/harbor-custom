import assert from "node:assert/strict";
import test, { beforeEach } from "node:test";
import { signedOut } from "./helpers/addon-accounts.ts";
import { down, flaky, json } from "./helpers/flaky-service.ts";

const { getSession, setSession } = await import("../src/lib/mal/session.ts");
const { sameMalSession } = await import("../src/lib/mal/session-owner.ts");
const { validateMalSession } = await import("../src/lib/mal/validate.ts");

// The PC itself has a connection all the time.
Object.defineProperty(globalThis, "navigator", { value: { onLine: true } });

const HOUR = 3_600_000;
const held = {
  accessToken: "made-up",
  refreshToken: "made-up",
  createdAt: Date.now(),
  expiresAt: Date.now() + HOUR,
  userName: "one",
};
const offline = new Error("offline");
const renewed = { access_token: "newer", refresh_token: "newer", expires_in: 3_600 };

/** Harbor is opened, and MyAnimeList gives these answers. */
async function open(...replies: unknown[]) {
  const service = flaky(...replies);
  globalThis.fetch = service.fetch as typeof fetch;
  await validateMalSession();
  return service.asked.length;
}

beforeEach(() => {
  signedOut();
  setSession(held);
});

for (const [when, replies] of [
  ["it cannot be reached", [offline]],
  ["it is down", [down()]],
  ["it is lost halfway through the renewal", [down(401), offline]],
  ["it is down for the renewal", [down(401), down()]],
] as const)
  test(`one stays signed in to MyAnimeList when ${when}`, async () => {
    await open(...replies);
    assert.equal(getSession(), held);
  });

test("a sign-in that is over is renewed", async () => {
  await open(down(401), json(renewed));
  assert.equal(getSession()?.accessToken, "newer");
});

test("a sign-in that MyAnimeList does not renew any more has ended", async () => {
  await open(down(401), down(400));
  assert.equal(getSession(), null);
});

const wearing = (picture: string) => json({ id: 1, name: "one", picture });

test("a new picture is still the same sign-in", async () => {
  await open(wearing("new.png"));
  assert.equal(getSession()?.avatar, "new.png");
  assert.ok(sameMalSession(held, getSession()));
});

test("a name that did not come at the sign-in comes at the next start", async () => {
  const signedIn = { ...held, userName: "unknown", avatar: "old.png" };
  setSession(signedIn);
  await open(wearing("old.png"));
  assert.equal(getSession()?.userName, "one");
  assert.ok(sameMalSession(signedIn, getSession()));
});

test("the picture stays when MyAnimeList is down, or has nothing new", async () => {
  const signedIn = { ...held, avatar: "old.png" };
  setSession(signedIn);
  await open(new Response("{}", { status: 503 }));
  await open(wearing("old.png"));
  assert.equal(getSession(), signedIn);
});

test("who has signed out meanwhile stays signed out", async () => {
  const opened = open(wearing("new.png"));
  setSession(null);
  await opened;
  assert.equal(getSession(), null);
});
