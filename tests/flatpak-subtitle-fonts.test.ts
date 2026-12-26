// @ts-expect-error Node test types are outside the browser tsconfig.
import assert from "node:assert/strict";
// @ts-expect-error Node test types are outside the browser tsconfig.
import { readFileSync } from "node:fs";
// @ts-expect-error Node test types are outside the browser tsconfig.
import test from "node:test";

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("the offline Flatpak build ships every subtitle font fetch-fonts.mjs pins", () => {
  const fetchFonts = read("scripts/fetch-fonts.mjs");
  const manifest = read("flatpak/site.harbor.Harbor.yml");
  const pinned = [...fetchFonts.matchAll(/file: "([^"]+)",[\s\S]*?sha256: "([0-9a-f]{64})"/g)];
  assert.equal(pinned.length, 5);
  for (const [, file, sha256] of pinned) {
    assert.match(
      manifest,
      new RegExp(`sha256: ${sha256}\\n\\s+dest: src-tauri/fonts\\n\\s+dest-filename: ${file}\\n`),
      file,
    );
  }
  assert.ok(manifest.includes("install -Dm644 -t /app/lib/Harbor/fonts src-tauri/fonts/*"));
});
