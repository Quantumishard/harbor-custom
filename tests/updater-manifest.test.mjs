import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { buildManifest } from "../scripts/updater-manifest.mjs";

const SIGNATURE = Buffer.from("untrusted comment: signature from tauri secret key\nRUT\n").toString(
  "base64",
);

function release(files) {
  const assets = mkdtempSync(join(tmpdir(), "harbor-manifest-"));
  const sigs = join(assets, "sigs");
  mkdirSync(sigs);
  for (const [name, signed] of files) {
    writeFileSync(join(assets, name), "x".repeat(64));
    if (signed) writeFileSync(join(sigs, `${name}.sig`), `${SIGNATURE}\n`);
  }
  return { assets, sigs };
}

test("latest.json follows the Tauri v2 static format with inline signatures and a Shipyard block", () => {
  const { assets, sigs } = release([
    ["harbor-shipyard-v1.0.5-beta-windows.exe", true],
    ["Harbor_1.0.5_beta_macos-apple-silicon-aarch64.app.tar.gz", true],
    ["Harbor_1.0.5_beta_macos-apple-silicon-aarch64.dmg", false],
    ["Harbor_1.0.5_beta_macos-intel-x64.app.tar.gz", true],
    ["Harbor_1.0.5_amd64.AppImage", true],
    ["Harbor_1.0.5_amd64.deb", false],
    ["Harbor_1.0.5_aarch64.AppImage", true],
    ["Harbor_1.0.5_arm64.deb", false],
  ]);
  try {
    const manifest = buildManifest({
      repo: "HarborCommunity/Harbor",
      tag: "v1.0.5-beta",
      version: "1.0.5",
      assetDir: assets,
      sigDir: sigs,
      notes: "Fixes",
      now: new Date("2026-12-01T10:00:00.123Z"),
    });
    const base = "https://github.com/HarborCommunity/Harbor/releases/download/v1.0.5-beta";
    assert.equal(manifest.version, "1.0.5");
    assert.equal(manifest.pub_date, "2026-12-01T10:00:00Z");
    assert.deepEqual(Object.keys(manifest.platforms).sort(), [
      "darwin-aarch64",
      "linux-aarch64",
      "linux-x86_64",
      "windows-x86_64",
    ]);
    assert.equal(manifest.platforms["linux-x86_64"].url, `${base}/Harbor_1.0.5_amd64.AppImage`);
    assert.equal(manifest.platforms["linux-aarch64"].url, `${base}/Harbor_1.0.5_aarch64.AppImage`);
    assert.equal(manifest.platforms["darwin-aarch64"].signature, SIGNATURE);
    assert.deepEqual(manifest.installer["windows-x86_64"], {
      url: `${base}/harbor-shipyard-v1.0.5-beta-windows.exe`,
      signature: SIGNATURE,
      size: 64,
      payloadVersion: 1000005,
    });
  } finally {
    rmSync(assets, { recursive: true, force: true });
  }
});

test("a release without a signed Windows or Apple silicon artifact is refused", () => {
  const { assets, sigs } = release([
    ["harbor-shipyard-v1.0.5-beta-windows.exe", false],
    ["Harbor_1.0.5_beta_macos-apple-silicon-aarch64.app.tar.gz", true],
  ]);
  try {
    assert.throws(
      () =>
        buildManifest({
          repo: "HarborCommunity/Harbor",
          tag: "v1.0.5",
          version: "1.0.5",
          assetDir: assets,
          sigDir: sigs,
          notes: "",
        }),
      /harbor-shipyard-v1\.0\.5-beta-windows\.exe\.sig/,
    );
  } finally {
    rmSync(assets, { recursive: true, force: true });
  }
});

test("the download table lists the phone and TV apps beside the desktop files", () => {
  const table = execFileSync(
    process.execPath,
    [
      "scripts/release-assets.mjs",
      "HarborCommunity/Harbor",
      "v1.0.5",
      "Harbor_1.0.5_arm64.deb",
      "Harbor-1.0.5-phone-arm64.apk",
      "Harbor-1.0.5-tv-arm64.apk",
      "app.harbor.tv_1.0.5_all.ipk",
      "latest.json",
    ],
    { encoding: "utf8" },
  );
  assert.deepEqual(
    table
      .trim()
      .split("\n")
      .slice(2)
      .map((row) => [row.split("|")[1].trim(), row.match(/\/([^/]+)\) \|$/)[1]]),
    [
      ["Linux (arm64)", "Harbor_1.0.5_arm64.deb"],
      ["Android phone", "Harbor-1.0.5-phone-arm64.apk"],
      ["Android TV", "Harbor-1.0.5-tv-arm64.apk"],
      ["LG TV (webOS 22 or newer)", "app.harbor.tv_1.0.5_all.ipk"],
    ],
  );
});
