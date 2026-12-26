import assert from "node:assert/strict";
import test from "node:test";
import { flushPromises, hookHarness } from "./helpers/hook-harness";

const title = (id: string, country = "") => ({ id, country });
type Titles = ReturnType<typeof title>[];

function picks(lookup: (source: Titles) => Promise<Titles>) {
  const h = hookHarness("src/views/anime/use-visible-anime-picks.ts", "useVisibleAnimePicks", {
    "@/lib/anime-filter": {
      animeFilter: () => (meta: Titles[number]) => meta.country !== "excluded",
      enrichAnimeCountry: lookup,
    },
  });
  const hero = [title("feature")];
  const filters = {};
  return {
    show: (raw: Titles, hosted: Titles | null = null): Titles =>
      h.render(raw, hero, hosted, filters),
    unmount: h.unmount,
  };
}

test("a country cache hit leaves the existing shelf reference intact", async () => {
  const h = picks(async (items) => items);
  const source = [title("airing")];
  const shown = h.show(source);
  await flushPromises();
  assert.equal(h.show(source), shown);
  assert.equal(h.show(source, [title("new billboard")]), shown);
  h.unmount();
});

test("a refresh immediately replaces enriched picks and ignores obsolete lookups", async () => {
  const pending: Array<(items: Titles) => void> = [];
  const h = picks(() => new Promise((resolve) => pending.push(resolve)));
  const a = [title("a")],
    b = [title("b")],
    c = [title("c")];
  h.show(a);
  pending[0]([title("a", "JP")]);
  await flushPromises();
  assert.equal(h.show(a)[0].country, "JP");
  assert.deepEqual(h.show(b), b);
  assert.deepEqual(h.show(c), c);
  pending[2]([title("c", "JP")]);
  await flushPromises();
  const current = h.show(c);
  assert.equal(current[0].country, "JP");
  pending[1]([title("b", "JP")]);
  await flushPromises();
  assert.equal(h.show(c), current);
  h.unmount();
});

test("both layouts fall back to twenty eligible titles outside the billboard", async () => {
  const h = picks(async () => [title("raw", "excluded")]);
  const raw = [title("raw")];
  const choices = Array.from({ length: 24 }, (_, i) => title(String(i)));
  const hosted = [title("feature"), title("hidden", "excluded"), ...choices];
  assert.deepEqual(h.show(raw, hosted), raw);
  await flushPromises();
  assert.deepEqual(h.show(raw, hosted), choices.slice(0, 20));
  assert.deepEqual(h.show([], hosted), choices.slice(0, 20));
  h.unmount();
});
