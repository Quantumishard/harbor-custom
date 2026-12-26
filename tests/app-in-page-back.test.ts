import assert from "node:assert/strict";
import test from "node:test";
import {
  hasInPageBack,
  notifyLocalBackCapability,
  registerLocalBackCapability,
  subscribeInPageBack,
} from "../src/lib/app-back.ts";
import { consumeBack, pushBackHandler } from "../src/lib/back-intercept.ts";

test("Android's Back stays with the app while a tab shows its own page", () => {
  const seen: boolean[] = [];
  const stop = subscribeInPageBack(() => seen.push(hasInPageBack()));
  let reading = false;
  const unregister = registerLocalBackCapability(() => reading);
  assert.equal(hasInPageBack(), false);

  reading = true;
  notifyLocalBackCapability();
  let panelClosed = false;
  const closePanel = pushBackHandler(() => (panelClosed = true));
  assert.equal(consumeBack(), true);
  assert.equal(panelClosed, true);
  closePanel();
  assert.equal(hasInPageBack(), true, "the reader still answers Back after its panel closes");

  reading = false;
  notifyLocalBackCapability();
  assert.deepEqual(seen, [false, true, true, true, false]);

  unregister();
  stop();
  const after = seen.length;
  notifyLocalBackCapability();
  assert.equal(seen.length, after);
});
