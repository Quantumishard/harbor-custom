import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";
import * as identityCore from "../src/lib/streams/anime-identity-core.ts";

function loadIdentity(imdbToKitsu: () => Promise<number | null>) {
  const code = ts.transpileModule(
    readFileSync(new URL("../src/lib/streams/anime-identity.ts", import.meta.url), "utf8"),
    { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } },
  ).outputText;
  const mocks: Record<string, unknown> = {
    "@/lib/providers/anime-mapping": {
      animeMappingByKitsu: async () => ({
        mappings: { kitsu_id: 42 },
        episodes: { "5": { seasonNumber: 1, episodeNumber: 5 } },
      }),
      externalToKitsu: async () => null,
      findSiblingAnidbEntries: async () => [],
      imdbToKitsu,
      kitsuToAnidb: async () => null,
      loadAnidbMaps: async () => ({}),
      tmdbTvToKitsu: async () => null,
    },
    "@/lib/providers/anime-franchise-root": { franchiseRoot: async () => null },
    "@/lib/providers/anime-entry": { resolveExternalKitsuId: async () => null },
    "@/lib/providers/kitsu": { kitsuSearchAnime: async () => [] },
    "./anime-identity-core": identityCore,
    "./stream-ids": { buildStreamIds: () => [] },
    "@/lib/debug": { dlog: () => {} },
  };
  const exports: any = {};
  new Function("require", "exports", code)((id: string) => {
    assert.ok(id in mocks, `Unexpected import: ${id}`);
    return mocks[id];
  }, exports);
  return exports;
}

const coords = { season: 1, episode: 5 };

test("an identity lookup that found nothing is retried on the next request", async () => {
  let kitsu: number | null = null;
  let lookups = 0;
  const api = loadIdentity(async () => {
    lookups++;
    return kitsu;
  });
  assert.equal(await api.resolveAnimeIdentity("tt1", null, coords), null);
  await new Promise((r) => setTimeout(r, 0));
  kitsu = 42;
  assert.deepEqual(await api.resolveAnimeIdentity("tt1", null, coords), {
    streamId: "kitsu:42:5",
    kitsuId: 42,
    number: 5,
  });
  await api.resolveAnimeIdentity("tt1", null, coords);
  assert.equal(lookups, 2, "a resolved identity stays cached");
});
