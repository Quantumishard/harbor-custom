import test from "node:test";
import assert from "node:assert/strict";
import "./_localstorage-stub.ts";
import { mpvBridgeHarness, flushBridge } from "./helpers/mpv-bridge-harness.ts";

test("Windows starts with automatic output and migrates legacy HDR preferences once", async () => {
  Object.assign(window, {
    __TAURI_INTERNALS__: {},
    __TAURI_OS_PLUGIN_INTERNALS__: { platform: "windows" },
  });
  const { parseStoredSettings } = await import("../src/lib/settings/load.ts");
  const { serializeSettings } = await import("../src/lib/settings/profile-store.ts");
  assert.equal(parseStoredSettings(null).settings.playerHdrToSdr, false);
  for (const [legacy, forceSdr, embed] of [
    [{ playerHdrToSdr: true, playerHdrStage: "auto", playerHdrAuto: false }, false, true],
    [{ playerHdrToSdr: true, playerHdrStage: "off" }, true, true],
    [{ playerHdrToSdr: false, playerHdrStage: "auto", playerHdrAuto: true }, false, true],
    [{ playerHdrToSdr: false, playerHdrStage: "always" }, false, true],
    [{ playerHdrToSdr: false, playerHdrStage: "off", playerHdrOpaqueWindow: true }, false, false],
    [{ playerHdrToSdr: false, playerMpvEmbed: false }, false, false],
  ] as const) {
    const { settings } = parseStoredSettings(
      JSON.stringify({ _mpvEmbedV4: true, _mpvEmbedV3: true, ...legacy }),
    );
    assert.equal(settings.playerHdrToSdr, forceSdr);
    assert.equal(settings.playerMpvEmbed, embed);
    const saved = serializeSettings({
      ...settings,
      playerHdrToSdr: !forceSdr,
      playerMpvEmbed: !embed,
    });
    for (const key of ["playerHdrAuto", "playerHdrStage", "playerHdrOpaqueWindow"])
      assert.equal(key in JSON.parse(saved), false);
    const restored = parseStoredSettings(saved).settings;
    assert.equal(restored.playerHdrToSdr, !forceSdr);
    assert.equal(restored.playerMpvEmbed, !embed);
  }
});

test("Windows can force SDR and return to mpv's automatic target with Harbor tone mapping", async () => {
  for (const embed of [true, false]) {
    const h = mpvBridgeHarness(undefined, { anime4k: false, hdrToSdr: false, embed }, "windows");
    for (const force of [false, true, false]) {
      h.commands.length = 0;
      h.bridge.setHdrToSdr?.(force, false);
      await flushBridge();
      const props = new Map(
        h.commands
          .filter((c) => c.command === "mpv_set_property")
          .map((c) => [c.args.name, c.args.value]),
      );
      assert.equal(props.get("target-trc"), force ? "bt.1886" : "auto");
      assert.equal(props.get("target-prim"), force ? "bt.709" : "auto");
      assert.equal(props.get("target-colorspace-hint"), force ? "yes" : "auto");
      assert.equal(props.get("tone-mapping"), "spline");
      assert.equal(props.get("hdr-contrast-recovery"), "0.30");
    }
  }
});
