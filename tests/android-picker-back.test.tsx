import { wholeHarbor } from "./helpers/whole-harbor.tsx";
import { act } from "./helpers/picker-dom.tsx";
import { settle } from "./helpers/window-keys.tsx";
import assert from "node:assert/strict";
import test from "node:test";

test("Android Back from the source list does not reopen a cancelled player", async (t) => {
  let back: (() => void) | undefined;
  const harbor = await wholeHarbor(t, {
    mpv_probe: () => ({ available: true }),
    "plugin:app|register_listener": (args) => {
      const { event, handler } = args as { event: string; handler: { onmessage: () => void } };
      if (event === "back-button") back = handler.onmessage;
    },
  });
  await harbor.wants(1);
  await harbor.finds();
  assert.equal(harbor.hasFilm(), true);
  Object.assign(window, { __TAURI_OS_PLUGIN_INTERNALS__: { platform: "android" } });
  await harbor.click("Cancel");
  assert.equal(harbor.hasFilm(), false);
  assert.ok(back);
  await act(back);
  await settle();
  assert.equal(harbor.hasFilm(), false);
  assert.ok(document.querySelector('[data-mobile-page="meta"], [data-detail-hero]'));
});
