import assert from "node:assert/strict";
import test from "node:test";
import type { ReactNode } from "react";
import { act } from "./helpers/picker-dom.tsx";
import { click, settle } from "./helpers/window-keys.tsx";
import { openWithNuvio } from "./helpers/harbor-page.tsx";
import { nuvioFamily } from "./helpers/nuvio-family.ts";

const { AccountMenuFloating } = await import("@/chrome/account-menu/account-menu-floating");
const { CurfewGuard } = await import("@/components/curfew-guard");
const { ProfilePickerModal } = await import("@/components/profile-picker/picker-modal");
const { saveCurfew } = await import("@/lib/curfew");
const { loadNuvioState, saveNuvioState } = await import("@/lib/nuvio/nuvio-client");
const { hashProfilePassword } = await import("@/lib/profile-password");
const { openAccountMenu } = await import("@/lib/social/account-menu-open");

const KID = { age: 7, curfewMinutes: 60, parentPinHash: await hashProfilePassword("1234") };

/** Two is a child, whose profile is open and whose hour is over. One has a PIN. */
const withChild = (part: ReactNode, kid: typeof KID | null = KID) =>
  openWithNuvio(part, () => {
    const family = nuvioFamily({ one: "4321" });
    if (kid) localStorage.setItem("harbor.nuvio.kid.2", JSON.stringify(kid));
    saveNuvioState({ ...loadNuvioState(), activeProfileIndex: 2 });
    const now = new Date();
    const date = `${now.getFullYear()}-${now.getMonth() + 1}-${now.getDate()}`;
    saveCurfew("nuvio-2", { date, seconds: 60 * 60, unlocked: false });
    return family;
  });

const windows = () =>
  [...document.querySelectorAll('[role="dialog"]')].map((box) => box.getAttribute("aria-label"));
const open = () => loadNuvioState().activeProfileIndex;
/** Checking a PIN that this PC has seen before takes a moment. */
async function typePin(pin: string) {
  const asked = String(windows());
  for (const digit of pin) await click(digit);
  for (let waits = 0; String(windows()) === asked && waits < 50; waits++) await settle();
}

test("the time limit of a child's Nuvio profile holds", async () => {
  const { unmount } = await withChild(<CurfewGuard />);
  try {
    assert.deepEqual(windows(), ["Time's up!"]);
  } finally {
    await unmount();
  }
});

test("the account menu opens a Nuvio profile past its PIN, and a child's past the parent's", async () => {
  for (const kid of [KID, null]) {
    const page = (
      <>
        <AccountMenuFloating />
        <ProfilePickerModal />
      </>
    );
    const { unmount } = await withChild(page, kid);
    try {
      await act(() => openAccountMenu());
      await settle();
      await click(/One/);
      if (kid) {
        assert.deepEqual([windows(), open()], [["Grown-ups only"], 2]);
        await typePin("1234");
      }
      assert.deepEqual([windows(), open()], [["Choose a profile"], 2]);
      await typePin("4321");
      assert.deepEqual([windows(), open()], [[], 1]);
    } finally {
      await unmount();
    }
  }
});
