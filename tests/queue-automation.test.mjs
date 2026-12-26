import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";
const output = ts.transpileModule(
  readFileSync(new URL("../src/hooks/use-queue-automation.ts", import.meta.url), "utf8"),
  { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } },
).outputText;
const flush = async () => {
  for (let i = 0; i < 20; i++) await Promise.resolve();
};
function fixture() {
  let effect,
    owner = "profile-a",
    subscriptions = [];
  const requests = [],
    applied = [];
  const windowEvents = new EventTarget(),
    documentEvents = new EventTarget();
  Object.assign(globalThis, {
    window: Object.assign(windowEvents, { setInterval: () => 1, clearInterval: () => {} }),
    document: Object.assign(documentEvents, { hidden: false }),
  });
  const dependencies = {
    react: {
      useEffect: (fn) => {
        effect = fn;
      },
    },
    "@/lib/settings": { useSettings: () => ({ settings: { cwPerProfile: true, tmdbKey: "" } }) },
    "@/lib/auth": { useAuth: () => ({ authKey: null }) },
    "@/lib/profiles": {
      useProfiles: () => ({ activeProfile: {}, profiles: [] }),
      anyProfileSharesStremioWith: () => true,
    },
    "@/lib/series-episodes": {
      fetchEpisodeList: () => new Promise((resolve) => requests.push(resolve)),
    },
    "@/lib/context-watched-state": {
      localWatched: () => false,
      readContextWatchedSnapshot: async () => ({ providers: [] }),
    },
    "@/lib/queue": {
      queueScope: () => owner,
      getQueueSubscriptions: () => subscriptions,
      applyQueueSubscriptionEpisodes: (...args) => applied.push(args),
    },
  };
  const api = {};
  new Function("require", "exports", output)((name) => {
    assert.ok(name in dependencies, name);
    return dependencies[name];
  }, api);
  return {
    api,
    requests,
    applied,
    start: () => {
      api.useQueueAutomation();
      return effect();
    },
    setOwner: (value) => {
      owner = value;
    },
    setSubscriptions: (value) => {
      subscriptions = value;
    },
  };
}
const subscription = (id) => ({
  id,
  meta: { id, name: id, type: "series" },
  enabledAt: Date.now() - 86400000,
  checkedAt: 0,
  handled: [],
});
const episode = { season: 1, episode: 1, airDate: new Date(Date.now() - 1000).toISOString() };
test("only known, newly released regular episodes are selected in release order", () => {
  const { api } = fixture();
  const candidates = [
    { season: 1, episode: 2, airDate: "2026-11-22" },
    { season: 1, episode: 1, airDate: "2026-11-21" },
    { season: 0, episode: 1, airDate: "2026-11-21" },
    { season: 1, episode: 3 },
    { season: 1, episode: 4, airDate: "2026-11-24" },
    { season: 1, episode: 2, airDate: "2026-11-22" },
  ];
  assert.deepEqual(
    api
      .releasedSubscriptionEpisodes(candidates, Date.parse("2026-11-20"), Date.parse("2026-11-23"))
      .map((e) => e.episode),
    [1, 2],
  );
});
test("scans request shows serially and unsubscribe invalidates an outstanding response", async () => {
  const f = fixture();
  f.setSubscriptions([subscription("a"), subscription("b")]);
  const stop = f.start();
  assert.equal(f.requests.length, 1);
  f.setSubscriptions([subscription("b")]);
  f.requests[0]([episode]);
  await flush();
  assert.equal(f.applied.length, 0);
  assert.equal(f.requests.length, 2);
  f.requests[1]([episode]);
  await flush();
  assert.equal(f.applied.length, 1);
  assert.equal(f.applied[0][1], "b");
  stop();
});
test("profile changes and unmount prevent a late scan from changing queue state", async () => {
  for (const cancel of ["profile", "unmount"]) {
    const f = fixture();
    f.setSubscriptions([subscription("a")]);
    const stop = f.start();
    if (cancel === "profile") f.setOwner("profile-b");
    else stop();
    f.requests[0]([episode]);
    await flush();
    assert.equal(f.applied.length, 0);
    stop();
  }
});
