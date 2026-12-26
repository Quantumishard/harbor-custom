import assert from "node:assert/strict";
import test from "node:test";
import { evaluateModule, quietImports } from "./helpers/module-dom.ts";
import { flaky } from "./helpers/flaky-service.ts";

test("missing Anime4K files are fetched again after a failed download", async () => {
  const downloads = flaky(new Error("offline"), "done");
  const { repairAnime4kPack } = evaluateModule(
    "src/lib/anime4k.ts",
    quietImports({
      "@tauri-apps/api/core": { invoke: (command: string) => downloads.fetch(command) },
    }),
  );
  await repairAnime4kPack();
  await repairAnime4kPack();
  await repairAnime4kPack();
  assert.equal(downloads.asked.length, 2, "asked again after a failure, not after a success");
});
