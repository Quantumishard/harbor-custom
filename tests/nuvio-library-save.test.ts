import assert from "node:assert/strict";
import test from "node:test";
import { inNuvio } from "./helpers/addon-accounts";

const { addNuvioLibraryItem, flushNuvioLibraryMutations } =
  await import("../src/lib/nuvio/nuvio-library.ts");

/** The Nuvio account with the titles `ids` in its library, and what its server does with each request. */
function nuvioLibrary(...ids: string[]) {
  inNuvio([], []);
  const library = { ids: new Set(ids), /** How many requests it does not answer. */ busy: 0 };
  const others = globalThis.fetch;
  globalThis.fetch = (async (input: string, init?: RequestInit) => {
    const { pathname } = new URL(String(input), "http://localhost");
    if (init?.method !== "POST" || !pathname.includes("library")) return others(input, init);
    if (library.busy-- > 0) return new Response("", { status: 503 });
    const body = JSON.parse(String(init.body));
    // This one deletes every title that it is not given; the other two only add.
    if (pathname.endsWith("/rpc/sync_push_library")) library.ids.clear();
    for (const { content_id } of body.p_items ?? body) library.ids.add(content_id);
    return new Response(null, { status: 204 });
  }) as typeof fetch;
  return library;
}

const save = (content_id: string) =>
  addNuvioLibraryItem(1, { content_id, content_type: "movie", name: content_id } as never);

test("a title that is saved while Nuvio is busy leaves the rest of the library alone", async () => {
  const library = nuvioLibrary("tt1", "tt2");
  library.busy = 1;
  save("tt3");
  assert.equal(await flushNuvioLibraryMutations(1), true);
  assert.deepEqual([...library.ids], ["tt1", "tt2", "tt3"]);
});

test("a title that Nuvio did not take is sent again", async () => {
  const library = nuvioLibrary("tt1", "tt2");
  library.busy = 9;
  save("tt3");
  assert.equal(await flushNuvioLibraryMutations(1), false);
  assert.deepEqual([...library.ids], ["tt1", "tt2"]);
  library.busy = 0;
  assert.equal(await flushNuvioLibraryMutations(1), true);
  assert.deepEqual([...library.ids], ["tt1", "tt2", "tt3"]);
});
