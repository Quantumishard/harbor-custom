// @ts-expect-error Node test types are intentionally outside the browser-only tsconfig.
import assert from "node:assert/strict";
// @ts-expect-error Node test types are intentionally outside the browser-only tsconfig.
import test from "node:test";
import { mpvWindowPolicy } from "../src/lib/player/mpv-window-policy.ts";
import { mpvBridgeHarness, flushBridge } from "./helpers/mpv-bridge-harness.ts";

const defaults = {
  playerMpvEmbed: true,
  playerHdrToSdr: true,
};

test("Linux SDR retains the saved embed preference", () => {
  assert.deepEqual(mpvWindowPolicy(defaults, true), {
    linuxHdrWindow: false,
    linuxHdrEmbedded: false,
    embed: true,
  });
  assert.equal(mpvWindowPolicy({ ...defaults, playerMpvEmbed: false }, true).embed, false);
});

test("Linux native HDR forces a separate window, then restores embedding when SDR returns", () => {
  const settings = { ...defaults, playerHdrToSdr: false };
  assert.deepEqual(mpvWindowPolicy(settings, true), {
    linuxHdrWindow: true,
    linuxHdrEmbedded: false,
    embed: false,
  });
  assert.equal(settings.playerMpvEmbed, true);
  assert.equal(mpvWindowPolicy({ ...settings, playerHdrToSdr: true }, true).embed, true);
  assert.equal(mpvWindowPolicy({ ...settings, playerMpvEmbed: false }, true).embed, false);
});

test("outside Linux the embed preference is independent of HDR output", () => {
  for (const playerMpvEmbed of [false, true]) {
    for (const playerHdrToSdr of [false, true]) {
      assert.equal(
        mpvWindowPolicy({ playerMpvEmbed, playerHdrToSdr }, false).embed,
        playerMpvEmbed,
      );
    }
  }
});

test("native Linux HDR live bridge does not reset native SDR fallback or negotiated output", async () => {
  const h = mpvBridgeHarness(undefined, { anime4k: false, hdrToSdr: false, embed: false }, "linux");
  h.bridge.setHdrToSdr?.(false, false);
  await flushBridge();
  assert.equal(h.commands.filter((c) => c.command === "mpv_set_property").length, 0);
});

test("Linux SDR mode still applies tone mapping", async () => {
  const h = mpvBridgeHarness(undefined, { anime4k: false, hdrToSdr: true, embed: true }, "linux");
  h.bridge.setHdrToSdr?.(true, false);
  await flushBridge();
  assert.ok(h.commands.some((c) => c.args.name === "target-trc" && c.args.value === "bt.1886"));
});

test("experimental Linux HDR requires both explicit selection and a configured native library", () => {
  const selected = { ...defaults, playerHdrToSdr: false, playerLinuxEmbeddedHdr: true };
  assert.equal(mpvWindowPolicy(selected, true).linuxHdrWindow, true);
  assert.equal(mpvWindowPolicy(selected, true).embed, false);
  assert.deepEqual(mpvWindowPolicy(selected, true, true), {
    linuxHdrWindow: false,
    linuxHdrEmbedded: true,
    embed: true,
  });
  assert.equal(mpvWindowPolicy({ ...selected, playerMpvEmbed: false }, true, true).embed, true);
  assert.equal(
    mpvWindowPolicy({ ...selected, playerHdrToSdr: true }, true, true).linuxHdrEmbedded,
    false,
  );
  assert.equal(
    mpvWindowPolicy({ ...selected, playerLinuxEmbeddedHdr: false }, true, true).linuxHdrWindow,
    true,
  );
  assert.equal(mpvWindowPolicy(selected, false, true).linuxHdrEmbedded, false);
});

test("experimental native HDR keeps its PQ target fixed during frontend live updates", async () => {
  const h = mpvBridgeHarness(
    undefined,
    { anime4k: false, hdrToSdr: false, embed: true, linuxEmbeddedHdr: true },
    "linux",
  );
  h.bridge.setHdrToSdr?.(false, false);
  await flushBridge();
  assert.equal(h.commands.filter((c) => c.command === "mpv_set_property").length, 0);
});
