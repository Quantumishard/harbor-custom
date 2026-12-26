import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { openHarbor } from "./helpers/harbor-page.tsx";
import { act } from "./helpers/picker-dom.tsx";
import { click, press, settle } from "./helpers/window-keys.tsx";

const { ProfilePickerModal } = await import("@/components/profile-picker/picker-modal");
const { hashProfilePassword } = await import("@/lib/profile-password");
const { applyRoster, readLocalRoster } = await import("@/lib/profile-sync/roster-store");
const { useProfiles } = await import("@/lib/profiles");
globalThis.fetch = () => new Promise(() => {});

const PIN = await hashProfilePassword("1234");

/** Harbor with Ann, the first profile, and Ben, who is open and has no PIN. */
async function home(t: TestContext, annsPin: string | null) {
  let now!: ReturnType<typeof useProfiles>;
  function Reads() {
    now = useProfiles();
    return null;
  }
  const view = await openHarbor(
    <>
      <ProfilePickerModal />
      <Reads />
    </>,
    () => {
      const person = { avatar: null, color: "#888888", createdAt: 1, kid: null, hideContent: null };
      const profiles = [
        { ...person, id: "p-ann", name: "Ann", isPrimary: true, passwordHash: annsPin },
        { ...person, id: "p-ben", name: "Ben", isPrimary: false, passwordHash: null },
      ];
      const settings = JSON.stringify({ profilePromptInterval: "never" });
      localStorage.setItem("harbor.profiles.v1", JSON.stringify({ profiles, activeId: "p-ben" }));
      localStorage.setItem("harbor.settings", settings);
      localStorage.setItem("harbor.settings.shared", settings);
    },
  );
  t.after(view.unmount);
  return () => now;
}

/** The household removes Ben on another PC, and this one hears of it. */
async function benIsRemoved() {
  const ann = readLocalRoster().filter((one) => one.id === "p-ann");
  const plan = { replaceWith: ann, dropLocalIds: ["p-ben"], syncIdByLocalId: {} };
  await act(() => void applyRoster(plan));
  await settle();
}

const asks = () => document.querySelector("[role='dialog']")?.getAttribute("aria-label") ?? null;

test("the open profile is removed, and the next one asks for its PIN before it can be used", async (t) => {
  const now = await home(t, PIN);
  // Ann was here before Ben, and typed it in.
  await act(() => void now().selectProfile("p-ann", { unlocked: true }));
  await act(() => void now().selectProfile("p-ben"));
  assert.equal(asks(), null);

  await benIsRemoved();
  assert.equal(asks(), "Choose a profile");
  await press("Escape");
  await act(() => now().closePicker());
  assert.equal(asks(), "Choose a profile");

  await click(/Ann/);
  for (const digit of "1234") await click(digit);
  await settle(1000);
  assert.equal(asks(), null);
  assert.equal(now().activeId, "p-ann");
});

test("the question that has to be answered shows no cross, also after a list that had one", async (t) => {
  const now = await home(t, PIN);
  const cross = () => document.querySelector("[role='dialog'] button[aria-label='Close']") !== null;
  await act(() => now().openPicker());
  assert.equal(cross(), true);
  await act(() => now().closePicker());
  assert.equal(asks(), null);
  await benIsRemoved();
  assert.deepEqual([asks(), cross()], ["Choose a profile", false]);
});

test("the open profile is removed, and the next one without a PIN is just there", async (t) => {
  const now = await home(t, null);
  await benIsRemoved();
  assert.equal(asks(), null);
  assert.equal(now().activeId, "p-ann");
});
