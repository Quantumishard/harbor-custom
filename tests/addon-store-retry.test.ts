import assert from "node:assert/strict";
import test from "node:test";
import { evaluateModule } from "./helpers/module-dom.ts";
import { FAILURES, LATER, cacheParts, down, flaky, json } from "./helpers/flaky-service.ts";

const HOUR = 60 * 60 * 1000;
const good = { addons: [{ slug: "good", manifest: { id: "good" } }], pagination: { total: 1 } };
const settled = () => new Promise((done) => setImmediate(done));

function store(service: ReturnType<typeof flaky>, saved: Record<string, unknown> = {}) {
  const community = [{ transportUrl: "u", manifest: { id: "spare", name: "Spare" } }];
  return evaluateModule("src/lib/providers/stremio-addons.ts", {
    ...cacheParts,
    "@/lib/idb-cache": {
      evictLocalPrefix: () => {},
      idbCacheGet: async (key: string) => saved[key] ?? null,
      idbCacheSet: async (key: string, entry: unknown) => void (saved[key] = entry),
    },
    "@/lib/addons-store/adult-filter": {
      isAdultCategory: () => false,
      isAdultManifest: () => false,
      rememberAdultInstallations: () => {},
    },
    "@/lib/addons-store/community": { fetchCommunityAddons: async () => community },
    "@/lib/safe-fetch": { safeFetch: service.fetch },
  });
}

for (const [name, failure] of FAILURES) {
  test(`the add-on store shows the spare list only for a minute after ${name}`, async (t) => {
    t.mock.method(console, "warn", () => {});
    t.mock.timers.enable({ apis: ["Date"], now: HOUR });
    const saved = {};
    const service = flaky(failure, json(good));
    const { listAddons } = store(service, saved);
    const slugs = async () => (await listAddons()).addons.map((a: { slug: string }) => a.slug);
    assert.deepEqual(await slugs(), ["spare"]);
    assert.deepEqual(await slugs(), ["spare"]);
    assert.equal(service.asked.length, 1, "once a minute for a list");
    assert.deepEqual(saved, {}, "the spare list is not saved");
    t.mock.timers.tick(LATER);
    assert.deepEqual(await slugs(), ["good", "spare"]);
  });

  test(`the store's categories come back after ${name}`, async (t) => {
    t.mock.method(console, "warn", () => {});
    t.mock.timers.enable({ apis: ["Date"], now: HOUR });
    const { listCategories } = store(flaky(failure, json({ categories: [{ slug: "anime" }] })));
    assert.deepEqual(await listCategories(), []);
    t.mock.timers.tick(LATER);
    assert.equal((await listCategories()).length, 1);
  });
}

test("each hiccup of the store is over after a minute, also when there was one before", async (t) => {
  t.mock.method(console, "warn", () => {});
  t.mock.timers.enable({ apis: ["Date"], now: HOUR });
  const service = flaky(down(), json(good), down(), json(good));
  const { listAddons } = store(service);
  const visit = async () => {
    await listAddons();
    await settled();
  };
  await visit();
  t.mock.timers.tick(LATER);
  await visit();
  t.mock.timers.tick(24 * HOUR);
  await visit();
  assert.equal(service.asked.length, 3);
  t.mock.timers.tick(LATER);
  await visit();
  assert.equal(service.asked.length, 4);
});

test("a failed refresh does not put the spare list over the real one", async (t) => {
  t.mock.method(console, "warn", () => {});
  t.mock.timers.enable({ apis: ["Date"], now: 10 * HOUR });
  const saved = { "harbor.sa.v1.list:": { at: 8 * HOUR, data: good } };
  const { listAddons } = store(flaky(down()), saved);
  for (let i = 0; i < 2; i++) {
    assert.equal((await listAddons()).addons[0].slug, "good");
    await settled();
  }
});
