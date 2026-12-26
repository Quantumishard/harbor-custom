import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { openWithNuvio } from "./helpers/harbor-page.tsx";
import { nuvioFamily } from "./helpers/nuvio-family.ts";
import { act } from "./helpers/picker-dom.tsx";
import { click, press, settle } from "./helpers/window-keys.tsx";

const { ProfilePickerModal } = await import("@/components/profile-picker/picker-modal");
const { loadNuvioState, updateNuvioState } = await import("@/lib/nuvio/nuvio-client");
const { clearNuvioSessionUnlocks, pullNuvioProfiles, verifyNuvioPin } =
  await import("@/lib/nuvio/nuvio-profiles");
const { useProfiles } = await import("@/lib/profiles");

type Pins = Parameters<typeof nuvioFamily>[0];
const LOCKED = { one: "1111" };
const BOTH = { one: "1111", two: "2222" };

/** Harbor with One and Two, who are told apart by a colour; `open` is the one who is here. */
async function home(t: TestContext, pins: Pins, open = 2) {
  t.mock.method(console, "error", () => {});
  clearNuvioSessionUnlocks();
  let now!: ReturnType<typeof useProfiles>;
  function Reads() {
    now = useProfiles();
    return null;
  }
  const { family, unmount, restart } = await openWithNuvio(
    <>
      <ProfilePickerModal />
      <Reads />
    </>,
    () => {
      const made = nuvioFamily(pins);
      made.about(2).avatar_color_hex = "#E53935";
      updateNuvioState({ activeProfileIndex: open });
      return made;
    },
  );
  t.after(unmount);
  await hears();
  // A PIN is asked at the start, and was given.
  for (const [place, pin] of [[1, pins?.one] as const, [2, pins?.two] as const])
    if (pin)
      await act(() => verifyNuvioPin(place, pin, { askAccount: true, skipProfilePull: true }));
  await act(() => now.closePicker());
  assert.deepEqual([asks(), now.activeId], [null, `nuvio-${open}`]);
  return { family, restart, now: () => now };
}

/** This PC hears what other devices did. */
async function hears() {
  await act(() => pullNuvioProfiles());
  await settle();
}

const asks = () => document.querySelector("[role='dialog']")?.getAttribute("aria-label") ?? null;
const LIST = "Choose a profile";

// The first test here, because nobody has changed a profile on this PC by then.
test("whoever is there stays when the account shows nobody for a moment", async (t) => {
  const { family, now } = await home(t, LOCKED);
  for (const showsNobody of [true, false]) {
    family.showsNobody = showsNobody;
    await hears();
    assert.deepEqual([asks(), now().activeId, now().activeProfile?.name], [null, "nuvio-2", "Two"]);
  }
});

test("the open profile is removed, and the next one asks for its PIN before it can be used", async (t) => {
  const { family, now } = await home(t, LOCKED);
  family.leave(2);
  await hears();
  assert.equal(asks(), LIST);
  await press("Escape");
  await act(() => now().closePicker());
  assert.equal(asks(), LIST);

  await click(/One/);
  for (const digit of "1111") await click(digit);
  // Checking a PIN takes a moment.
  for (let waits = 0; asks() && waits < 50; waits++) await settle();
  assert.deepEqual([asks(), now().activeId], [null, "nuvio-1"]);
});

test("the open profile is removed, and the next one without a PIN is just there", async (t) => {
  const { family, now } = await home(t, {});
  family.leave(2);
  await hears();
  assert.deepEqual([asks(), now().activeId], [null, "nuvio-1"]);
});

test("the next one asks as well when the open profile is removed on this PC", async (t) => {
  const { now } = await home(t, LOCKED);
  await act(() => now().deleteProfile("nuvio-2"));
  await settle();
  assert.deepEqual([asks(), now().activeId], [LIST, "nuvio-1"]);
});

test("somebody new with a PIN at the place of the open one asks", async (t) => {
  const { family } = await home(t, {});
  family.leave(2);
  family.join(2, "Three");
  family.choosePin(2, "3333");
  await hears();
  assert.equal(asks(), LIST);
});

test("somebody new with a PIN asks also when a change made here brings the news", async (t) => {
  const { family, now } = await home(t, {});
  family.leave(2);
  family.join(2, "Three");
  family.choosePin(2, "3333");
  await act(() => now().updateProfile("nuvio-1", { name: "Uno" }));
  await settle();
  assert.deepEqual([asks(), family.names], [LIST, { 1: "Uno", 2: "Three" }]);
});

test("nobody is asked when the open one is still there", async (t) => {
  const { family, now } = await home(t, BOTH, 1);
  family.leave(2);
  family.about(1).name = "Uno";
  await hears();
  assert.deepEqual([asks(), now().activeProfile?.name], [null, "Uno"]);
});

test("nobody is asked when the open one is the first now", async (t) => {
  const { family, now } = await home(t, BOTH);
  family.exchange();
  await hears();
  assert.deepEqual([asks(), now().activeId, now().activeProfile?.name], [null, "nuvio-1", "Two"]);
});

for (const somebody of [false, true])
  test(`whoever is the first now asks when the open one is removed${somebody ? " and somebody new is there" : ""}`, async (t) => {
    const { family } = await home(t, BOTH, 1);
    family.exchange();
    family.leave(2);
    if (somebody) {
      family.join(2, "Three");
      family.choosePin(2, "3333");
    }
    await hears();
    assert.equal(asks(), LIST);
  });

test("the PIN is asked when it is not sure who is there", async (t) => {
  const { family } = await home(t, BOTH, 1);
  family.exchange();
  family.about(2).name = "New";
  await hears();
  assert.equal(asks(), LIST);
});

test("a state that names a place where nobody is asks at the start", async (t) => {
  const { family, now, restart } = await home(t, LOCKED);
  family.answers = () => false;
  clearNuvioSessionUnlocks();
  const { profiles } = loadNuvioState();
  updateNuvioState({ profiles: profiles.slice(0, 1), activeProfileIndex: 2 });
  await restart();
  assert.deepEqual([asks(), now().activeId], [LIST, "nuvio-1"]);
  await act(() => now().closePicker());
  assert.equal(asks(), LIST);
});

test("nobody is asked for a Nuvio PIN when Harbor is not used with Nuvio", async (t) => {
  const { family } = await home(t, LOCKED);
  localStorage.setItem("harbor.account-provider", "stremio");
  family.leave(2);
  await hears();
  assert.equal(asks(), null);
});
