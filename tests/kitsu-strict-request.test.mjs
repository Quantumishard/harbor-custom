import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";
import { memoryMediaCache } from "./helpers/media-cache.mjs";
import { createRequestScheduler } from "../src/lib/request-scheduler.ts";

/** The real Kitsu client; `respond` answers each request that reaches the network. */
function kitsuClient(respond) {
  const output = ts.transpileModule(
    readFileSync(new URL("../src/lib/providers/kitsu.ts", import.meta.url), "utf8"),
    { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } },
  ).outputText;
  const mocks = {
    "@/lib/metadata-policy": { addonOnlyMetadata: () => false },
    "@/lib/cache": {
      lruGet: (map, key) => map.get(key),
      lruSet: (map, key, value) => map.set(key, value),
    },
    "@/lib/maintenance": { registerEvictable() {} },
    "@/lib/safe-fetch": { safeFetch: () => respond() },
    "@/lib/addons-store/adult-filter": { adultContentHidden: () => false },
    "@/lib/episode-text-language": { episodeTextLanguage: () => "en" },
    "@/lib/html-text": { decodeEntities: (text) => text },
    "@/lib/request-scheduler": { createRequestScheduler },
    "@/lib/media-cache": memoryMediaCache(),
    "./source-fingerprint": { sourceFingerprint: (value) => JSON.stringify(value) },
  };
  const exports = {};
  new Function("require", "exports", "AbortSignal", output)(
    (name) => {
      assert.ok(name in mocks, `Unexpected dependency: ${name}`);
      return mocks[name];
    },
    exports,
    { timeout: () => undefined },
  );
  return exports;
}

/** A network whose answers the test releases one by one, in request order. */
function gatedNetwork() {
  const waiting = [];
  let sent = 0;
  const settle = () => new Promise((resolve) => setImmediate(resolve));
  return {
    respond: () => {
      sent += 1;
      return new Promise((resolve) => waiting.push(resolve));
    },
    sent: () => sent,
    /** Lets the callers started so far get as far as the network. */
    settle,
    async answerAll(response) {
      await settle();
      for (const resolve of waiting.splice(0)) resolve(response);
    },
  };
}

const outage = { ok: false, status: 503, json: async () => ({}) };
const PATH = "/anime/11459/mappings?page%5Blimit%5D=20";

test("a strict request does not take over a best-effort request's answer to an outage", async () => {
  const network = gatedNetwork();
  const kitsu = kitsuClient(network.respond);
  const bestEffort = kitsu.kitsuMappingRequest(PATH);
  await network.settle();
  assert.equal(network.sent(), 1, "the best-effort request is on the network");
  const strict = kitsu.kitsuMappingRequestStrict(PATH);
  const outcomes = Promise.allSettled([bestEffort, strict]);
  await network.answerAll(outage);
  const [first, second] = await outcomes;
  assert.deepEqual(first, { status: "fulfilled", value: null });
  assert.equal(second.status, "rejected");
  assert.match(String(second.reason), /kitsu unavailable/);
});

test("a best-effort request does not take over a strict request's rejection", async () => {
  const network = gatedNetwork();
  const kitsu = kitsuClient(network.respond);
  const strict = kitsu.kitsuMappingRequestStrict(PATH);
  await network.settle();
  const bestEffort = kitsu.kitsuMappingRequest(PATH);
  const outcomes = Promise.allSettled([strict, bestEffort]);
  await network.answerAll(outage);
  const [first, second] = await outcomes;
  assert.equal(first.status, "rejected");
  assert.deepEqual(second, { status: "fulfilled", value: null });
});

test("two strict requests for one address still share a single request", async () => {
  const network = gatedNetwork();
  const kitsu = kitsuClient(network.respond);
  const outcomes = Promise.allSettled([
    kitsu.kitsuMappingRequestStrict(PATH),
    kitsu.kitsuMappingRequestStrict(PATH),
  ]);
  await network.answerAll({ ok: true, status: 200, json: async () => ({ data: [] }) });
  assert.deepEqual(
    (await outcomes).map((outcome) => outcome.value),
    [{ data: [] }, { data: [] }],
  );
  assert.equal(network.sent(), 1);
});
