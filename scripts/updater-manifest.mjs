#!/usr/bin/env node
// Usage: node scripts/updater-manifest.mjs --repo <owner/name> --tag <tag> --version <x.y.z> --assets <dir> --sigs <dir> --notes <file> --out <file>
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

// Windows points at the Shipyard installer; managed installs stage it from the installer block.
const PLATFORMS = [
  {
    key: "windows-x86_64",
    pattern: (v) => new RegExp(`^harbor-shipyard-v${v}-[a-z]+-windows\\.exe$`),
    required: true,
  },
  {
    key: "darwin-aarch64",
    pattern: (v) =>
      new RegExp(`^Harbor_${v}_(?:[a-z]+_)?macos-apple-silicon-aarch64\\.app\\.tar\\.gz$`),
    required: true,
  },
  {
    key: "linux-x86_64",
    pattern: (v) => new RegExp(`^Harbor_${v}_amd64\\.AppImage$`),
    required: false,
  },
  {
    key: "linux-aarch64",
    pattern: (v) => new RegExp(`^Harbor_${v}_aarch64\\.AppImage$`),
    required: false,
  },
];

export function payloadVersion(version) {
  const [major, minor, patch] = version.split(".").map(Number);
  return major * 1_000_000 + minor * 1_000 + patch;
}

export function buildManifest({ repo, tag, version, assetDir, sigDir, notes, now = new Date() }) {
  if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error(`version must be x.y.z, got ${version}`);
  const escaped = version.replaceAll(".", "\\.");
  const names = readdirSync(assetDir);
  const base = `https://github.com/${repo}/releases/download/${encodeURIComponent(tag)}`;
  const platforms = {};
  const missing = [];
  let shipyard = null;
  for (const { key, pattern, required } of PLATFORMS) {
    const file = names.find((name) => pattern(escaped).test(name));
    const sigPath = file && join(sigDir, `${file}.sig`);
    const signature = sigPath && existsSync(sigPath) ? readFileSync(sigPath, "utf8").trim() : "";
    if (!file || !signature) {
      if (required) missing.push(file ? `${file}.sig` : key);
      else console.warn(`warning: no signed ${key} artifact, so that platform is left out`);
      continue;
    }
    platforms[key] = { url: `${base}/${encodeURIComponent(file)}`, signature };
    if (key === "windows-x86_64") shipyard = file;
  }
  if (missing.length) throw new Error(`missing updater artifacts: ${missing.join(", ")}`);
  const windows = platforms["windows-x86_64"];
  return {
    version,
    notes,
    pub_date: now.toISOString().replace(/\.\d{3}Z$/, "Z"),
    platforms,
    installer: {
      "windows-x86_64": {
        url: windows.url,
        signature: windows.signature,
        size: statSync(join(assetDir, shipyard)).size,
        payloadVersion: payloadVersion(version),
      },
    },
  };
}

function flag(name) {
  const i = process.argv.indexOf(`--${name}`);
  const value = i === -1 ? undefined : process.argv[i + 1];
  if (!value || value.startsWith("--")) {
    console.error(
      "usage: node scripts/updater-manifest.mjs --repo <owner/name> --tag <tag> --version <x.y.z> --assets <dir> --sigs <dir> --notes <file> --out <file>",
    );
    process.exit(1);
  }
  return value;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const manifest = buildManifest({
    repo: flag("repo"),
    tag: flag("tag"),
    version: flag("version"),
    assetDir: flag("assets"),
    sigDir: flag("sigs"),
    notes: readFileSync(flag("notes"), "utf8")
      .replace(/^\uFEFF/, "")
      .replace(/\r\n/g, "\n")
      .trim(),
  });
  writeFileSync(flag("out"), `${JSON.stringify(manifest, null, 2)}\n`);
  console.log(`latest.json ${manifest.version}: ${Object.keys(manifest.platforms).join(", ")}`);
}
