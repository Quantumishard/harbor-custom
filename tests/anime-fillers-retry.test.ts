import assert from "node:assert/strict";
import test from "node:test";
import { evaluateModule } from "./helpers/module-dom.ts";
import { FAILURES, LATER, browser, cacheParts, down, flaky } from "./helpers/flaky-service.ts";

const KEY = "harbor.animefillercache.v2";
const page = new Response(
  '<div class="filler"><span class="Label">Filler Episodes:</span><span class="Episodes">3-4</span>',
);
const anime = async () => ({ data: { title: "Naruto" } });

function fillers(service: ReturnType<typeof flaky>, catalog: () => Promise<unknown> = anime) {
  const load = evaluateModule("src/lib/anime-fillers.ts", {
    ...cacheParts,
    "./providers/anime-catalog-client": { animeCatalogRequest: catalog },
    "@tauri-apps/plugin-http": { fetch: service.fetch },
  }).fillerEpisodes as (id: number) => Promise<Set<number>>;
  return async () => [...(await load(5))];
}

for (const [name, failure] of FAILURES) {
  test(`the filler marks come back after ${name}`, async (t) => {
    t.mock.timers.enable({ apis: ["Date"], now: 1_000 });
    const web = browser(t);
    let up = false;
    const service = flaky(() => (up ? page : failure));
    t.mock.method(globalThis, "fetch", service.fetch);
    const load = fillers(service);
    assert.deepEqual(await load(), []);
    const asked = service.asked.length;
    assert.deepEqual(await load(), []);
    assert.equal(service.asked.length, asked, "once a minute for an anime");
    assert.equal(web.disk(KEY)?.[5], undefined, "not saved for a day");
    up = true;
    t.mock.timers.tick(LATER);
    assert.deepEqual(await load(), [3, 4]);
    assert.deepEqual(web.disk(KEY)[5].fillers, [3, 4]);
  });
}

test("the filler marks come back after the anime's names could not be read", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: 1_000 });
  browser(t);
  const service = flaky(page);
  t.mock.method(globalThis, "fetch", service.fetch);
  const names = flaky(new Error("offline"), { data: { title: "Naruto" } });
  const load = fillers(service, () => names.fetch("names"));
  assert.deepEqual(await load(), []);
  t.mock.timers.tick(LATER);
  assert.deepEqual(await load(), [3, 4]);
});

test("an anime without a page is asked for once, and again after a start", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: 10_000 });
  browser(t, { [KEY]: { 5: { fillers: [], t: 9_000, ok: false } } });
  const service = flaky(down(404));
  t.mock.method(globalThis, "fetch", service.fetch);
  const load = fillers(service);
  await load();
  const asked = service.asked.length;
  assert.ok(asked > 0, "what an earlier version saved does not count");
  t.mock.timers.tick(LATER);
  await load();
  assert.equal(service.asked.length, asked);
});
