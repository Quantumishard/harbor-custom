import "./_localstorage-stub.ts";
import assert from "node:assert/strict";
import test from "node:test";
import { cwProfileScope } from "../src/lib/cw-profile.ts";

test("a card reads shared settings once and follows provider and privacy changes", (t) => {
  const shared = "harbor.settings.shared";
  localStorage.setItem(
    "harbor.profiles.v1",
    JSON.stringify({
      activeId: "guest",
      profiles: [
        { id: "owner", isPrimary: true },
        { id: "guest", shareStremioWith: "owner" },
      ],
    }),
  );
  localStorage.setItem(shared, JSON.stringify({ cwPerProfile: true }));
  const read = t.mock.method(localStorage, "getItem");
  assert.deepEqual(cwProfileScope(), { profileId: "guest", sharedId: "owner", private: true });
  assert.equal(read.mock.calls.filter(({ arguments: [key] }) => key === shared).length, 1);
  localStorage.setItem(shared, JSON.stringify({ accountProvider: "nuvio" }));
  localStorage.setItem("harbor.nuvio.state.v1", JSON.stringify({ activeProfileIndex: 4 }));
  assert.deepEqual(cwProfileScope(), { profileId: "nuvio-4", sharedId: "nuvio-4", private: true });
  localStorage.setItem(shared, JSON.stringify({ cwPerProfile: false }));
  assert.deepEqual(cwProfileScope(), { profileId: "guest", sharedId: "owner", private: false });
  localStorage.setItem("harbor.account-provider", "nuvio");
  assert.equal(cwProfileScope().profileId, "nuvio-4");
  localStorage.clear();
});

test("an unlinked card respects its own privacy before the shared fallback", () => {
  localStorage.setItem(
    "harbor.profiles.v1",
    JSON.stringify({
      activeId: "a",
      profiles: [
        { id: "a", settingsLinked: false },
        { id: "b", shareStremioWith: "a" },
      ],
    }),
  );
  localStorage.setItem("harbor.settings.shared", JSON.stringify({ cwPerProfile: true }));
  localStorage.setItem("harbor.settings.a", JSON.stringify({ cwPerProfile: false }));
  assert.equal(cwProfileScope().private, false);
  localStorage.removeItem("harbor.settings.a");
  assert.equal(cwProfileScope().private, true);
  localStorage.clear();
});
