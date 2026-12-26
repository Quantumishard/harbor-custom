import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";
import { memoryMediaCache } from "./helpers/media-cache.mjs";
import { createRequestScheduler } from "../src/lib/request-scheduler.ts";

function load(file, mocks, globals = {}) {
  const output = ts.transpileModule(readFileSync(new URL(`../${file}`, import.meta.url), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const exports = {};
  new Function("require", "exports", ...Object.keys(globals), output)(
    (name) => {
      assert.ok(name in mocks, `Unexpected dependency: ${name}`);
      return mocks[name];
    },
    exports,
    ...Object.values(globals),
  );
  return exports;
}

const KITSU_ID = 11459;
const ANILIST_ID = 21450;
const MAL_ID = 21451;
const DOWN = Symbol("network failure");
const HTTP_500 = Symbol("server error");
const HTTP_404 = Symbol("not found");
const UNREADABLE = Symbol("answer that cannot be read");

const json = (body, status = 200) => ({
  ok: status >= 200 && status < 300,
  status,
  json: async () => body,
});

function armAnswer(arm) {
  if (typeof arm === "function") return json(arm());
  if (arm === DOWN) throw new Error("socket hang up");
  if (arm === HTTP_500) return json({}, 500);
  if (arm === HTTP_404) return json({}, 404);
  // ARM answers 200 with null for an id it does not know; it names the MAL id `myanimelist`.
  return json(
    arm == null ? null : { anidb: 1, anilist: arm, myanimelist: MAL_ID, kitsu: KITSU_ID },
  );
}

function anizipAnswer(anizip) {
  if (anizip === DOWN) throw new Error("socket hang up");
  if (anizip === HTTP_500) return json({}, 500);
  // AniZip answers 404 for an id it does not know.
  if (anizip == null) return json({}, 404);
  return json({ mappings: { kitsu_id: KITSU_ID, anilist_id: anizip } });
}

function kitsuAnswer(kitsu) {
  if (kitsu === DOWN) throw new Error("socket hang up");
  if (kitsu === HTTP_500) return json({}, 500);
  const row = {
    type: "mappings",
    attributes: { externalSite: "anilist/anime", externalId: String(ANILIST_ID) },
    relationships: { item: { data: { type: "anime", id: String(KITSU_ID) } } },
  };
  // A page that announces more rows cannot be trusted to hold the whole answer.
  if (kitsu === UNREADABLE) return json({ data: [row], links: { next: "/more" } });
  // Kitsu answers an empty list for an anime without mappings.
  return json({ data: kitsu == null ? [] : [row] });
}

/**
 * Each service answers with the AniList id it knows, null when it answers
 * without one, or one of the failures above. The mapping, AniZip and Kitsu
 * modules are the real ones; only the network and storage under them are
 * replaced.
 */
function harness({ arm = null, anizip = null, kitsu = null }, clock = { now: 0 }) {
  const asked = [];
  const safeFetch = async (url) => {
    const host = new URL(url).hostname;
    if (host === "relations.yuna.moe") return asked.push("arm") && armAnswer(arm);
    if (host === "api.ani.zip") return asked.push("anizip") && anizipAnswer(anizip);
    if (host === "kitsu.io") return asked.push("kitsu") && kitsuAnswer(kitsu);
    assert.fail(`Unexpected request to ${host}`);
  };
  const identityDb = {
    animeDbReadProvider: async () => null,
    animeDbWriteProvider: async () => true,
    animeDbWriteEntries: () => {},
    animeDbWriteEpisodes: () => {},
  };
  const globals = {
    AbortSignal: { timeout: () => undefined },
    Date: { now: () => clock.now },
  };
  const anizipModule = load("src/lib/providers/anizip.ts", {
    "@/lib/metadata-policy": { addonOnlyMetadata: () => false },
    "@/lib/safe-fetch": { safeFetch },
    "@/lib/anime-cw-ids": { recordAnimeCwId() {}, recordAnilistMalAlias() {} },
    "@/lib/anime-identity-db": identityDb,
  });
  const kitsuModule = load(
    "src/lib/providers/kitsu.ts",
    {
      "@/lib/metadata-policy": { addonOnlyMetadata: () => false },
      "@/lib/cache": {
        lruGet: (map, key) => map.get(key),
        lruSet: (map, key, value) => map.set(key, value),
      },
      "@/lib/maintenance": { registerEvictable() {} },
      "@/lib/safe-fetch": { safeFetch },
      "@/lib/addons-store/adult-filter": { adultContentHidden: () => false },
      "@/lib/episode-text-language": { episodeTextLanguage: () => "en" },
      "@/lib/html-text": { decodeEntities: (text) => text },
      "@/lib/request-scheduler": { createRequestScheduler },
      "@/lib/media-cache": memoryMediaCache(),
      "./source-fingerprint": { sourceFingerprint: (value) => JSON.stringify(value) },
    },
    globals,
  );
  const mapping = load(
    "src/lib/providers/anime-mapping.ts",
    {
      "@/lib/providers/anizip": anizipModule,
      "@/lib/providers/kitsu": kitsuModule,
      "./kitsu-mapping": load("src/lib/providers/kitsu-mapping.ts", { "./kitsu": kitsuModule }),
      "@/lib/safe-fetch": { safeFetch },
      "@/lib/streams/anime-identity-core": {},
      "@/lib/anime-identity-db": identityDb,
      "./mapping-store": {
        mappingStore: () => {
          const map = new Map();
          return {
            ready: Promise.resolve(),
            get: (key) => map.get(key),
            set: (key, value) => map.set(key, value),
          };
        },
      },
    },
    { ...globals, localStorage: { getItem: () => null } },
  );
  return { asked, confirmed: () => mapping.kitsuToAnilistConfirmed(KITSU_ID), mapping };
}

test("an id the first service knows is returned without asking the others", async () => {
  const h = harness({ arm: ANILIST_ID });
  assert.equal(await h.confirmed(), ANILIST_ID);
  assert.deepEqual(h.asked, ["arm"]);
});

test("null is a verdict only when every service answered and none knows an id", async () => {
  const h = harness({});
  assert.equal(await h.confirmed(), null);
  assert.deepEqual(h.asked, ["arm", "anizip", "kitsu"]);
});

test("a 404 of the first service is an answer, and is remembered", async () => {
  const h = harness({ arm: HTTP_404 });
  assert.equal(await h.confirmed(), null);
  assert.equal(await h.confirmed(), null);
  assert.equal(h.asked.filter((service) => service === "arm").length, 1);
});

for (const failure of [DOWN, HTTP_500]) {
  for (const service of ["arm", "anizip", "kitsu"]) {
    test(`${service} failing (${failure.description}) is not a verdict when the others know no id`, async () => {
      const h = harness({ [service]: failure });
      await assert.rejects(h.confirmed(), /unavailable/);
      assert.deepEqual(h.asked, ["arm", "anizip", "kitsu"], "each service is asked exactly once");
    });
  }
}

test("a failing service does not hide an id a later one knows", async () => {
  const viaAnizip = harness({ arm: DOWN, anizip: ANILIST_ID });
  assert.equal(await viaAnizip.confirmed(), ANILIST_ID);
  const viaKitsu = harness({ arm: HTTP_500, anizip: DOWN, kitsu: ANILIST_ID });
  assert.equal(await viaKitsu.confirmed(), ANILIST_ID);
});

test("an answer from Kitsu that cannot be read counts as no id, as in the best-effort lookup", async () => {
  const h = harness({ kitsu: UNREADABLE });
  assert.equal(await h.confirmed(), null);
  assert.equal(await h.mapping.kitsuToAnilist(KITSU_ID), null);
});

test("the best-effort lookup keeps answering null when every service fails", async () => {
  const h = harness({ arm: DOWN, anizip: DOWN, kitsu: DOWN });
  assert.equal(await h.mapping.kitsuToAnilist(KITSU_ID), null);
});

test("ARM's MAL id answers a Kitsu or AniList lookup without asking anything else", async () => {
  const fromKitsu = harness({ arm: ANILIST_ID });
  assert.equal(await fromKitsu.mapping.kitsuToMal(KITSU_ID), MAL_ID);
  assert.deepEqual(fromKitsu.asked, ["arm"]);
  const fromAnilist = harness({ arm: ANILIST_ID });
  assert.equal(await fromAnilist.mapping.anilistToMal(ANILIST_ID), MAL_ID);
  assert.equal(await fromAnilist.mapping.anilistToMal(ANILIST_ID), MAL_ID);
  assert.deepEqual(fromAnilist.asked, ["arm"], "a repeated id is answered from the cache");
});

test("an ARM miss is remembered, then asked again after the short miss window", async () => {
  const clock = { now: 0 };
  const h = harness({ anizip: ANILIST_ID }, clock);
  await h.mapping.kitsuToAnilist(KITSU_ID);
  await h.mapping.kitsuToAnilist(KITSU_ID);
  assert.equal(h.asked.filter((s) => s === "arm").length, 1, "a fresh miss is not asked twice");
  clock.now = 7 * 60 * 60 * 1000;
  await h.mapping.kitsuToAnilist(KITSU_ID);
  assert.equal(
    h.asked.filter((s) => s === "arm").length,
    2,
    "a new cour gets its mapping within hours",
  );
});

test("an ARM miss for an AniList id is remembered, then asked again after the short miss window", async () => {
  const clock = { now: 0 };
  const h = harness({}, clock);
  await h.mapping.anilistToMal(ANILIST_ID);
  await h.mapping.anilistToMal(ANILIST_ID);
  assert.equal(h.asked.filter((s) => s === "arm").length, 1, "a fresh miss is not asked twice");
  clock.now = 7 * 60 * 60 * 1000;
  await h.mapping.anilistToMal(ANILIST_ID);
  assert.equal(h.asked.filter((s) => s === "arm").length, 2, "a miss is asked again within hours");
});

test("the MAL id resolver answers through the mapping and sends no request of its own", async () => {
  const mutations = load("src/lib/mal/mutations.ts", {
    "./client": { malRequest: () => assert.fail("no MAL request") },
    "@/lib/active-profile-id": { activeProfileId: () => "profile" },
    "./session": { getSession: () => null, subscribeSession: () => () => {} },
    "@/lib/providers/anime-mapping": {
      anilistToMal: async (id) => (id === ANILIST_ID ? MAL_ID : null),
      kitsuToMal: async (id) => (id === KITSU_ID ? MAL_ID : null),
    },
  });
  assert.equal(await mutations.resolveMalMediaId(`anilist:${ANILIST_ID}`), MAL_ID);
  assert.equal(await mutations.resolveMalMediaId(`kitsu:${KITSU_ID}`), MAL_ID);
  // A miss in the mapping is the answer; nothing else is asked.
  assert.equal(await mutations.resolveMalMediaId("anilist:1"), null);
  assert.equal(await mutations.resolveMalMediaId("kitsu:1"), null);
});

test("the AniList runtime prior goes through the shared client, anonymously", async () => {
  const priors = (anilistRequest) =>
    load("src/lib/subtitles/autosync/metadata-priors.ts", {
      "./confidence": { DEFAULT_PRIOR: 0.5 },
      "@/lib/safe-fetch": { safeFetch: () => assert.fail("no direct request") },
      "@/lib/anilist/client": { anilistRequest },
    });
  const ref = { kind: "episode", anilistId: ANILIST_ID, isAnime: true };
  const calls = [];
  const ok = priors(async (_query, variables, token, skipAuth) => {
    calls.push({ variables, token, skipAuth });
    return { Media: { duration: 24 } };
  });
  const facts = await ok.resolveRuntimeFacts(ref, ok.defaultProviders({}));
  assert.deepEqual(
    facts.map((f) => [f.source, f.runtimeSec]),
    [["anilist", 1440]],
  );
  assert.deepEqual(calls, [
    { variables: { id: ANILIST_ID, mal: null }, token: undefined, skipAuth: true },
  ]);
  // A refused request (the cooldown, a 429) means no prior, not a wrong one.
  const refused = priors(async () => {
    throw new Error("anonymous rate limit cooldown");
  });
  assert.deepEqual(await refused.resolveRuntimeFacts(ref, refused.defaultProviders({})), []);
});

test("ARM accepts only positive safe MAL ids and falls through to the legacy field", async () => {
  for (const invalid of ["123", 0, -1, 1.5, Number.MAX_SAFE_INTEGER + 1]) {
    const h = harness({ arm: () => ({ myanimelist: invalid, mal: invalid }) });
    assert.equal(await h.mapping.kitsuToMal(KITSU_ID), null);
    assert.ok(h.asked.includes("anizip"));
    assert.equal(await h.mapping.anilistToMal(ANILIST_ID), null);
  }
  const legacy = harness({ arm: () => ({ myanimelist: "123", mal: MAL_ID }) });
  assert.equal(await legacy.mapping.kitsuToMal(KITSU_ID), MAL_ID);
  assert.equal(await legacy.mapping.anilistToMal(ANILIST_ID), MAL_ID);
});

test("partial ARM mappings refresh missing ids after six hours but keep known ids", async () => {
  const clock = { now: 0 };
  let response = { anidb: 1 };
  const h = harness({ arm: () => response }, clock);
  assert.equal(await h.mapping.kitsuToMal(KITSU_ID), null);
  response = { anidb: 1, myanimelist: MAL_ID, anilist: ANILIST_ID };
  clock.now = 7 * 60 * 60 * 1000;
  assert.equal(await h.mapping.kitsuToAnidb(KITSU_ID), 1);
  assert.equal(h.asked.filter((s) => s === "arm").length, 1);
  assert.equal(await h.confirmed(), ANILIST_ID);
  assert.equal(await h.mapping.kitsuToMal(KITSU_ID), MAL_ID);
  assert.equal(h.asked.filter((s) => s === "arm").length, 2);
});
