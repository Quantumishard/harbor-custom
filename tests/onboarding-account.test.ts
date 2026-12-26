import assert from "node:assert/strict";
import test from "node:test";
import "./_localstorage-stub.ts";
import { hookHarness } from "./helpers/hook-harness.ts";
import * as steps from "@/lib/onboarding-steps";
import { saveBase } from "@/lib/profile-sync/base-store";
import { docKey } from "@/lib/profile-sync/sections";

function setup(phone: boolean, replay = false) {
  localStorage.clear();
  const progress = {
    account: replay ? "account" : "",
    pulled: false,
    bringing: false,
    restored: false,
    done: [] as string[],
    services: [] as string[],
  };
  const harness = hookHarness("src/components/onboarding/use-setup-steps.ts", "useSetupSteps", {
    "@/lib/active-profile-id": { activeProfileId: () => "me" },
    "@/lib/layout-sync/owner": { settingsOwner: (id: string) => id },
    "@/lib/onboarding-steps": steps,
    "@/lib/platform": { drawsPhonePages: () => phone },
    "@/lib/profile-sync/id-map": { syncIdFor: (id: string) => id },
    "@/lib/settings-sync/platform": { syncPlatform: () => (phone ? "phone" : "desktop") },
    "@/lib/use-setup-progress": { useSetupProgress: () => progress },
  });
  const render = () => {
    harness.render(replay);
    return harness.render(replay);
  };
  render().next();
  render().next();
  assert.equal(render().step, "welcome");
  progress.account = "account";
  progress.bringing = true;
  function restore() {
    saveBase(docKey("prefs.shared", "me"), {
      v: 1,
      fields: { tmdbKey: "fixture", streaming: { prime: true }, preferredSubLangs: ["it"] },
    });
    saveBase(docKey(phone ? "prefs.phone" : "prefs.desktop", "me"), {
      v: 1,
      fields: { homeMode: "classic" },
    });
    Object.assign(progress, {
      pulled: true,
      bringing: false,
      restored: true,
      done: ["harbor", "stremio", "tmdb"],
      services: ["Trakt"],
    });
  }
  return { render, restore, progress };
}

test("a dot chosen during the first pull still opens the requested page", () => {
  const { render, restore } = setup(false);
  render().jump(render().steps.indexOf("taste"));
  assert.equal(render().step, "welcome");
  restore();
  assert.equal(render().step, "taste");
});

for (const phone of [true, false]) {
  const device = phone ? "phone" : "desktop";
  test(`${device} waits for the first pull, then uses the same shorter route for Back and dots`, () => {
    const { render, restore } = setup(phone);
    const before = render().steps;
    render().next();
    assert.equal(render().step, "welcome");
    assert.deepEqual(render().steps, before);
    restore();
    const route = ["splash", "language", "welcome", ...(phone ? [] : ["look"]), "taste", "done"];
    assert.deepEqual(render().steps, route);
    assert.equal(render().step, route[3]);
    assert.deepEqual(render().services, ["Stremio", "TMDB", "Trakt"]);
    render().back();
    assert.equal(render().step, "welcome");
    render().jump(route.indexOf("taste"));
    assert.equal(render().step, "taste");
  });

  test(`${device} keeps the normal route for empty accounts, unavailable sync and setup replay`, () => {
    for (const kind of ["empty", "offline", "replay"]) {
      const { render, progress, restore } = setup(phone, kind === "replay");
      progress.bringing = false;
      progress.pulled = kind === "empty";
      if (kind === "replay") restore();
      render().next();
      assert.equal(render().step, "layout");
      assert.deepEqual(render().steps, steps.setupSteps(phone));
    }
  });

  test(`${device} protects an edit on a late pull and skips an untouched step`, () => {
    for (const editing of [false, true]) {
      const { render, progress, restore } = setup(phone);
      progress.bringing = false;
      render().jump(render().steps.indexOf("tmdb"));
      if (editing) render().markEdited();
      restore();
      if (editing) {
        assert.equal(render().step, "tmdb");
        assert.deepEqual(render().steps, steps.setupSteps(phone));
        render().next();
      }
      assert.equal(render().step, "taste");
      render().back();
      assert.equal(render().step, phone ? "welcome" : "look");
    }
  });
}

test("only a choice for this device type and this profile covers layout", () => {
  localStorage.clear();
  saveBase(docKey("prefs.tv", "me"), { v: 1, fields: { homeMode: "classic" } });
  saveBase(docKey("prefs.phone", "other"), { v: 1, fields: { homeMode: "classic" } });
  saveBase(docKey("prefs.shared", "me"), {
    v: 1,
    fields: { preferredSubLangs: [], streaming: { prime: false } },
  });
  assert.deepEqual(
    steps.setupSteps(true, steps.receivedChoices("me", "phone")),
    steps.setupSteps(true),
  );
});
