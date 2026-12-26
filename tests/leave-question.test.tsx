import { wholeHarbor } from "./helpers/whole-harbor.tsx";
import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";

const { closeLeaveConfirm, getLeaveConfirm } = await import("../src/lib/player/leave-confirm.ts");

/** The first episode plays, and Harbor asks whether to leave it. */
async function isAskedToLeave(t: TestContext) {
  const harbor = await wholeHarbor(t, { mpv_probe: () => ({ available: true }) });
  t.after(closeLeaveConfirm);
  await harbor.wants(1);
  await harbor.finds();
  await harbor.runs();
  await harbor.press("Escape");
  assert.equal(getLeaveConfirm().open, true);
  return harbor;
}

test("Escape still asks before leaving a film that broke off", async (t) => {
  const harbor = await wholeHarbor(t, { mpv_probe: () => ({ available: true }) });
  t.after(closeLeaveConfirm);
  await harbor.wants(1);
  await harbor.finds();
  await harbor.runs();
  await harbor.breaksOff();
  assert.ok(document.querySelector('[role="alertdialog"]'));
  await harbor.press("Escape");
  assert.equal(getLeaveConfirm().open, true);
});

// "Leave" would note the place of the new episode under the one that has ended.
test("the question whether to leave goes when the next episode begins by itself", async (t) => {
  const harbor = await isAskedToLeave(t);
  await harbor.ends();
  assert.equal(harbor.isLooking(), true);
  await harbor.finds();
  await harbor.runs();
  assert.equal(getLeaveConfirm().open, false);
});

test("the question whether to leave goes when the phone opens a title", async (t) => {
  const harbor = await isAskedToLeave(t);
  await harbor.opensTitle();
  assert.equal(getLeaveConfirm().open, false);
});
