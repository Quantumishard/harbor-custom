import assert from "node:assert/strict";
import test from "node:test";
import { act } from "./helpers/picker-dom.tsx";
import { keepsTheKeys, left, named, onTop, openWindow, press } from "./helpers/window-keys.tsx";

const { ProfilesProvider } = await import("@/lib/profiles");
const { AvatarCatalogModal } = await import("@/components/avatar-picker/avatar-catalog-modal");

const none = () => {};

const avatars = (close: () => void) => (
  <ProfilesProvider>
    <AvatarCatalogModal current={null} onPick={none} onClose={close} />
  </ProfilesProvider>
);

test("the avatars keep the keys and start on the search", () => keepsTheKeys(avatars, "Search"));

const find = (name: string) =>
  [...document.querySelectorAll<HTMLElement>("button")].find(
    (b) => (b.getAttribute("aria-label") ?? b.textContent) === name,
  )!;

for (const [what, button] of [
  ["the help about avatar packs", "How packs work"],
  ["the colours behind an avatar", "Custom"],
] as const) {
  test(`Back closes ${what} and leaves the avatars open`, async () => {
    const view = await openWindow(avatars);
    try {
      const below = onTop();
      const opener = find(button);
      assert.ok(opener, "the button is there");
      await act(() => opener.focus());
      await press("Enter");
      assert.equal(onTop() !== below, true, "it lies on top");
      await press("ArrowDown");
      assert.ok(onTop()!.contains(document.activeElement), `the keys are on "${named()}"`);
      await press("Escape");
      assert.equal(onTop() === below, true, "the avatars are on top again");
      assert.equal(view.times(), 0);
      assert.equal(document.activeElement === opener, true, `the keys are on "${named()}"`);
      await press("Escape");
      assert.equal(view.times(), 1);
      assert.equal(left, 0);
    } finally {
      await view.unmount();
    }
  });
}
