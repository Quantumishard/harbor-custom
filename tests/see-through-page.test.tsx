import "./helpers/window-keys.tsx";
import { desktopWindows } from "./helpers/desktop-windows.ts";
import assert from "node:assert/strict";
import test from "node:test";

// Harbor asks once which PC this is, and remembers it.
Object.assign(window, {
  __TAURI_INTERNALS__: {},
  __TAURI_OS_PLUGIN_INTERNALS__: { platform: "macos" },
});
const { isMacDesktop } = await import("../src/lib/platform.ts");
assert.equal(isMacDesktop(), true);
Reflect.deleteProperty(window, "__TAURI_INTERNALS__");
const { wholeHarbor } = await import("./helpers/whole-harbor.tsx");

test("on a Mac, Harbor's pages are see-through for a film behind them only", async (t) => {
  const { does } = desktopWindows("1600x1000", "480x320");
  const desktop = { ...does, mpv_probe: () => ({ available: true }) };
  const harbor = await wholeHarbor(t, desktop, { pipBehavior: "native" });
  const isSeenThrough = () => document.documentElement.dataset.mpvEmbed === "1";
  await harbor.wants(1);
  await harbor.finds();
  await harbor.runs();
  assert.equal(isSeenThrough(), true);
  await harbor.press("u");
  assert.equal(isSeenThrough(), false);
});
