// @ts-expect-error Node test types are outside the browser tsconfig.
import assert from "node:assert/strict";
// @ts-expect-error Node test types are outside the browser tsconfig.
import test from "node:test";
import { parseStream } from "../src/lib/streams/parser.ts";

const torrentio = (lines: string[], filename?: string) =>
  parseStream({
    name: "Torrentio\n1080p",
    title: [...lines, "👤 2 💾 1.5 GB ⚙️ NyaaSi"].join("\n"),
    behaviorHints: filename ? { filename } : undefined,
  } as Parameters<typeof parseStream>[0]);

// File names of single Jujutsu Kaisen episodes, as addons listed them on 2026-12-06.
for (const filename of [
  "[BudLightSubs] Jujutsu Kaisen S3 - 01 [1080p].mkv",
  "Jujutsu Kaisen S3 - 01 [1080p].rus.mkv",
  "[FortunaTV] Jujutsu Kaisen S3 - 01 (WEB-DL 1920×1080 ×264 AAC Rus + Jap).mkv",
  "jujutsu Kaisen S3 - 1 [1080p] [Latino - Castellano -Japones] [PrimerLatino].mkv",
  "[Group] Show S2 - 07v2 [720p].mkv",
]) {
  test(`a season followed by an episode is one episode: ${filename}`, () => {
    assert.equal(torrentio([filename], filename).seasonPack, false);
  });
}

for (const name of [
  "[Group] Jujutsu Kaisen S3 [1080p]",
  "[Group] Jujutsu Kaisen S3 - 01 ~ 12 [1080p]",
  "[Group] Jujutsu Kaisen S3 - 01 to 12 [1080p]",
  "[Group] Jujutsu Kaisen S3 - 1080p WEB-DL",
  "Jujutsu.Kaisen.S03.COMPLETE.1080p.WEB-DL",
]) {
  test(`a season on its own stays a batch: ${name}`, () => {
    assert.equal(torrentio([name]).seasonPack, true);
  });
}

test("an episode file inside a season torrent stays marked as from a batch", () => {
  const filename = "[Group] Jujutsu Kaisen S3 - 01 [1080p].mkv";
  assert.equal(
    torrentio(["[Group] Jujutsu Kaisen S3 [1080p]", filename], filename).seasonPack,
    true,
  );
});
