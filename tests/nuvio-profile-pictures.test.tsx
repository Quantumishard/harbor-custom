import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { click } from "./helpers/window-keys.tsx";
import { openWithNuvio, pickPhoto, said } from "./helpers/harbor-page.tsx";
import { nuvioFamily } from "./helpers/nuvio-family.ts";

const { loadNuvioState, saveNuvioState } = await import("@/lib/nuvio/nuvio-client");
const { reloadSession } = await import("@/lib/theme-auth");
const { ProfileMedia } = await import("@/views/profile/profile-media");
const { IdentityTab } = await import("@/views/settings/account/identity-tab");
const { SettingsSidebar } = await import("@/views/settings/settings-sidebar");

const quiet = (t: TestContext) => {
  for (const kind of ["error", "warn"] as const) t.mock.method(console, kind, () => {});
};
const words = new Proxy({}, { get: () => ({ label: "", sub: "" }) }) as never;
const SETTINGS = {
  "Your profile": <IdentityTab />,
  "the menu of Settings": (
    <SettingsSidebar active="account" activeTab={null} meta={words} onSelect={() => {}} />
  ),
};

/** The people of a Nuvio account share a Harbor account as well; `photos` are those it took. */
function withHarborAccount(open: number) {
  const photos: string[] = [];
  const family = () => {
    const made = nuvioFamily();
    saveNuvioState({ ...loadNuvioState(), activeProfileIndex: open });
    const session = { token: "made-up", user: { id: "one", username: "one" } };
    localStorage.setItem("harbor.theme-session.nuvio", JSON.stringify(session));
    reloadSession(true);
    const others = globalThis.fetch;
    globalThis.fetch = (async (input: string, init?: RequestInit) => {
      if (!String(input).endsWith("/social/profile/avatar")) return others(input, init);
      photos.push(await ((init!.body as FormData).get("avatar") as Blob).text());
      return Response.json({ avatarUrl: `https://harbor.test/${photos.length}.webp` });
    }) as typeof fetch;
    return made;
  };
  return { photos, family };
}

for (const [name, page] of Object.entries(SETTINGS)) {
  test(`${name}: a photo that could not be saved says so, and the one before is back`, async (t) => {
    quiet(t);
    const { family, unmount } = await openWithNuvio(page);
    try {
      family.answers = () => false;
      await pickPhoto();
      assert.equal(said(), "Could not save. Try again.");
      assert.equal(loadNuvioState().profiles[0].avatar_url, null);
    } finally {
      await unmount();
    }
  });

  test(`${name}: the Harbor account wears the photo of the first person, of nobody else`, async () => {
    for (const open of [1, 2]) {
      const { photos, family } = withHarborAccount(open);
      const { family: all, unmount } = await openWithNuvio(page, family);
      try {
        await pickPhoto();
        assert.match(all.about(open).avatar_url!, /^https:/);
        assert.deepEqual(photos, open === 1 ? ["small"] : []);
      } finally {
        await unmount();
      }
    }
  });
}

test("a photo for the public profile leaves the pictures of the others alone", async () => {
  const { family } = withHarborAccount(2);
  const summary = { handle: "one", alias: "One" } as never;
  const page = <ProfileMedia summary={summary} onSaved={() => {}} />;
  const { family: all, unmount } = await openWithNuvio(page, family);
  try {
    await pickPhoto();
    await click("Save photo");
    const pictures = [all.about(1).avatar_url, all.about(2).avatar_url];
    assert.deepEqual(pictures, [null, "https://harbor.test/1.webp"]);
  } finally {
    await unmount();
  }
});
