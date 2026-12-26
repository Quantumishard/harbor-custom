// @ts-expect-error Node test types are intentionally outside the browser-only tsconfig.
import assert from "node:assert/strict";
// @ts-expect-error Node test types are intentionally outside the browser-only tsconfig.
import test from "node:test";
import "./_localstorage-stub.ts";

// A Rust user-data.json behind a fake Tauri bridge.
let userDataFile: string | null = null;
(globalThis as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__ = {
  invoke: async (cmd: string, args: { content?: string }) => {
    if (cmd === "user_data_read") return userDataFile;
    if (cmd === "user_data_write") {
      userDataFile = args.content ?? null;
      return null;
    }
    throw new Error(`unexpected command ${cmd}`);
  },
  transformCallback: () => 0,
};

const fileKeys = () => JSON.parse(userDataFile ?? "{}") as Record<string, string>;
const ROSTER = JSON.stringify({
  activeId: "p_old",
  profiles: [
    { id: "p_old", name: "Main", isPrimary: true, passwordHash: null, kid: null },
    { id: "p_kid", name: "Kid", isPrimary: false, passwordHash: null, kid: { age: 7 } },
  ],
});
const ONBOARDING = JSON.stringify({ onboarded: true, nudges: { "content-advisory": true } });
const WATCHLIST = JSON.stringify([{ id: "tt0111161", type: "movie", name: "Heat", addedAt: 1 }]);

// Profile readers are imported before user-data.json is read, as main.tsx imports App before mount().
const profiles = await import("../src/lib/active-profile-id.ts");
const watchlist = await import("../src/lib/watchlist.ts");

test("after a WebView wipe the restored roster keeps the profile its per-profile keys belong to", async () => {
  localStorage.clear();
  userDataFile = JSON.stringify({
    "harbor.profiles.v1": ROSTER,
    "harbor.onboarding": ONBOARDING,
    "harbor.watchlist.v1.p_old": WATCHLIST,
  });
  assert.equal(profiles.activeProfileId(), "default");
  const store = await import("../src/lib/durable-store.ts?case=wipe");
  await store.loadDurableStore();
  assert.equal(profiles.activeProfileId(), "p_old");
  assert.equal(profiles.primaryProfileId(), "p_old");
  assert.equal(watchlist.watchlistHas("tt0111161"), true);
  assert.equal(localStorage.getItem("harbor.onboarding"), ONBOARDING);
});

test("an existing user's first launch after the update writes the roster without switching profile", async () => {
  localStorage.clear();
  userDataFile = JSON.stringify({ "harbor.watchlist.v1.p_old": WATCHLIST });
  localStorage.setItem("harbor.durable-store.v1", "1");
  localStorage.setItem("harbor.profiles.v1", ROSTER);
  localStorage.setItem("harbor.onboarding", ONBOARDING);
  localStorage.setItem("harbor.watchlist.v1.p_old", WATCHLIST);
  const store = await import("../src/lib/durable-store.ts?case=existing");
  await store.loadDurableStore();
  assert.equal(localStorage.getItem("harbor.profiles.v1"), ROSTER);
  assert.equal(profiles.activeProfileId(), "p_old");
  assert.deepEqual(fileKeys(), {
    "harbor.profiles.v1": ROSTER,
    "harbor.onboarding": ONBOARDING,
    "harbor.watchlist.v1.p_old": WATCHLIST,
  });
});

test("only the exact roster and onboarding keys are durable", async () => {
  const { isDurableKey } = await import("../src/lib/durable-store.ts");
  assert.equal(isDurableKey("harbor.profiles.v1"), true);
  assert.equal(isDurableKey("harbor.onboarding"), true);
  assert.equal(isDurableKey("harbor.onboarding.bp"), false);
  assert.equal(isDurableKey("harbor.profiles.v1.backup"), false);
  assert.equal(isDurableKey("harbor.profile.lastSelectAt"), false);
});
