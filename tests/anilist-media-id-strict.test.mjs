import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";
import vm from "node:vm";

function load(file, dependencies) {
  const source = readFileSync(new URL("../" + file, import.meta.url), "utf8");
  const code = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const module = { exports: {} };
  vm.runInNewContext(code, {
    module,
    exports: module.exports,
    require: (name) => {
      assert.ok(name in dependencies, "unmocked dependency " + name);
      return dependencies[name];
    },
  });
  return module.exports;
}

const { AnilistApiError } = load("src/lib/anilist/errors.ts", {});

// The modules under test run in their own vm realm, so a failure is marked
// explicitly instead of being recognised with `instanceof Error`.
const fails = (error) => ({ fails: error });
function answer(value) {
  if (value && typeof value === "object" && "fails" in value) throw value.fails;
  return value ?? null;
}

/**
 * `mapping` answers the Kitsu id lookup that rejects when a mapping service
 * could not be asked, `anilist` the MyAnimeList id query.
 */
function syncFixture({ mapping, anilist } = {}) {
  const calls = [];
  const sync = load("src/lib/anilist/sync.ts", {
    "@/lib/active-profile-id": { activeProfileId: () => "profile" },
    "@/lib/tracker-write-queue": { createTrackerWriteQueue: () => ({}) },
    "@/lib/providers/anime-mapping": {
      kitsuToAnilist: async () => assert.fail("the best-effort lookup must not be used"),
      kitsuToAnilistConfirmed: async (kitsuId) => {
        calls.push("mapping:" + kitsuId);
        return answer(mapping);
      },
    },
    "./client": {
      AnilistApiError,
      anilistRequest: async (query, variables) => {
        calls.push("anilist:" + variables.idMal);
        return answer(anilist);
      },
    },
    "./session": { isAuthenticated: () => true, getSession: () => null },
  });
  return { sync, calls };
}

test("a Kitsu id resolves through the mapping services", async () => {
  const { sync, calls } = syncFixture({ mapping: 21450 });
  assert.equal(await sync.resolveAnilistMediaIdStrict("kitsu:11459"), 21450);
  assert.deepEqual(calls, ["mapping:11459"]);
});

test("a Kitsu id no mapping service knows is a confirmed absence", async () => {
  const { sync } = syncFixture({ mapping: null });
  assert.equal(await sync.resolveAnilistMediaIdStrict("kitsu:11459"), null);
});

test("an unreachable mapping service rejects instead of answering 'no AniList entry'", async () => {
  const { sync } = syncFixture({ mapping: fails(new Error("anime mapping unavailable")) });
  await assert.rejects(sync.resolveAnilistMediaIdStrict("kitsu:11459"), /mapping unavailable/);
});

test("a MyAnimeList id resolves through AniList", async () => {
  const { sync, calls } = syncFixture({ anilist: { Media: { id: 21450 } } });
  assert.equal(await sync.resolveAnilistMediaIdStrict("mal:31240"), 21450);
  assert.deepEqual(calls, ["anilist:31240"]);
});

test("AniList not knowing a MyAnimeList id is a confirmed absence", async () => {
  const missing = syncFixture({
    anilist: fails(new AnilistApiError(404, '{"errors":[{"message":"Not Found."}]}')),
  });
  assert.equal(await missing.sync.resolveAnilistMediaIdStrict("mal:31240"), null);
  const empty = syncFixture({ anilist: { Media: null } });
  assert.equal(await empty.sync.resolveAnilistMediaIdStrict("mal:31240"), null);
  // The same answer when it arrives as a GraphQL error on a 200.
  const graphql = syncFixture({ anilist: fails(new AnilistApiError(200, "Not Found.")) });
  assert.equal(await graphql.sync.resolveAnilistMediaIdStrict("mal:31240"), null);
});

test("a rate limited MyAnimeList id lookup rejects and keeps AniList's wait", async () => {
  const { sync } = syncFixture({ anilist: fails(new AnilistApiError(429, "limited", 40_000)) });
  await assert.rejects(
    sync.resolveAnilistMediaIdStrict("mal:31240"),
    (error) => error.status === 429 && error.retryAfterMs === 40_000,
  );
});

test("a failed MyAnimeList id lookup rejects", async () => {
  const { sync } = syncFixture({ anilist: fails(new Error("network unavailable")) });
  await assert.rejects(sync.resolveAnilistMediaIdStrict("mal:31240"), /network unavailable/);
});

test("ids that need no lookup or cannot be mapped answer without a request", async () => {
  const { sync, calls } = syncFixture();
  assert.equal(await sync.resolveAnilistMediaIdStrict("anilist:21450"), 21450);
  assert.equal(await sync.resolveAnilistMediaIdStrict("anidb:11123"), null);
  assert.equal(await sync.resolveAnilistMediaIdStrict("tt0388629"), null);
  assert.equal(await sync.resolveAnilistMediaIdStrict("kitsu:abc"), null);
  assert.equal(await sync.resolveAnilistMediaIdStrict("mal:abc"), null);
  assert.deepEqual(calls, []);
});

test("the best-effort resolver still answers null when a lookup fails", async () => {
  const { sync } = syncFixture({ anilist: fails(new AnilistApiError(429, "limited", 40_000)) });
  assert.equal(await sync.resolveAnilistMediaId("mal:31240"), null);
});
