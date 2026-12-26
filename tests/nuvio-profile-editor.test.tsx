import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { useEffect } from "react";
import { act } from "./helpers/picker-dom.tsx";
import { click, settle } from "./helpers/window-keys.tsx";
import { openWithNuvio, pickPhoto, said, typeInto } from "./helpers/harbor-page.tsx";
import { nuvioFamily } from "./helpers/nuvio-family.ts";

const { ProfilePickerModal } = await import("@/components/profile-picker/picker-modal");
const { useProfiles } = await import("@/lib/profiles");
const { loadNuvioState } = await import("@/lib/nuvio/nuvio-client");

const quiet = (t: TestContext) => {
  for (const kind of ["error", "warn"] as const) t.mock.method(console, kind, () => {});
};
const KID = { age: 5, curfewMinutes: 60, parentPinHash: "made-up" };
const kidOf = (place: number) =>
  JSON.parse(localStorage.getItem(`harbor.nuvio.kid.${place}`) ?? "null");

function Opens({ place }: { place: number | null }) {
  const { openPicker } = useProfiles();
  useEffect(() => {
    openPicker(place ? { kind: "edit", profileId: String(place) } : { kind: "create" });
  }, [openPicker, place]);
  return <ProfilePickerModal />;
}

/** The first person opens the editor for a profile, or for a new one. */
async function editor(place: number | null, family?: typeof nuvioFamily) {
  const view = await openWithNuvio(<Opens place={place} />, family);
  assert.ok(isOpen(), "the editor is open");
  return view;
}

const isOpen = () => document.querySelector("[data-profile-editor]") !== null;
const nameField = () => document.querySelector<HTMLInputElement>('[aria-label="Display name"]')!;

test("a profile that could not be saved says so, and keeps what was typed", async (t) => {
  quiet(t);
  const { family, unmount } = await editor(2);
  try {
    family.answers = () => false;
    await typeInto(nameField(), "Dos");
    await click("Save changes");
    assert.equal(said(), "Could not save. Try again.");
    assert.deepEqual([isOpen(), nameField()?.value], [true, "Dos"]);

    family.answers = () => true;
    await click("Save changes");
    assert.equal(family.names[2], "Dos");
    assert.equal(isOpen(), false);
  } finally {
    await unmount();
  }
});

for (const action of ["edit", "delete"]) {
  test(`an open editor cannot ${action} a replacement in the same slot`, async () => {
    const { family, unmount } = await editor(2);
    try {
      family.leave(2);
      family.join(2, "Three");
      if (action === "edit") {
        await pickPhoto();
        await typeInto(nameField(), "Dos");
        await click("Save changes");
      } else {
        await click("Delete profile");
        await click("Confirm");
      }
      assert.equal(family.names[2], "Three");
      assert.deepEqual(family.pictures, []);
      assert.equal(isOpen(), true);
      assert.ok(!family.asked.includes("sync_push_profiles"));
      assert.ok(!family.asked.includes("sync_delete_profile_data"));
    } finally {
      await unmount();
    }
  });
}

test("saving only child settings checks the original row even after a local refresh", async () => {
  const { family, unmount } = await editor(2);
  try {
    await click(/^Kids profile/);
    family.join(2, "Three");
    const { pullNuvioProfiles } = await import("@/lib/nuvio/nuvio-profiles");
    await act(() => pullNuvioProfiles());
    await click("Save changes");
    assert.equal(kidOf(2), null);
    assert.equal(isOpen(), true);
  } finally {
    await unmount();
  }
});

test("a new profile has its things at the place that the account gave it", async () => {
  const { family, unmount } = await editor(null);
  try {
    family.join(3, "Three");
    await typeInto(nameField(), "Four");
    await click(/^Kids profile/);
    await click("Create profile");
    assert.equal(family.names[4], "Four");
    assert.deepEqual([kidOf(3), kidOf(4)?.age], [null, 7]);
    assert.equal(loadNuvioState().activeProfileIndex, 4);
  } finally {
    await unmount();
  }
});

