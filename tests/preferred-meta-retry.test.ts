import assert from "node:assert/strict";
import test from "node:test";
import { evaluateModule, quietImports, withDomPage } from "./helpers/module-dom.ts";
import { FAILURES, LATER, cacheParts, down, flaky, json } from "./helpers/flaky-service.ts";

const details = (service: ReturnType<typeof flaky>, names = ["a"]) => {
  const addons = names.map((id) => ({
    transportUrl: `https://${id}.example`,
    manifest: { id, name: id },
  }));
  return evaluateModule(
    "src/lib/meta-resource.ts",
    quietImports({
      "./cache": cacheParts["@/lib/cache"],
      "./recent-failures": cacheParts["@/lib/recent-failures"],
      "./addons-store/adult-filter": {
        adultMetaVisible: () => true,
        filterAdultAddons: (list: unknown) => list,
      },
      "./addon-store": evaluateModule("src/lib/addon-store.ts", quietImports({})),
      "./safe-fetch": { safeFetch: service.fetch },
      "./metadata-policy": { addonOnlyMetadata: () => true },
      "./addons": { gatherCatalogAddons: async () => addons, addonAccepts: () => true },
      "@/lib/addon-url": {
        addonBaseUrl: (url: string) => url,
        addonResourceUrl: (base: string, path: string) => `${base}/${path}`,
      },
      "./metadata-addons": {
        orderedMetadataAddons: (list: unknown) => list,
        readMetadataAddonOrder: () => [],
        hasNeededMetadata: () => true,
      },
    }),
  ).preferredMeta as (type: string, id: string) => Promise<{ name: string } | null>;
};

for (const [what, reply] of [
  ["says 404", down(404)],
  ["answers without the title", json({})],
] as const)
  test(`a title an add-on does not have is not asked for again when it ${what}`, async (t) => {
    t.mock.timers.enable({ apis: ["Date"], now: 1_000 });
    const service = flaky(reply);
    const preferredMeta = details(service, ["a", "b"]);
    for (let minute = 0; minute < 10; minute += 1) {
      assert.equal(await preferredMeta("series", "tt1"), null);
      t.mock.timers.tick(LATER);
    }
    assert.equal(service.asked.length, 2, "once for each add-on");
  });

test("a title one add-on lacks is asked for again while another does not answer", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: 1_000 });
  let up = false;
  const service = flaky((url: string) =>
    url.startsWith("https://b")
      ? down(404)
      : up
        ? json({ meta: { id: "tt1", name: "Show" } })
        : down(),
  );
  const preferredMeta = details(service, ["a", "b"]);
  assert.equal(await preferredMeta("series", "tt1"), null);
  up = true;
  t.mock.timers.tick(LATER);
  assert.equal((await preferredMeta("series", "tt1"))?.name, "Show");
});

for (const [name, failure] of FAILURES) {
  test(`the details of an add-on come back a minute after ${name}`, async (t) => {
    t.mock.timers.enable({ apis: ["Date"], now: 1_000 });
    const service = flaky(failure, json({ meta: { id: "tt1", name: "Show" } }));
    const preferredMeta = details(service);
    assert.equal(await preferredMeta("series", "tt1"), null);
    assert.equal(await preferredMeta("series", "tt1"), null);
    assert.equal(service.asked.length, 1, "not again within the minute");
    t.mock.timers.tick(LATER);
    assert.equal((await preferredMeta("series", "tt1"))?.name, "Show");
    t.mock.timers.tick(LATER);
    await preferredMeta("series", "tt1");
    assert.equal(service.asked.length, 2, "a real answer is kept");
  });
}

for (const event of ["harbor:addons-changed", "harbor:active-profile-changed"])
  test(`the details of an add-on are asked for again after ${event}`, async () => {
    await withDomPage(async ({ window }) => {
      const show = (name: string) => json({ meta: { id: "tt1", name } });
      const service = flaky(show("The first one's"), show("The second one's"));
      const preferredMeta = details(service);
      assert.equal((await preferredMeta("series", "tt1"))?.name, "The first one's");
      window.dispatchEvent(new window.Event(event));
      assert.equal((await preferredMeta("series", "tt1"))?.name, "The second one's");
    });
  });
