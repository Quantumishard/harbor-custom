#!/usr/bin/env node
// Usage: node scripts/release-assets.mjs <owner/name> <tag> <asset-name>... prints the release's markdown download table.
const [repo, tag, ...names] = process.argv.slice(2);
if (!repo || !tag || !names.length) {
  console.error("usage: node scripts/release-assets.mjs <owner/name> <tag> <asset-name>...");
  process.exit(1);
}

const base = `https://github.com/${repo}/releases/download/${encodeURIComponent(tag)}`;
const ROWS = [
  ["Windows (x64)", "Harbor Shipyard installer", /^harbor-shipyard-v.+-windows\.exe$/],
  ["macOS (Apple silicon)", "Disk image", /_macos-apple-silicon-aarch64\.dmg$/],
  ["Linux (x86_64)", "AppImage", /_amd64\.AppImage$/],
  ["Linux (x86_64)", "Debian package", /_amd64\.deb$/],
  ["Linux (arm64)", "AppImage", /_aarch64\.AppImage$/],
  ["Linux (arm64)", "Debian package", /_arm64\.deb$/],
  ["Android phone", "APK", /-phone-arm64\.apk$/],
  ["Android TV", "APK", /-tv-arm64\.apk$/],
  ["LG TV (webOS 22 or newer)", "IPK", /^app\.harbor\.tv_.+_all\.ipk$/],
];

const lines = ["| Platform | Download |", "| --- | --- |"];
for (const [platform, label, re] of ROWS) {
  const file = names.find((name) => re.test(name));
  if (file) lines.push(`| ${platform} | [${label}](${base}/${encodeURIComponent(file)}) |`);
}
console.log(lines.join("\n"));
