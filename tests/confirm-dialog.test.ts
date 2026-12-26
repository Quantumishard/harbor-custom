import assert from "node:assert/strict";
import test from "node:test";
import {
  getConfirmActionState,
  resolveConfirmAction,
  subscribeConfirmAction,
} from "../src/lib/confirm-action.ts";
import { alertDialog, confirmDialog } from "../src/lib/dialog.ts";

const asked: string[] = [];
Object.defineProperty(globalThis, "window", {
  configurable: true,
  value: {
    confirm: (message: string) => {
      asked.push(message);
      return true;
    },
    alert: (message: string) => void asked.push(message),
  },
});

test("a window without Harbor's own dialog falls back to the system one", async () => {
  assert.equal(await confirmDialog("Delete it?"), true);
  await alertDialog("Could not read the file.");
  assert.deepEqual(asked, ["Delete it?", "Could not read the file."]);
});

test("questions and notices are shown in Harbor's own dialog when it is there", async () => {
  asked.length = 0;
  const leave = subscribeConfirmAction(() => {});
  const answer = confirmDialog("Delete it?");
  assert.deepEqual(getConfirmActionState(), { open: true, message: "Delete it?" });
  resolveConfirmAction(true);
  assert.equal(await answer, true);

  const read = alertDialog("Could not read the file.");
  assert.equal(getConfirmActionState().notice, true);
  resolveConfirmAction(false);
  await read;
  assert.deepEqual(asked, []);
  leave();
});
