import { wholeHarbor } from "./helpers/whole-harbor.tsx";
import { act } from "./helpers/picker-dom.tsx";
import { settle } from "./helpers/window-keys.tsx";
import assert from "node:assert/strict";
import test from "node:test";

const { enqueueManagedDownload } = await import("../src/lib/download/downloads-store.ts");

test("whoever closes a film without a line stays on the page they played it from", async (t) => {
  const harbor = await wholeHarbor(t, { mpv_probe: () => ({ available: true }) });
  enqueueManagedDownload({
    metaId: "book",
    title: "A book",
    path: "C:/books/one.epub",
    format: "epub",
    run: async () => {},
  });
  await harbor.opensTitle();
  await harbor.wants(1);
  await harbor.finds();
  await harbor.runs();
  Object.defineProperty(navigator, "onLine", { configurable: true, value: false });
  t.after(() => Reflect.deleteProperty(navigator, "onLine"));
  await act(() => window.dispatchEvent(new Event("offline")));
  await harbor.press("Escape");
  await harbor.press("Enter");
  await settle(2_000);
  assert.equal(harbor.hasFilm(), false);
  assert.match(harbor.text(), /You're offline\. Your downloads still play\./);
  assert.match(harbor.text(), /Episode 2/);
});