test("the locks of a new profile are kept with it", async () => {
  const { unmount } = await editor(null);
  try {
    await typeInto(nameField(), "Three");
    for (const button of [/^Security/, /^Sidebar access/, "Discover", "Save", "Back"])
      await click(button);
    await click("Create profile");
    const locks = JSON.parse(localStorage.getItem("harbor.nuvio.locked-tabs.3") ?? "null");
    assert.equal(locks?.discover, true);
  } finally {
    await unmount();
  }
});

test("a photo goes out small, and not at all once another picture took its place", async () => {
  for (const [replaced, picture] of [
    [false, "small"],
    [true, "built in"],
  ] as const) {
    const { family, unmount } = await editor(2);
    try {
      await pickPhoto();
      if (replaced) await click("Random avatar");
      await click("Save changes");
      assert.deepEqual(family.pictures, [picture]);
      assert.match(family.about(2).avatar_url!, /^https:/);
    } finally {
      await unmount();
    }
  }
});

test("the editor saves what was changed in it, and leaves what the phone changed", async () => {
  const phone = {
    name: "Zoe",
    avatar_color_hex: "#123456",
    avatar_id: "cat",
    uses_primary_addons: true,
    uses_primary_plugins: true,
  };
  for (const what of ["name", "picture"]) {
    const { family, unmount } = await editor(2, () => {
      const all = nuvioFamily();
      Object.assign(all.about(2), phone);
      return all;
    });
    try {
      if (what === "name") await typeInto(nameField(), "Dos");
      else await click("Random avatar");
      await click("Save changes");
      const { avatar_url, ...saved } = family.about(2);
      assert.deepEqual(saved, {
        ...phone,
        ...(what === "name" ? { name: "Dos" } : { avatar_id: null }),
      });
      assert.equal(avatar_url !== null, what === "picture");
    } finally {
      await unmount();
    }
  }
});

test("a child's profile is still one after it got another name", async () => {
  const { family, unmount } = await editor(2, () => {
    const all = nuvioFamily();
    localStorage.setItem("harbor.nuvio.kid.2", JSON.stringify(KID));
    return all;
  });
  try {
    await typeInto(nameField(), "Dos");
    await click("Save changes");
    assert.equal(family.names[2], "Dos");
    assert.deepEqual(kidOf(2), KID);
  } finally {
    await unmount();
  }
});

test("a profile that the account did not remove stays, and Harbor says so", async (t) => {
  quiet(t);
  const { family, unmount } = await editor(2);
  try {
    family.answers = () => false;
    await click("Delete profile");
    await click("Confirm");
    assert.match(said() ?? "", /^Couldn't delete the profile\./);
    assert.equal(isOpen(), true);
    family.answers = () => true;
    await click("Confirm");
    assert.deepEqual(family.names, { 1: "One" });
    assert.equal(isOpen(), false);
  } finally {
    await unmount();
  }
});

test("a profile that the account did not make the primary one says so", async (t) => {
  quiet(t);
  const { family, unmount } = await editor(2);
  try {
    family.answers = () => false;
    await click("Set as primary");
    await click("Confirm");
    assert.equal(said(), "Could not save. Try again.");
    assert.deepEqual(family.names, { 1: "One", 2: "Two" });
  } finally {
    await unmount();
  }
});

test("a new profile whose PIN was not taken says so", async (t) => {
  quiet(t);
  const { family, unmount } = await editor(null);
  try {
    family.answers = (_, command) => command !== "set_profile_pin";
    await typeInto(nameField(), "Three");
    await click(/PIN off/);
    await click(/Set PIN/);
    for (const digit of "12341234") {
      await act(() => window.dispatchEvent(new KeyboardEvent("keydown", { key: digit })));
      await settle();
    }
    await click(/back/i);
    await click("Create profile");
    assert.equal(family.names[3], "Three");
    assert.match(said() ?? "", /^No PIN set\./);
  } finally {
    await unmount();
  }
});
