import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";
import {
  legacyServerPinned,
  normalizeServerUrl,
  serverHost,
  validServerAddress,
} from "@/lib/devices/device-cards";
import {
  enterBigPicture,
  exitBigPicture,
  getBigPictureState,
  popBigPicture,
  pushBigPicture,
} from "@/lib/big-picture";
import { deviceOptions } from "@/lib/devices/network";

test("A typed server address gains a scheme and an unreadable one keeps a name", () => {
  assert.equal(normalizeServerUrl(" 192.168.1.50:11470/ "), "http://192.168.1.50:11470");
  assert.equal(normalizeServerUrl("https://media.example/"), "https://media.example");
  assert.equal(normalizeServerUrl("  "), "");
  assert.equal(serverHost("http://192.168.1.50:11470"), "192.168.1.50:11470");
  assert.equal(serverHost("not an address"), "Stremio");
});

test("TV server input accepts host and port but rejects missing and malformed addresses", () => {
  for (const value of ["", "  ", "///", "https://", "ftp://host", "a b", "host:99999"]) {
    assert.equal(validServerAddress(value), false, value);
  }
  for (const value of [" 192.168.1.50:11470/ ", "https://media.example/", "[::1]:11470"]) {
    assert.equal(validServerAddress(value), true, value);
  }
});

test("A chosen paired device takes over from the saved Stremio server", () => {
  const base = { ...deviceOptions(), process: false, processingPeers: [], p2pPeers: [] };
  assert.equal(legacyServerPinned(base), false);
  assert.equal(legacyServerPinned({ ...base, engine: "", p2pPeers: ["pc"] }), true);
  assert.equal(legacyServerPinned({ ...base, engine: "auto", p2pPeers: ["pc"] }), false);
  assert.equal(
    legacyServerPinned({ ...base, engine: "auto", process: true, processingPeers: ["pc"] }),
    true,
  );
});

test("My Devices opens inside Big Picture and Back returns to settings", () => {
  enterBigPicture();
  pushBigPicture({ kind: "settings" });
  pushBigPicture({ kind: "devices" });
  assert.equal(getBigPictureState().stack.at(-1)?.kind, "devices");
  popBigPicture();
  assert.equal(getBigPictureState().active, true);
  assert.equal(getBigPictureState().stack.at(-1)?.kind, "settings");
  exitBigPicture();
  const source = readFileSync("src/components/device-center.tsx", "utf8");
  assert.doesNotMatch(source, /exitBigPicture/);
});

test("Every launch picture the webOS stylesheet uses exists", () => {
  const css = readFileSync("webos/launch.css", "utf8");
  const pictures = [...css.matchAll(/url\("\.\/([^"]+)"\)/g)].map((match) => match[1]);
  assert.ok(pictures.length >= 3);
  for (const picture of pictures) assert.ok(existsSync(`webos/${picture}`), picture);
});
